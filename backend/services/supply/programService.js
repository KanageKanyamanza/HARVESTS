/**
 * Jours 95-96 — service des écrans « Mon programme ».
 *
 * Un compte professionnel = un seul établissement : toutes les requêtes sont
 * filtrées par `account`. Les modèles et l'étape de génération sont injectables
 * pour les tests (aucune connexion Mongo, .env = production).
 */
const mongoose = require("mongoose");
const AppError = require("../../utils/appError");
const Product = require("../../models/Product");
const Basket = require("../../models/Basket");
const SupplyProgram = require("../../models/SupplyProgram");
const SupplyProgramLine = require("../../models/SupplyProgramLine");
const DeliveryOccurrence = require("../../models/DeliveryOccurrence");
const occurrenceService = require("./occurrenceService");
const productPublicService = require("../product/productPublicService");
const {
	SALE_UNITS,
	getSaleUnitInfo,
	checkMinimumOrderQuantity,
} = require("../../utils/productSaleUnit");
const {
	SUPPLY_PROGRAM_STATUSES,
	startOfUTCDay,
} = require("../../utils/supplyProgram");
const { subscriptionLines } = require("../../utils/basket");
const {
	modificationState,
	predictedDeliveryDates,
	programSummary,
} = require("../../utils/supplyProgramView");

const DEFAULT_HORIZON_DAYS = 14;

const defaultModels = () => ({
	Product,
	Basket,
	SupplyProgram,
	SupplyProgramLine,
	DeliveryOccurrence,
});

const fail = (message, statusCode) => {
	throw new AppError(message, statusCode);
};

// Champs d'un programme que le client peut fixer : `account`, `status`, `_id`
// et les horodatages restent sous le contrôle du serveur.
const PROGRAM_FIELDS = [
	"name",
	"rhythm",
	"deliveryDays",
	"monthlyDay",
	"deliveryWindow",
	"deliveryAddress",
	"basket",
	"basketQuantity",
];

// Seul un produit visible sur le marché peut entrer dans un programme.
const PURCHASABLE_PRODUCT = {
	status: "approved",
	isActive: true,
	isPublic: { $ne: false },
};

const isActive = (program) => (program?.status || "active") === "active";

// Une écriture qui trouve l'occurrence mais ne change rien (mêmes quantités)
// n'est pas un refus.
const untouched = (result) => !result || (result.matchedCount ?? result.modifiedCount) === 0;

const pick = (source, fields) =>
	fields.reduce((result, field) => {
		if (source?.[field] !== undefined) result[field] = source[field];
		return result;
	}, {});

/** Copie simple d'une ligne (document Mongoose ou objet) : Mongoose ignore les
 * propriétés posées sur une copie `{ ...subdoc }` (il relit `_doc`). */
const plainLine = (line) => {
	const source = typeof line?.toObject === "function" ? line.toObject() : line || {};
	return {
		product: source.product?._id || source.product,
		quantity: source.quantity,
		unit: source.unit,
		referencePrice: source.referencePrice,
	};
};

/** Panier d'un abonnement. À la souscription, seul un panier `published` est
 *  acceptable ; pour la lecture d'un abonnement existant, un panier masqué ou
 *  archivé reste visible (les abonnements en cours ne sont pas cassés). */
async function loadBasket({ basketId, models, publishedOnly = false }) {
	if (!mongoose.isValidObjectId(basketId)) {
		fail(publishedOnly ? "validation.basket_not_found" : "validation.supply_program_basket_required", 404);
	}
	const filter = publishedOnly ? { _id: basketId, status: "published" } : { _id: basketId };
	const basket = models.Basket?.findOne
		? await models.Basket.findOne(filter)
		: null;
	if (!basket && publishedOnly) fail("validation.basket_not_found", 404);
	return basket || null;
}

