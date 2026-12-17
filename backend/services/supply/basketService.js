/**
 * Jour 98 — service des paniers composés par les producteurs et les admins.
 *
 * Les modèles sont injectés (comme `programService`) : aucun test ne touche à
 * Mongo — le `.env` local pointe sur la base de production. L'acteur est fourni
 * sous la forme `{ kind: "producer", id }` ou `{ kind: "admin", id }`.
 *
 * Un producteur ne voit et ne gère que ses paniers ; un admin voit tout. Pour
 * un producteur, un panier hors de son périmètre (y compris un panier admin)
 * renvoie 404 : on ne révèle pas l'existence de la ressource.
 */
const mongoose = require("mongoose");
const AppError = require("../../utils/appError");
const Basket = require("../../models/Basket");
const Product = require("../../models/Product");
const SupplyProgram = require("../../models/SupplyProgram");
const Seasonality = require("../../models/Seasonality");
const User = require("../../models/User");
const { summarize } = require("../../services/product/seasonalityService");
const {
	SALE_UNITS,
	getSaleUnitInfo,
	checkMinimumOrderQuantity,
	weightKgForQuantity,
} = require("../../utils/productSaleUnit");
const {
	BASKET_STATUSES,
	BASKET_CREATOR_KINDS,
	BASKET_FIELDS,
	BASKET_STATUS_TRANSITIONS,
} = require("../../utils/basket");

const PURCHASABLE_PRODUCT = {
	status: "approved",
	isActive: true,
	isPublic: { $ne: false },
};

const defaultModels = () => ({ Basket, Product, SupplyProgram, Seasonality, User });

const fail = (message, statusCode) => {
	throw new AppError(message, statusCode);
};

const pick = (source, fields) =>
	fields.reduce((result, field) => {
		if (source?.[field] !== undefined) result[field] = source[field];
		return result;
	}, {});

const has = (object, field) =>
	Boolean(object) && Object.prototype.hasOwnProperty.call(object, field);

/** Copie plate d'une ligne (un subdocument Mongoose ignore les propriétés
 *  posées sur une copie `{ ...subdoc }` : il relit `_doc`). */
const plainLine = (line) => {
	const source = typeof line?.toObject === "function" ? line.toObject() : line || {};
	return {
		product: source.product?._id || source.product,
		quantity: source.quantity,
		unit: source.unit,
		referencePrice: source.referencePrice,
	};
};

const basketData = (basket) => {
	const source = typeof basket?.toObject === "function" ? basket.toObject() : basket || {};
	return {
		...source,
		lines: Array.isArray(source.lines) ? source.lines.map(plainLine) : [],
	};
};

const creatorOf = (actor) =>
	actor.kind === "admin"
		? { kind: "admin", admin: actor.id }
		: { kind: "producer", producer: actor.id };

function assertActor(actor) {
	if (!actor || !BASKET_CREATOR_KINDS.includes(actor.kind)) {
		fail("validation.basket_creator_kind_invalid", 403);
	}
	return actor;
}

/** Filtre de périmètre : producteur → ses paniers seulement, admin → tous. */
const ownerFilter = (actor) =>
	actor.kind === "producer"
		? { "creator.kind": "producer", "creator.producer": actor.id }
		: {};

/** Validation intrinsèque du modèle, sans aucune écriture ni connexion. Les
 *  champs contrôlés par le serveur sont complétés pour rester testables avec
 *  des documents simulés partiels. */
function validateBasketData(data) {
	const safe = {
		name: data.name,
		description: data.description,
		photo: data.photo,
		price: data.price,
		rhythms: data.rhythms,
		lines: data.lines,
		creator: data.creator || {
			kind: "producer",
			producer: new mongoose.Types.ObjectId(),
		},
		status: data.status || "draft",
		version: data.version || 1,
	};
	const errors = new Basket(safe).validateSync();
	if (errors) {
		fail(
			Object.values(errors.errors)[0]?.message || "validation.basket_invalid",
			400
		);
	}
}

