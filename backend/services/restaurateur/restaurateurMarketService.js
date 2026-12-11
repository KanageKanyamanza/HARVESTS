/**
 * Jour 97 — marché professionnel : catalogue des produits achetables.
 *
 * Un seul annuaire de fournisseurs existe déjà (`restaurateurSupplierService`
 * / `discoverSuppliers`) : le marché ne le recrée pas, il se contente de
 * joindre le vendeur de chaque produit. Toutes les fonctions acceptent leurs
 * modèles et leurs collaborateurs en paramètres : les tests n'ont besoin
 * d'aucune connexion Mongo (.env = production).
 */
const mongoose = require("mongoose");
const Product = require("../../models/Product");
const Seasonality = require("../../models/Seasonality");
const AppError = require("../../utils/appError");
const {
	SALE_UNITS,
	getSaleUnitInfo,
} = require("../../utils/productSaleUnit");
const seasonalityService = require("../product/seasonalityService");
const productPublicService = require("../product/productPublicService");

// Catégories du schéma Product : une valeur inconnue est un refus explicite,
// pas un filtre silencieusement ignoré.
const CATEGORIES = Object.freeze([
	"cereals",
	"vegetables",
	"fruits",
	"legumes",
	"tubers",
	"spices",
	"herbs",
	"nuts",
	"seeds",
	"dairy",
	"meat",
	"poultry",
	"fish",
	"processed-foods",
	"beverages",
	"other",
]);

// Unités historiques (texte libre) qui se normalisent vers une unité de vente
// acceptée par les programmes. Les autres produits restent visibles dans la
// fiche mais ne peuvent pas entrer dans un programme en un geste.
const LEGACY_PROGRAM_UNITS = Object.freeze([
	"kg",
	"bunch",
	"botte",
	"box",
	"caisse",
	"cagette",
	"pieces",
	"pièces",
	"piece",
	"pièce",
]);

const AVAILABILITY_FILTERS = Object.freeze([
	"in_season",
	"out_of_season",
	"end_of_season",
]);

const SUPPLIERS = Object.freeze(["producer", "transformer"]);

const DEFAULT_LIMIT = 12;
const MAX_LIMIT = 50;

const fail = (message, statusCode) => {
	throw new AppError(message, statusCode);
};

const defaultModels = () => ({ Product, Seasonality });

/** Échappe une valeur saisie avant de la transformer en expression régulière. */
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const positiveInt = (value, fallback) => {
	const number = Number.parseInt(value, 10);
	return Number.isFinite(number) && number > 0 ? number : fallback;
};

const monthOf = (now) => {
	const date = now instanceof Date ? now : new Date(now);
	return date.getUTCMonth() + 1;
};

const plain = (value) =>
	typeof value?.toObject === "function" ? value.toObject() : value || {};

/** Clause « produit achetable » : unité de vente utilisable par un programme. */
function eligibleUnitClause() {
	return {
		$or: [
			{ saleUnit: { $in: [...SALE_UNITS] } },
			{ saleUnit: null, unit: { $in: [...LEGACY_PROGRAM_UNITS] } },
		],
	};
}

/** Charge les calendriers saisonniers utiles au filtre de disponibilité. */
async function loadSeasonality(models) {
	const query = models.Seasonality.find({});
	if (query && typeof query.select === "function") {
		return query.select("product status availabilityMonths").lean();
	}
	return query;
}

/** Produits disponibles maintenant / hors saison / en fin de saison. */
function availabilityIds(docs, month) {
	const available = [];
	const out = [];
	const ending = [];
	for (const doc of docs || []) {
		const productId = doc?.product;
		if (!productId) continue;
		const months = Array.isArray(doc.availabilityMonths) ? doc.availabilityMonths : [];
		const isAvailable = doc.status === "year_round" || months.includes(month);
		if (isAvailable) available.push(productId);
		else out.push(productId);
		if (doc.status === "end_of_season") ending.push(productId);
	}
	return { available, out, ending };
}

function availabilityClause(value, month, docs) {
	const { available, out, ending } = availabilityIds(docs, month);
	const allIds = (docs || []).map((doc) => doc?.product).filter(Boolean);
	if (value === "in_season") {
		// Un produit sans calendrier est considéré disponible.
		return { $or: [{ _id: { $in: available } }, { _id: { $nin: allIds } }] };
	}
	if (value === "out_of_season") return { _id: { $in: out } };
	return { _id: { $in: ending } };
}