/** Vue compacte du panier abonné, sans prix de ligne inventé. */
function basketView(basket, quantity, names = new Map(), images = new Map()) {
	if (!basket) return null;
	const data = typeof basket.toObject === "function" ? basket.toObject() : basket;
	return {
		id: data._id,
		name: data.name,
		photo: data.photo || null,
		description: data.description || null,
		price: Number(data.price || 0),
		version: data.version || 1,
		rhythms: data.rhythms || [],
		quantity: Number(quantity || 1),
		lines: subscriptionLines(data, 1).map((line) => ({
			...line,
			name: names.get(String(line.product)) || null,
			image: images.get(String(line.product)) || null,
		})),
	};
}

/** Contexte optionnel de `programSummary` pour un abonnement à un panier. */
const summaryContext = (basket, quantity) =>
	basket ? { basket, basketQuantity: Number(quantity || 1) } : {};

/**
 * Contenu d'une occurrence tel que l'acheteur le verra livré : les lignes déjà
 * ajustées ou figées de l'occurrence, sinon celles du programme (une
 * occurrence générée reste vide jusqu'au gel de 18 h).
 */
const effectiveLines = (occurrence, programLines) => {
	const own = (occurrence?.lines || []).filter(Boolean).map(plainLine);
	if (occurrence?.status !== "scheduled" || occurrence?.frozenAt) return own;
	const byProduct = new Map(own.map((line) => [String(line.product), line]));
	const merged = (programLines || []).filter(Boolean).map((line) => {
		const base = plainLine(line);
		return byProduct.get(String(base.product)) || base;
	});
	return merged.length > 0 ? merged : own;
};

/** Photo principale d'un produit (chaîne ou objet Cloudinary), ou null. */
function productImage(product) {
	const images = Array.isArray(product?.images) ? product.images : [];
	const image = images.find((img) => img?.isPrimary) || images[0];
	if (!image) return null;
	return typeof image === "string" ? image : image.url || image.secure_url || null;
}

/** Noms et photos des produits, pour l'affichage (best effort, sans bloquer). */
async function productInfo(models, ids) {
	const empty = { names: new Map(), images: new Map() };
	if (!models.Product?.find || ids.length === 0) return empty;
	try {
		const products = (await models.Product.find({ _id: { $in: ids } }, "name images")) || [];
		return {
			names: new Map(products.map((product) => [String(product._id), product.name])),
			images: new Map(products.map((product) => [String(product._id), productImage(product)])),
		};
	} catch {
		return empty;
	}
}

/**
 * Lignes vérifiées côté serveur : le produit doit être en vente, l'unité et le
 * prix de référence viennent du produit (jamais du client) et le minimum de
 * commande du Jour 90 s'applique.
 */
async function resolveLines(lines, models) {
	if (!Array.isArray(lines)) fail("validation.supply_program_line_product_required", 400);
	const ids = lines.map((line) => line?.product);
	if (ids.some((id) => !mongoose.isValidObjectId(id))) {
		fail("validation.supply_program_line_product_required", 400);
	}
	if (new Set(ids.map((id) => String(id).toLowerCase())).size !== ids.length) {
		fail("validation.supply_program_line_duplicate", 400);
	}
	if (ids.length === 0) return [];
	const products = await models.Product.find(
		{ _id: { $in: ids }, ...PURCHASABLE_PRODUCT },
		"price unit saleUnit minimumOrderQuantity"
	);
	const byId = new Map((products || []).map((product) => [String(product._id), product]));
	return lines.map((line) => {
		const product = byId.get(String(line.product));
		if (!product) fail("validation.supply_program_line_product_unavailable", 400);
		const { unit } = getSaleUnitInfo(product);
		if (!SALE_UNITS.includes(unit)) fail("validation.supply_program_line_unit_invalid", 400);
		const quantity = Number(line.quantity);
		if (!checkMinimumOrderQuantity(product, quantity).ok) {
			fail("validation.supply_program_line_below_minimum", 400);
		}
		return {
			product: product._id,
			quantity,
			unit,
			referencePrice: Number(product.price),
		};
	});
}

/** Clé i18n d'erreur selon la raison du blocage. */
const blockErrorKey = (reason) =>
	reason === "cutoff"
		? "validation.supply_occurrence_cutoff_passed"
		: "validation.supply_occurrence_not_modifiable";