/**
 * Lignes vérifiées côté serveur : produit en vente, unité et prix lus sur le
 * produit (jamais sur le client), minimum de commande du Jour 90. Un
 * producteur ne peut ajouter que ses propres produits ; un admin peut mélanger
 * plusieurs producteurs.
 */
async function resolveLines(lines, models, actor) {
	if (!Array.isArray(lines)) {
		fail("validation.basket_line_product_required", 400);
	}
	const ids = lines.map((line) => line?.product);
	if (ids.some((id) => !mongoose.isValidObjectId(id))) {
		fail("validation.basket_line_product_required", 400);
	}
	if (new Set(ids.map((id) => String(id).toLowerCase())).size !== ids.length) {
		fail("validation.basket_line_duplicate", 400);
	}
	for (const line of lines) {
		const quantity = Number(line?.quantity);
		if (!Number.isFinite(quantity) || quantity <= 0) {
			fail("validation.basket_line_quantity_invalid", 400);
		}
	}
	if (ids.length === 0) return [];

	const products = await models.Product.find(
		{ _id: { $in: ids }, ...PURCHASABLE_PRODUCT },
		"price unit saleUnit minimumOrderQuantity producer"
	);
	const byId = new Map(
		(products || []).map((product) => [String(product._id), product])
	);

	return lines.map((line) => {
		const product = byId.get(String(line.product));
		if (!product) fail("validation.basket_product_unavailable", 400);
		if (actor.kind === "producer") {
			const owner = String(product.producer?._id || product.producer || "");
			if (owner !== String(actor.id)) {
				fail("validation.basket_product_not_owned", 403);
			}
		}
		const { unit } = getSaleUnitInfo(product);
		if (!SALE_UNITS.includes(unit)) {
			fail("validation.basket_line_unit_invalid", 400);
		}
		const quantity = Number(line.quantity);
		if (!checkMinimumOrderQuantity(product, quantity).ok) {
			fail("validation.basket_line_below_minimum", 400);
		}
		return {
			product: product._id,
			quantity,
			unit,
			referencePrice: Number(product.price),
		};
	});
}

async function loadOwnedBasket({ actor, basketId, models }) {
	if (!mongoose.isValidObjectId(basketId)) {
		fail("validation.basket_not_found", 404);
	}
	const basket = await models.Basket.findOne({
		_id: basketId,
		...ownerFilter(actor),
	});
	if (!basket) fail("validation.basket_not_found", 404);
	return basket;
}

/** Crée un panier en brouillon. status/version/creator ne viennent jamais du client. */
async function createBasket({ actor, payload = {}, models = defaultModels() } = {}) {
	assertActor(actor);
	const data = pick(payload, BASKET_FIELDS);
	data.creator = creatorOf(actor);
	data.status = "draft";
	data.version = 1;
	data.lines = await resolveLines(data.lines || [], models, actor);
	validateBasketData(data);
	return models.Basket.create(data);
}

const linesEqual = (left, right) =>
	JSON.stringify(left) === JSON.stringify(right);