/**
 * Clauses de recherche du marché (sans la visibilité, calculée une seule fois
 * par requête : `applyVendorVisibility` interroge la base).
 */
function conditions({ query = {}, month, seasonalityDocs = [] }) {
	const clauses = [];

	const category = query.category?.trim?.() || query.category;
	if (category) {
		if (!CATEGORIES.includes(category)) fail("validation.market_category_invalid", 400);
		clauses.push({ category });
	}

	if (query.availability) {
		if (!AVAILABILITY_FILTERS.includes(query.availability)) {
			fail("validation.market_availability_invalid", 400);
		}
		clauses.push(availabilityClause(query.availability, month, seasonalityDocs));
	}

	if (query.supplier) {
		if (!mongoose.isValidObjectId(query.supplier)) {
			fail("validation.market_supplier_invalid", 400);
		}
		clauses.push({
			$or: [{ producer: query.supplier }, { transformer: query.supplier }],
		});
	}

	const provenance = typeof query.provenance === "string" ? query.provenance.trim() : "";
	if (provenance) {
		// Valeur choisie dans la liste des zones : correspondance exacte, sinon
		// « Nord » ramènerait aussi « Extrême-Nord ».
		const regex = new RegExp(`^${escapeRegex(provenance.slice(0, 80))}$`, "i");
		clauses.push({
			$or: [
				{ "provenance.zone": regex },
				{ "provenance.locality": regex },
			],
		});
	}

	const search = typeof query.search === "string" ? query.search.trim() : "";
	if (search) {
		const regex = new RegExp(escapeRegex(search.slice(0, 80)), "i");
		clauses.push({
			$or: [
				{ "name.fr": regex },
				{ "name.en": regex },
				{ name: regex },
			],
		});
	}

	return clauses;
}

function withClauses(scope, clauses) {
	return { ...scope, $and: [...(scope.$and || []), ...clauses] };
}

/** Visibilité commune à la liste et aux facettes (une seule requête). */
function scopedBase(isTestView, visibility) {
	return visibility(
		{
			status: "approved",
			isActive: true,
			isPublic: { $ne: false },
			userType: { $in: [...SUPPLIERS] },
		},
		isTestView
	);
}

function supplierName(supplier) {
	if (!supplier) return null;
	const candidate =
		supplier.farmName ||
		supplier.companyName ||
		supplier.businessName ||
		`${supplier.firstName || ""} ${supplier.lastName || ""}`.trim();
	return candidate || null;
}

function seasonalityView(seasonality) {
	if (!seasonality) {
		return {
			status: "year_round",
			availableNow: true,
			availabilityMonths: [],
			proposeSubstitution: false,
			substitutions: [],
		};
	}
	return {
		status: seasonality.status,
		availableNow: Boolean(seasonality.availableNow),
		availabilityMonths: Array.isArray(seasonality.availabilityMonths)
			? seasonality.availabilityMonths
			: [],
		proposeSubstitution: Boolean(seasonality.proposeSubstitution),
		substitutions: (seasonality.substitutions || [])
			.filter((entry) => entry?.product)
			.map((entry) => {
				const substitute = plain(entry.product);
				return {
					id: String(substitute._id || entry.product),
					name: substitute.name || null,
					price: Number(substitute.price) || 0,
					unit: getSaleUnitInfo(substitute).unit,
					priceDifference: Number(entry.priceDifference) || 0,
				};
			}),
	};
}

/** Vue « marché » d'un produit : prix à l'unité, minimum, provenance, vendeur. */
function marketProductView(product, month = monthOf(new Date())) {
	const source = plain(product);
	const saleInfo = getSaleUnitInfo(source);
	const supplierDoc = source.producer || source.transformer || null;
	const supplierType = source.producer ? "producer" : "transformer";
	const seasonality = seasonalityView(source.seasonality);
	return {
		id: String(source._id || source.id),
		name: source.name,
		description: source.description,
		category: source.category,
		subcategory: source.subcategory,
		price: Number(source.price) || 0,
		currency: source.currency || "FCFA",
		unit: saleInfo.unit,
		conversionFactorKg: saleInfo.conversionFactorKg,
		minimumOrderQuantity: saleInfo.minimumOrderQuantity,
		eligible: SALE_UNITS.includes(saleInfo.unit),
		provenance: {
			zone: source.provenance?.zone || null,
			locality: source.provenance?.locality || null,
			distanceKm:
				source.provenance?.distanceKm === undefined
					? null
					: source.provenance.distanceKm,
		},
		images: source.images || [],
		supplier: supplierDoc
			? {
					id: String(supplierDoc._id || supplierDoc),
					type: supplierType,
					name: supplierName(supplierDoc),
					region: supplierDoc.address?.region || supplierDoc.region || null,
			  }
			: null,
		seasonality,
		availableNow: seasonality.availableNow,
		createdAt: source.createdAt || null,
		// `month` est conservé pour les écrans qui affichent un calendrier.
		referenceMonth: month,
	};
}

