// Saisonnalité d'un produit (Jour 92) : lecture publique, saisie vendeur/admin
// et calcul de l'alerte de fin de saison qui propose une substitution.
const mongoose = require("mongoose");
const Seasonality = require("../../models/Seasonality");
const Product = require("../../models/Product");
const AppError = require("../../utils/appError");

// `product` sert de clé d'association dans attachToProducts (jamais exposé).
const PUBLIC_FIELDS = { product: 1, status: 1, availabilityMonths: 1, substitutions: 1, updatedAt: 1 };
const currentMonth = (date = new Date()) => date.getMonth() + 1;

// Un substitut n'est montré (et n'est accepté) que s'il est en vente sur le
// marché : sinon nom, prix et images d'un produit privé ou refusé fuiraient
// sur la fiche publique.
const PUBLIC_PRODUCT_MATCH = { status: "approved", isActive: true, isPublic: { $ne: false } };
const SUBSTITUTE_POPULATE = {
	path: "substitutions.product",
	select: "name price unit saleUnit images",
	match: PUBLIC_PRODUCT_MATCH,
};

/** Résumé public d'un document Seasonality (ou null). */
function summarize(doc, month = currentMonth()) {
	if (!doc) return null;
	const status = doc.status;
	const availabilityMonths = Array.isArray(doc.availabilityMonths) ? doc.availabilityMonths : [];
	// Un substitut masqué par le `match` du populate revient à null : on l'écarte.
	const substitutions = (doc.substitutions || []).filter((s) => s?.product).map((s) => ({
		product: s.product,
		priceDifference: s.priceDifference,
	}));
	const availableNow = status === "year_round" || availabilityMonths.includes(Number(month));
	const proposeSubstitution =
		(status === "end_of_season" || status === "out_of_season") && substitutions.length > 0;
	return {
		status,
		availabilityMonths,
		substitutions,
		availableNow,
		proposeSubstitution,
		updatedAt: doc.updatedAt,
	};
}

async function getSeasonalityForProduct(productId) {
	const doc = await Seasonality.findOne({ product: productId })
		.select(PUBLIC_FIELDS)
		.populate(SUBSTITUTE_POPULATE)
		.lean();
	return doc ? summarize(doc) : null;
}

/** Attache `seasonality` à une liste de produits (objets plain). */
async function attachToProducts(products) {
	if (!Array.isArray(products) || products.length === 0) return products;
	const ids = products.map((p) => p._id).filter(Boolean);
	const docs = await Seasonality.find({ product: { $in: ids } })
		.select(PUBLIC_FIELDS)
		.populate(SUBSTITUTE_POPULATE)
		.lean();
	const byProduct = new Map(docs.map((doc) => [String(doc.product), summarize(doc)]));
	return products.map((product) => {
		const plain = typeof product.toObject === "function" ? product.toObject() : { ...product };
		plain.seasonality = byProduct.get(String(product._id)) || null;
		return plain;
	});
}

/** Réservé au vendeur propriétaire ou à un admin. */
async function assertCanEdit(productId, user) {
	const product = await Product.findById(productId).select("producer transformer restaurateur");
	if (!product) throw new AppError("product.not_found", 404);
	if (user?.role === "admin" || user?.userType === "admin") return product;
	const ownerIds = [product.producer, product.transformer, product.restaurateur]
		.filter(Boolean)
		.map(String);
	if (!ownerIds.includes(String(user?.id || user?._id))) {
		throw new AppError("product.forbidden", 403);
	}
	return product;
}

async function upsertSeasonality(productId, data, user) {
	await assertCanEdit(productId, user);
	const substitutions = data?.substitutions ?? [];
	if (!Array.isArray(substitutions)) {
		throw new AppError("validation.substitution_product_required", 400);
	}
	const substituteIds = substitutions.map((entry) => entry?.product);
	if (substituteIds.some((id) => !mongoose.isValidObjectId(id))) {
		throw new AppError("validation.substitution_product_required", 400);
	}
	// Les validateurs du sous-document ne voient pas `this.product` lors d'un
	// `findOneAndUpdate` : l'auto-substitution est refusée ici explicitement,
	// sans tenir compte de la casse de l'identifiant.
	const sameId = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
	if (substituteIds.some((id) => sameId(id, productId))) {
		throw new AppError("validation.substitution_self_invalid", 400);
	}
	const uniqueIds = [...new Set(substituteIds.map((id) => String(id).toLowerCase()))];
	if (uniqueIds.length > 0) {
		const visible = await Product.countDocuments({
			_id: { $in: uniqueIds },
			...PUBLIC_PRODUCT_MATCH,
		});
		if (visible !== uniqueIds.length) {
			throw new AppError("validation.substitution_product_unavailable", 400);
		}
	}
	const payload = {
		status: data.status,
		availabilityMonths: data.availabilityMonths,
		substitutions,
	};
	const doc = await Seasonality.findOneAndUpdate(
		{ product: productId },
		{ $set: payload, $setOnInsert: { product: productId } },
		{ new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
	)
		.populate(SUBSTITUTE_POPULATE)
		.lean();
	return summarize(doc);
}

async function deleteSeasonality(productId, user) {
	await assertCanEdit(productId, user);
	await Seasonality.deleteOne({ product: productId });
}

module.exports = {
	currentMonth,
	summarize,
	getSeasonalityForProduct,
	attachToProducts,
	assertCanEdit,
	upsertSeasonality,
	deleteSeasonality,
};