/** Met à jour un panier dont l'acteur est propriétaire. */
async function updateBasket({
	actor,
	basketId,
	payload = {},
	models = defaultModels(),
} = {}) {
	assertActor(actor);
	const basket = await loadOwnedBasket({ actor, basketId, models });
	const current = basketData(basket);
	if ((current.status || "draft") === "archived") {
		fail("validation.basket_archived", 409);
	}

	const data = pick(payload, BASKET_FIELDS);
	const next = {
		...current,
		...pick(data, ["name", "description", "photo", "price", "rhythms"]),
	};
	let linesChanged = false;
	if (has(data, "lines")) {
		next.lines = await resolveLines(data.lines, models, actor);
		linesChanged = !linesEqual(next.lines, current.lines);
	}
	const priceChanged =
		has(data, "price") && Number(data.price) !== Number(current.price);
	validateBasketData(next);

	// Un panier déjà publié ou masqué doit rester publiable : on ne peut pas
	// lui retirer ses lignes ni son prix à l'occasion d'une modification.
	const from = current.status || "draft";
	if (from !== "draft") {
		const price = Number(next.price || 0);
		if (
			!Array.isArray(next.lines) ||
			next.lines.length === 0 ||
			!Number.isFinite(price) ||
			price <= 0
		) {
			fail("validation.basket_not_publishable", 400);
		}
	}

	const set = pick(next, BASKET_FIELDS);
	if ((linesChanged || priceChanged) && from !== "draft") {
		set.version = Number(current.version || 1) + 1;
	}
	// Écriture conditionnelle : une modification concurrente (statut ou
	// version changés entre la lecture et l'écriture) est refusée, jamais
	// écrasée silencieusement.
	const updated = await models.Basket.findOneAndUpdate(
		{
			_id: basket._id || basketId,
			...ownerFilter(actor),
			status: from,
			version: current.version || 1,
		},
		{ $set: set },
		{ new: true }
	);
	if (!updated) fail("validation.basket_conflict", 409);
	return updated;
}

/** Change le statut en respectant les transitions et le gel de l'archivage. */
async function setBasketStatus({
	actor,
	basketId,
	status,
	models = defaultModels(),
} = {}) {
	assertActor(actor);
	if (!BASKET_STATUSES.includes(status)) {
		fail("validation.basket_status_invalid", 400);
	}
	const basket = await loadOwnedBasket({ actor, basketId, models });
	const current = basketData(basket);
	const from = current.status || "draft";
	// Un panier archivé ne se modifie plus ; il peut seulement être restauré
	// en « masqué » (jamais republié directement) pour redevenir modifiable.
	if (from === "archived" && status !== "hidden") {
		fail("validation.basket_archived", 409);
	}
	if (from !== "archived" && !(BASKET_STATUS_TRANSITIONS[from] || []).includes(status)) {
		fail("validation.basket_status_invalid", 400);
	}
	if (status === "published") {
		const name = String(current.name || "").trim();
		const price = Number(current.price || 0);
		if (
			!name ||
			!Array.isArray(current.lines) ||
			current.lines.length === 0 ||
			!Number.isFinite(price) ||
			price <= 0
		) {
			fail("validation.basket_not_publishable", 400);
		}
	}
	const updated = await models.Basket.findOneAndUpdate(
		{
			_id: basket._id || basketId,
			...ownerFilter(actor),
			status: from,
		},
		{ $set: { status } },
		{ new: true }
	);
	if (!updated) fail("validation.basket_conflict", 409);
	return updated;
}

/** Duplique un panier en brouillon, version 1, créé par l'acteur. */
async function duplicateBasket({ actor, basketId, models = defaultModels() } = {}) {
	assertActor(actor);
	const source = await loadOwnedBasket({ actor, basketId, models });
	const current = basketData(source);
	const data = {
		...pick(current, BASKET_FIELDS),
		creator: creatorOf(actor),
		status: "draft",
		version: 1,
	};
	validateBasketData(data);
	return models.Basket.create(data);
}

/** Liste des paniers de l'acteur (tous pour un admin). */
async function listOwnBaskets({ actor, status, models = defaultModels() } = {}) {
	assertActor(actor);
	const filter = ownerFilter(actor);
	if (status !== undefined && status !== null && status !== "") {
		if (!BASKET_STATUSES.includes(status)) {
			fail("validation.basket_status_invalid", 400);
		}
		filter.status = status;
	}
	const baskets = await models.Basket.find(filter);
	return Promise.all(
		(baskets || []).map((basket) => buildView(basket, models, { owner: true }))
	);
}