/**
 * Crée un programme et ses lignes. La validation est faite en mémoire avant
 * toute écriture : pas de programme orphelin si une ligne est invalide.
 */
async function createProgram({
	accountId,
	payload = {},
	now = new Date(),
	models = defaultModels(),
	generate = occurrenceService.generateOccurrences,
	horizonDays = DEFAULT_HORIZON_DAYS,
} = {}) {
	const programData = pick(payload, PROGRAM_FIELDS);
	const { lines = [] } = payload || {};
	// Jour 100 : un abonnement est créé depuis un panier publié. Les lignes ne
	// viennent jamais du client ; elles sont recopiées du panier, à l'échelle
	// du nombre de paniers demandé pour chaque livraison.
	let basket = null;
	if (payload?.basket !== undefined && payload?.basket !== null && payload?.basket !== "") {
		basket = await loadBasket({
			basketId: payload.basket,
			models,
			publishedOnly: true,
		});
		programData.basket = basket._id;
		programData.basketVersion = basket.version || 1;
		programData.basketQuantity =
			payload.basketQuantity === undefined ? 1 : Number(payload.basketQuantity);
		if (!String(programData.name || "").trim()) programData.name = basket.name;
	}
	const sourceLines = basket
		? subscriptionLines(basket, programData.basketQuantity)
		: lines;
	// La validation est intrinsèque au modèle : elle ne touche pas à la base
	// et n'a pas besoin d'être injectée avec les opérations d'écriture.
	const program = new SupplyProgram({ ...programData, account: accountId });
	const programErrors = program.validateSync();
	if (programErrors) {
		fail(Object.values(programErrors.errors)[0]?.message || "validation.supply_program_invalid", 400);
	}

	if (!Array.isArray(sourceLines) || sourceLines.length === 0) {
		fail("validation.supply_program_line_product_required", 400);
	}
	if (sourceLines.some((line) => {
		const quantity = Number(line?.quantity);
		return !Number.isFinite(quantity) || quantity <= 0;
	})) {
		fail("validation.supply_program_line_quantity_invalid", 400);
	}
	const resolvedLines = await resolveLines(sourceLines, models);
	const placeholder = new mongoose.Types.ObjectId();
	for (const line of resolvedLines) {
		const errors = new SupplyProgramLine({ ...line, program: placeholder }).validateSync();
		if (errors) {
			fail(Object.values(errors.errors)[0]?.message || "validation.supply_program_line_quantity_invalid", 400);
		}
	}

	const created = await models.SupplyProgram.create({ ...programData, account: accountId });
	const createdLines = await models.SupplyProgramLine.insertMany(
		resolvedLines.map((line) => ({ ...line, program: created._id }))
	);
	const generation = await generate({
		now,
		models,
		horizonDays,
		programIds: [created._id],
	});
	const predicted = predictedDeliveryDates(created, now, horizonDays).map((date) => ({
		date,
		status: "scheduled",
	}));

	return {
		...programSummary(
			created,
			createdLines,
			predicted,
			now,
			summaryContext(basket, programData.basketQuantity)
		),
		generated: generation?.inserted || 0,
		program: created,
		lines: createdLines,
	};
}