const POPULATE = [
	["producer", "farmName firstName lastName address region"],
	["transformer", "companyName firstName lastName address region"],
];

const PRODUCT_FIELDS =
	"name description category subcategory price currency unit saleUnit conversionFactor minimumOrderQuantity provenance images isFeatured userType producer transformer createdAt";

function productQuery(models, filter, { skip = 0, limit = DEFAULT_LIMIT } = {}) {
	let query = models.Product.find(filter);
	for (const [path, select] of POPULATE) query = query.populate(path, select);
	return query.select(PRODUCT_FIELDS).sort("-isFeatured -createdAt").skip(skip).limit(limit);
}

const uniqueSorted = (values) =>
	[...new Set((values || []).filter(Boolean).map((value) => String(value)))].sort((a, b) =>
		a.localeCompare(b)
	);

/**
 * Liste paginée du marché : filtres catégorie, disponibilité, provenance,
 * fournisseur et recherche. Les facettes portent sur tout le périmètre
 * achetable, pas seulement la page renvoyée.
 */
async function listMarketProducts({
	query = {},
	isTestView = false,
	now = new Date(),
	models = defaultModels(),
	visibility = productPublicService.applyVendorVisibility,
	attachSeasonality = seasonalityService.attachToProducts,
} = {}) {
	const month = monthOf(now);
	const page = positiveInt(query.page, 1);
	const limit = Math.min(positiveInt(query.limit, DEFAULT_LIMIT), MAX_LIMIT);
	const skip = (page - 1) * limit;

	const needsSeasonality = Boolean(query.availability);
	const seasonalityDocs = needsSeasonality ? await loadSeasonality(models) : [];

	const scope = await scopedBase(isTestView, visibility);
	const filter = withClauses(scope, [
		eligibleUnitClause(),
		...conditions({ query, month, seasonalityDocs }),
	]);
	const scopeFilter = withClauses(scope, [eligibleUnitClause()]);

	const [products, total, categories, zones] = await Promise.all([
		productQuery(models, filter, { skip, limit }),
		models.Product.countDocuments(filter),
		models.Product.distinct("category", scopeFilter),
		models.Product.distinct("provenance.zone", scopeFilter),
	]);

	const withSeasonality = await attachSeasonality(products);
	return {
		products: (withSeasonality || []).map((product) => marketProductView(product, month)),
		total: Number(total) || 0,
		page,
		limit,
		totalPages: Math.ceil((Number(total) || 0) / limit),
		facets: {
			categories: uniqueSorted(categories),
			zones: uniqueSorted(zones),
		},
	};
}

/** Fiche produit du marché (même périmètre de visibilité que la liste). */
async function getMarketProduct({
	productId,
	isTestView = false,
	now = new Date(),
	models = defaultModels(),
	visibility = productPublicService.applyVendorVisibility,
	attachSeasonality = seasonalityService.attachToProducts,
} = {}) {
	if (!mongoose.isValidObjectId(productId)) {
		fail("validation.market_product_not_found", 404);
	}
	const filter = await visibility(
		{
			_id: productId,
			status: "approved",
			isActive: true,
			isPublic: { $ne: false },
			userType: { $in: [...SUPPLIERS] },
		},
		isTestView
	);
	let query = models.Product.findOne(filter);
	for (const [path, select] of POPULATE) query = query.populate(path, select);
	const product = await query.select(PRODUCT_FIELDS);
	if (!product) fail("validation.market_product_not_found", 404);
	const [withSeasonality] = await attachSeasonality([product]);
	return { product: marketProductView(withSeasonality, monthOf(now)) };
}

module.exports = {
	CATEGORIES,
	AVAILABILITY_FILTERS,
	SUPPLIERS,
	eligibleUnitClause,
	availabilityClause,
	availabilityIds,
	marketProductView,
	listMarketProducts,
	getMarketProduct,
};