/** Détail d'un panier pour son créateur (producteur) ou un admin. */
async function getBasket({ actor, basketId, models = defaultModels() } = {}) {
	assertActor(actor);
	const basket = await loadOwnedBasket({ actor, basketId, models });
	return buildView(basket, models, { owner: true });
}

const displayName = (name) => {
	if (typeof name === "string") return name;
	if (name && typeof name === "object") {
		return name.fr || name.en || Object.values(name)[0] || null;
	}
	return null;
};

/** Produits utiles à l'affichage : nom, éventuellement facteur de poids. */
async function productInfo(models, ids) {
	if (!models.Product?.find || ids.length === 0) return new Map();
	try {
		const products = await models.Product.find(
			{ _id: { $in: ids } },
			"name conversionFactor"
		);
		return new Map((products || []).map((product) => [String(product._id), product]));
	} catch {
		return new Map();
	}
}

/** Saisonnalité publique par ligne, résumée via seasonalityService.summarize.
 *  Lecture optionnelle : sans modèle Seasonality, chaque ligne porte `null`. */
async function seasonalityForLines(models, lines) {
	const empty = lines.map(() => null);
	const ids = lines.map((line) => line.product).filter(Boolean);
	if (!models.Seasonality?.find || ids.length === 0) return empty;

	let docs;
	try {
		docs = await models.Seasonality.find({ product: { $in: ids } })
			.populate({
				path: "substitutions.product",
				select: "name price unit saleUnit images",
				match: { status: "approved", isActive: true, isPublic: { $ne: false } },
			})
			.lean();
	} catch {
		return empty;
	}

	const byProduct = new Map(
		(docs || []).map((doc) => [String(doc.product), doc])
	);

	return lines.map((line) => {
		const doc = byProduct.get(String(line.product));
		if (!doc) return null;
		const summary = summarize(doc);
		if (!summary) return null;

		// Le populate peut avoir écarté un substitut privé (`product: null`) :
		// il ne doit apparaître ni dans le map ni dans la vue.
		const byId = new Map(
			(doc.substitutions || [])
				.filter((entry) => entry?.product)
				.map((entry) => [
					String(entry.product._id || entry.product),
					{
						name: displayName(entry.product.name),
						price: entry.product.price,
					},
				])
		);
		return {
			...summary,
			substitutions: (summary.substitutions || []).map((substitution) => {
				const id = String(substitution.product?._id || substitution.product);
				const info = byId.get(id) || {};
				return {
					product: id,
					name: info.name,
					price: info.price,
					priceDifference: substitution.priceDifference,
				};
			}),
		};
	});
}

/** Construction partagée des vues. Sans `owner`, contrat acheteur exact ;
 *  avec `owner`, ajoute statut/créateur/abonnés et la saisonnalité par ligne. */
async function buildView(basket, models, { owner = false } = {}) {
	const current = basketData(basket);
	const lines = current.lines || [];
	const infos = await productInfo(
		models,
		lines.map((line) => line.product).filter(Boolean)
	);
	const viewLines = lines.map((line) => {
		const product = infos.get(String(line.product));
		return {
			product: line.product,
			name: displayName(product?.name),
			quantity: line.quantity,
			unit: line.unit,
			referencePrice: line.referencePrice,
		};
	});
	const referenceTotal = lines.reduce(
		(sum, line) =>
			sum +
			(Number.isFinite(Number(line.quantity)) &&
			Number.isFinite(Number(line.referencePrice))
				? Number(line.quantity) * Number(line.referencePrice)
				: 0),
		0
	);

	const view = pick(current, [
		"name",
		"description",
		"photo",
		"price",
		"rhythms",
		"version",
	]);
	view._id = current._id;
	view.lines = viewLines;
	view.referenceTotal = referenceTotal;

	// Le poids n'est affiché que si le facteur de conversion de chaque produit
	// est connu ; sinon on l'omet plutôt que d'inventer un poids.
	if (lines.length > 0 && lines.every((line) => {
		const product = infos.get(String(line.product));
		return product && Number.isFinite(Number(product.conversionFactor));
	})) {
		view.totalWeight = Math.round(
			lines.reduce(
				(sum, line) => sum + weightKgForQuantity(infos.get(String(line.product)), line.quantity),
				0
			) * 1000
		) / 1000;
	}

	if (owner) {
		const seasonalities = await seasonalityForLines(models, lines);
		view.lines = view.lines.map((line, index) => ({
			...line,
			seasonality: seasonalities[index],
		}));
		view.status = current.status;
		view.creator = current.creator;
		view.subscriberCount = models.SupplyProgram?.countDocuments
			? Number(
					await models.SupplyProgram.countDocuments({
						basket: current._id,
						status: "active",
					})
			  )
			: 0;
	}
	return view;
}