/** Liste des programmes du compte avec prix indicatif et prochaine date. */
async function listPrograms({
	accountId,
	now = new Date(),
	models = defaultModels(),
} = {}) {
	const programs = await models.SupplyProgram.find({ account: accountId });
	if (!Array.isArray(programs) || programs.length === 0) return [];
	const ids = programs.map((program) => program?._id).filter(Boolean);
	const lines = await models.SupplyProgramLine.find({ program: { $in: ids } });
	const occurrences = await models.DeliveryOccurrence.find({
		program: { $in: ids },
		date: { $gte: startOfUTCDay(now) },
	});
	const basketIds = programs.map((program) => program?.basket).filter(Boolean);
	const baskets = basketIds.length > 0 && models.Basket?.find
		? await models.Basket.find({ _id: { $in: basketIds } })
		: [];
	const basketsById = new Map(
		(baskets || []).map((basket) => [String(basket._id), basket])
	);

	const linesByProgram = new Map();
	for (const line of lines || []) {
		const key = String(line?.program);
		if (!linesByProgram.has(key)) linesByProgram.set(key, []);
		linesByProgram.get(key).push(line);
	}
	const occurrencesByProgram = new Map();
	for (const occurrence of occurrences || []) {
		const key = String(occurrence?.program);
		if (!occurrencesByProgram.has(key)) occurrencesByProgram.set(key, []);
		occurrencesByProgram.get(key).push(occurrence);
	}

	return programs.map((program) => {
		const basket = basketsById.get(String(program?.basket));
		return programSummary(
			program,
			linesByProgram.get(String(program?._id)) || [],
			// Un programme en pause ou annulé n'a pas de prochaine livraison.
			isActive(program) ? occurrencesByProgram.get(String(program?._id)) || [] : [],
			now,
			summaryContext(basket, program?.basketQuantity)
		);
	});
}

/** Détail d'un programme : lignes et livraisons à venir. */
async function getProgram({
	accountId,
	programId,
	now = new Date(),
	models = defaultModels(),
} = {}) {
	const program = await models.SupplyProgram.findOne({
		_id: programId,
		account: accountId,
	});
	if (!program) fail("validation.supply_program_not_found", 404);
	const lines = await models.SupplyProgramLine.find({ program: programId });
	const occurrences = await models.DeliveryOccurrence.find({
		program: programId,
		date: { $gte: startOfUTCDay(now) },
	});
	// En pause ou annulé : les occurrences déjà générées ne seront ni gelées
	// ni livrées (voir occurrenceService), elles ne sont donc pas « à venir ».
	const open = isActive(program)
		? (occurrences || []).slice().sort((a, b) => new Date(a.date) - new Date(b.date))
		: [];
	const basket = program.basket
		? await loadBasket({ basketId: program.basket, models })
		: null;
	const basketLines = subscriptionLines(basket, 1);
	const { names, images } = await productInfo(
		models,
		[
			...(lines || []).map((line) => line?.product?._id || line?.product),
			...basketLines.map((line) => line.product),
		].filter(Boolean)
	);
	const withName = (line) => ({
		...line,
		name: names.get(String(line.product)) || null,
		image: images.get(String(line.product)) || null,
	});
	const upcoming = open.map((occurrence) => {
		const source = typeof occurrence?.toObject === "function" ? occurrence.toObject() : occurrence;
		return {
			...source,
			lines: effectiveLines(occurrence, lines).map(withName),
		};
	});
	return {
		...programSummary(program, lines, open, now, summaryContext(basket, program?.basketQuantity)),
		program,
		basket: basketView(basket, program?.basketQuantity, names, images),
		lines: (lines || []).map((line) => withName(plainLine(line))),
		upcoming,
	};
}

/** Met en pause, reprend ou annule un programme du compte. */
async function setProgramStatus({
	accountId,
	programId,
	status,
	models = defaultModels(),
} = {}) {
	if (!SUPPLY_PROGRAM_STATUSES.includes(status)) {
		fail("validation.supply_program_status_invalid", 400);
	}
	// Se désabonner (cancelled) est définitif : un programme annulé ne repart
	// plus. Le filtre `status: { $ne: "cancelled" }` rend la règle atomique.
	const program = await models.SupplyProgram.findOneAndUpdate(
		{ _id: programId, account: accountId, status: { $ne: "cancelled" } },
		{ $set: { status } },
		{ new: true }
	);
	if (!program) {
		const existing = models.SupplyProgram.findOne
			? await models.SupplyProgram.findOne({ _id: programId, account: accountId })
			: null;
		if (existing) fail("validation.supply_program_cancelled", 409);
		fail("validation.supply_program_not_found", 404);
	}
	// Livraisons à venir encore « prévues » : annulées tout de suite. Une
	// occurrence déjà gelée (cut-off passé) reste due au créateur du panier.
	if (status === "cancelled" && models.DeliveryOccurrence?.updateMany) {
		await models.DeliveryOccurrence.updateMany(
			{ program: program._id || programId, status: "scheduled", date: { $gt: new Date() } },
			{ $set: { status: "cancelled" } }
		);
	}
	return program;
}