/** Borne de prix du catalogue : absente ou nombre fini positif, sinon refus. */
function priceBound(value) {
	if (value === undefined || value === null || value === "") return null;
	const number = Number(value);
	if (!Number.isFinite(number) || number < 0) {
		fail("validation.basket_price_filter_invalid", 400);
	}
	return number;
}

/** Catalogue acheteur : uniquement les paniers publiés. Les filtres catégorie
 *  et prix s'appliquent après la lecture (un panier n'a pas de catégorie
 *  propre : elle vient de ses lignes). */
async function listPublishedBaskets({ filters = {}, models = defaultModels() } = {}) {
	const query = { status: "published" };
	const producer = filters?.producer ?? filters?.producerId;
	if (producer !== undefined && producer !== null && producer !== "") {
		if (!mongoose.isValidObjectId(producer)) {
			fail("validation.basket_producer_invalid", 400);
		}
		query["creator.producer"] = producer;
	}
	const min = priceBound(filters?.priceMin ?? filters?.minPrice);
	const max = priceBound(filters?.priceMax ?? filters?.maxPrice);
	if (min !== null && max !== null && min > max) {
		fail("validation.basket_price_filter_invalid", 400);
	}

	let categoryProducts = null;
	if (filters?.category !== undefined && filters?.category !== null && filters?.category !== "") {
		if (typeof filters.category !== "string") {
			fail("validation.basket_category_invalid", 400);
		}
		const products = models.Product?.find
			? await models.Product.find(
					{ category: filters.category, ...PURCHASABLE_PRODUCT },
					"_id"
			  )
			: [];
		categoryProducts = new Set((products || []).map((product) => String(product._id)));
	}

	const baskets = await models.Basket.find(query);
	const published = (baskets || []).filter((basket) => {
		const data = basketData(basket);
		if ((data.status || "") !== "published") return false;
		const price = Number(data.price || 0);
		if (min !== null && !(price >= min)) return false;
		if (max !== null && !(price <= max)) return false;
		if (
			categoryProducts &&
			!(data.lines || []).some((line) => categoryProducts.has(String(line.product)))
		) {
			return false;
		}
		return true;
	});
	const views = await Promise.all(published.map((basket) => buildView(basket, models)));
	return withSellers(published, views, models);
}

/**
 * Supprime un panier jamais souscrit. Dès qu’un abonnement (même annulé) y
 * fait référence, l’historique en dépend : il faut l’archiver.
 */
async function deleteBasket({ actor, basketId, models = defaultModels() } = {}) {
	assertActor(actor);
	const basket = await loadOwnedBasket({ actor, basketId, models });
	const id = basket._id || basketId;
	// Un panier publié peut être souscrit à tout instant : il faut d’abord le
	// masquer, ce qui ferme la course entre la vérification et la suppression.
	if ((basketData(basket).status || "draft") === "published") {
		fail("validation.basket_delete_published", 409);
	}
	const subscribed = models.SupplyProgram?.exists
		? await models.SupplyProgram.exists({ basket: id })
		: models.SupplyProgram?.countDocuments
			? (await models.SupplyProgram.countDocuments({ basket: id })) > 0
			: false;
	if (subscribed) fail("validation.basket_has_subscriptions", 409);
	const deleted = await models.Basket.findOneAndDelete({
		_id: id,
		...ownerFilter(actor),
		status: { $ne: "published" },
	});
	if (!deleted) fail("validation.basket_not_found", 404);
	return { _id: id };
}

/** Nom public d’un producteur : boutique, ferme, puis prénom + nom. */
function producerDisplayName(user) {
	const candidates = [
		user?.shopInfo?.shopName,
		user?.farmName,
		[user?.firstName, user?.lastName].filter(Boolean).join(" "),
	];
	const found = candidates.find((value) => typeof value === "string" && value.trim());
	return found ? found.trim() : "Producteur";
}

async function producerNames(models, ids) {
	const unique = [...new Set(ids.map(String))];
	const names = new Map(unique.map((id) => [id, producerDisplayName(null)]));
	if (unique.length === 0 || !models.User?.find) return names;
	const users = await models.User.find(
		{ _id: { $in: unique } },
		"farmName firstName lastName shopInfo.shopName"
	);
	for (const user of Array.isArray(users) ? users : []) {
		names.set(String(user._id), producerDisplayName(user));
	}
	return names;
}

/** Vendeur affiché à l’acheteur : producteur nommé, ou Harvests (admin, sans id). */
function sellerOf(basket, names) {
	const creator = basketData(basket).creator || {};
	if (creator.kind === "producer" && creator.producer) {
		const id = String(creator.producer?._id || creator.producer);
		return { kind: "producer", _id: id, name: names.get(id) || producerDisplayName(null) };
	}
	return { kind: "admin" };
}

async function withSellers(baskets, views, models) {
	const ids = baskets
		.map((basket) => basketData(basket).creator)
		.filter((creator) => creator?.kind === "producer" && creator.producer)
		.map((creator) => creator.producer?._id || creator.producer);
	const names = await producerNames(models, ids);
	return views.map((view, index) => ({ ...view, seller: sellerOf(baskets[index], names) }));
}

/** Producteurs proposant au moins un panier publié (filtre du catalogue). */
async function listPublishedProducers({ models = defaultModels() } = {}) {
	const baskets = await models.Basket.find({ status: "published", "creator.kind": "producer" });
	const counts = new Map();
	for (const basket of Array.isArray(baskets) ? baskets : []) {
		const data = basketData(basket);
		if (data.status !== "published" || data.creator?.kind !== "producer" || !data.creator.producer) continue;
		const id = String(data.creator.producer?._id || data.creator.producer);
		counts.set(id, (counts.get(id) || 0) + 1);
	}
	const names = await producerNames(models, [...counts.keys()]);
	return [...counts.entries()]
		.map(([id, basketCount]) => ({ _id: id, name: names.get(id), basketCount }))
		.sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

/** Fiche acheteur : un panier masqué, brouillon ou archivé est introuvable. */
async function getPublishedBasket({ basketId, models = defaultModels() } = {}) {
	if (!mongoose.isValidObjectId(basketId)) {
		fail("validation.basket_not_found", 404);
	}
	const basket = await models.Basket.findOne({
		_id: basketId,
		status: "published",
	});
	if (!basket || (basketData(basket).status || "") !== "published") {
		fail("validation.basket_not_found", 404);
	}
	const [view] = await withSellers([basket], [await buildView(basket, models)], models);
	return view;
}

module.exports = {
	createBasket,
	updateBasket,
	setBasketStatus,
	duplicateBasket,
	listOwnBaskets,
	getBasket,
	listPublishedBaskets,
	listPublishedProducers,
	getPublishedBasket,
	deleteBasket,
	buildView,
	resolveLines,
	defaultModels,
};