/** Charge une occurrence dont le programme appartient bien au compte. */
async function loadOwnedOccurrence({
	accountId,
	programId,
	occurrenceId,
	models,
	now,
	requireNoBasket = false,
}) {
	const program = await models.SupplyProgram.findOne({
		_id: programId,
		account: accountId,
	});
	if (!program) fail("validation.supply_program_not_found", 404);
	// Jour 100 : le contenu d'un abonnement appartient au créateur du panier.
	// Le client garde saut / pause / historique, mais plus le réglage des lignes.
	if (requireNoBasket && program.basket) {
		fail("validation.supply_program_lines_readonly", 400);
	}
	const occurrence = await models.DeliveryOccurrence.findOne({
		_id: occurrenceId,
		program: programId,
	});
	if (!occurrence) fail("validation.supply_occurrence_not_found", 404);
	if (!isActive(program)) fail("validation.supply_occurrence_not_modifiable", 400);
	const state = modificationState(occurrence, now);
	if (!state.allowed) fail(blockErrorKey(state.reason), 400);
	return occurrence;
}

/**
 * Ajuste les quantités d'une occurrence en une seule écriture. Les produits,
 * unités et prix sont conservés : seule la quantité demandée change. Le filtre
 * `status: "scheduled"` empêche d'écraser un gel concurrent (Jour 94).
 */
async function updateOccurrence({
	accountId,
	programId,
	occurrenceId,
	lines = [],
	now = new Date(),
	models = defaultModels(),
} = {}) {
	const occurrence = await loadOwnedOccurrence({
		accountId, programId, occurrenceId, models, now,
		requireNoBasket: true,
	});
	if (!Array.isArray(lines) || lines.length === 0) {
		fail("validation.supply_program_line_product_required", 400);
	}
	// Une occurrence générée n'a pas encore de lignes : on part de celles du
	// programme, sinon aucun produit ne serait ajustable avant le gel.
	const programLines = await models.SupplyProgramLine.find({ program: programId });
	const updated = effectiveLines(occurrence, programLines);
	for (const requested of lines) {
		const quantity = Number(requested?.quantity);
		if (!Number.isFinite(quantity) || quantity <= 0) {
			fail("validation.supply_program_line_quantity_invalid", 400);
		}
		const index = updated.findIndex(
			(line) => String(line.product) === String(requested?.product)
		);
		if (index === -1) fail("validation.supply_program_line_product_required", 400);
		updated[index].quantity = quantity;
	}
	// Le minimum de commande (Jour 90) vaut aussi pour une livraison ajustée.
	const minimums = await models.Product.find(
		{ _id: { $in: updated.map((line) => line.product) } },
		"unit saleUnit minimumOrderQuantity"
	);
	for (const product of minimums || []) {
		const line = updated.find((entry) => String(entry.product) === String(product._id));
		if (line && !checkMinimumOrderQuantity(product, line.quantity).ok) {
			fail("validation.supply_program_line_below_minimum", 400);
		}
	}
	const result = await models.DeliveryOccurrence.updateOne(
		{ _id: occurrenceId, status: "scheduled", frozenAt: null },
		{ $set: { lines: updated } }
	);
	if (untouched(result)) fail("validation.supply_occurrence_not_modifiable", 400);
	return result;
}

/**
 * Jour 97 — ajoute un produit à un programme en un geste. Le prix et l'unité
 * viennent toujours du produit (jamais du client), le minimum de commande du
 * Jour 90 s'applique, et un produit déjà présent est refusé plutôt que doublé.
 */
async function addLine({
	accountId,
	programId,
	productId,
	quantity,
	isTestView = false,
	models = defaultModels(),
	visibility = productPublicService.applyVendorVisibility,
} = {}) {
	if (!mongoose.isValidObjectId(programId)) {
		fail("validation.supply_program_not_found", 404);
	}
	const program = await models.SupplyProgram.findOne({ _id: programId, account: accountId });
	if (!program) fail("validation.supply_program_not_found", 404);
	// Un programme en pause ou annulé ne reçoit pas de nouvelle ligne : on
	// reprend d'abord le programme (l'interface ne propose que les actifs).
	if ((program.status || "active") !== "active") {
		fail("validation.supply_program_not_active", 409);
	}
	if (!mongoose.isValidObjectId(productId)) {
		fail("validation.supply_program_line_product_required", 400);
	}
	// Même périmètre que le marché : un produit d'une boutique masquée ou
	// d'un compte de test ne peut pas entrer dans un programme réel.
	const productFilter = await visibility(
		{ _id: productId, ...PURCHASABLE_PRODUCT },
		isTestView
	);
	const products = await models.Product.find(
		productFilter,
		"price unit saleUnit minimumOrderQuantity"
	);
	const product = (products || []).find(
		(entry) => String(entry?._id) === String(productId)
	);
	if (!product) fail("validation.supply_program_line_product_unavailable", 400);
	const { unit, minimumOrderQuantity } = getSaleUnitInfo(product);
	if (!SALE_UNITS.includes(unit)) fail("validation.supply_program_line_unit_invalid", 400);
	// Sans quantité explicite (marché, un geste), on prend le minimum du
	// produit, ou une unité quand aucun minimum n'est fixé.
	const requested =
		quantity === undefined || quantity === null
			? minimumOrderQuantity > 0
				? minimumOrderQuantity
				: 1
			: Number(quantity);
	if (!Number.isFinite(requested) || requested <= 0) {
		fail("validation.supply_program_line_quantity_invalid", 400);
	}
	if (!checkMinimumOrderQuantity(product, requested).ok) {
		fail("validation.supply_program_line_below_minimum", 400);
	}
	const existing = await models.SupplyProgramLine.findOne({
		program: programId,
		product: product._id || productId,
	});
	if (existing) fail("validation.supply_program_line_duplicate", 409);
	try {
		const line = await models.SupplyProgramLine.create({
			program: programId,
			product: product._id || productId,
			quantity: requested,
			unit,
			referencePrice: Number(product.price),
		});
		return { line, program };
	} catch (error) {
		// L'index unique (programme, produit) rattrape une double demande
		// concurrente : le client reçoit le même refus lisible.
		if (error?.code === 11000) {
			fail("validation.supply_program_line_duplicate", 409);
		}
		throw error;
	}
}

/** Saute une livraison, seulement avant le cut-off. */
async function skipOccurrence({
	accountId,
	programId,
	occurrenceId,
	now = new Date(),
	models = defaultModels(),
} = {}) {
	await loadOwnedOccurrence({ accountId, programId, occurrenceId, models, now });
	const result = await models.DeliveryOccurrence.updateOne(
		{ _id: occurrenceId, status: "scheduled", frozenAt: null },
		{ $set: { status: "skipped" } }
	);
	if (untouched(result)) {
		fail("validation.supply_occurrence_not_modifiable", 400);
	}
	return result;
}

/** Historique des livraisons passées du programme. */
async function getHistory({
	accountId,
	programId,
	now = new Date(),
	models = defaultModels(),
} = {}) {
	const program = await models.SupplyProgram.findOne({
		_id: programId,
		account: accountId,
	});
	if (!program) fail("validation.supply_program_not_found", 404);
	const occurrences = await models.DeliveryOccurrence.find({
		program: programId,
		date: { $lt: startOfUTCDay(now) },
		status: { $in: ["delivered", "skipped", "frozen"] },
	});
	return (occurrences || []).slice().sort((a, b) => new Date(b.date) - new Date(a.date));
}

module.exports = {
	createProgram,
	listPrograms,
	getProgram,
	setProgramStatus,
	updateOccurrence,
	skipOccurrence,
	addLine,
	getHistory,
	blockErrorKey,
};
