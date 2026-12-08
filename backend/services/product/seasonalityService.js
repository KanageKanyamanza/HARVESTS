// Saisonnalité d'un produit (Jour 92) : lecture publique, saisie vendeur/admin
// et calcul de l'alerte de fin de saison qui propose une substitution.
const Seasonality = require("../../models/Seasonality");
const Product = require("../../models/Product");
const AppError = require("../../utils/appError");

// `product` sert de clé d'association dans attachToProducts (jamais exposé).
const PUBLIC_FIELDS = { product: 1, status: 1, availabilityMonths: 1, substitutions: 1, updatedAt: 1 };
const currentMonth = (date = new Date()) => date.getMonth() + 1;

/** Résumé public d'un document Seasonality (ou null). */
function summarize(doc, month = currentMonth()) {
	if (!doc) return null;
	const status = doc.status;
	const availabilityMonths = Array.isArray(doc.availabilityMonths) ? doc.availabilityMonths : [];
	const substitutions = (doc.substitutions || []).map((s) => ({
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
		.populate("substitutions.product", "name price unit saleUnit images")
		.lean();
	return doc ? summarize(doc) : null;
}

/** Attache `seasonality` à une liste de produits (objets plain). */
async function attachToProducts(products) {
	if (!Array.isArray(products) || products.length === 0) return products;
	const ids = products.map((p) => p._id).filter(Boolean);
	const docs = await Seasonality.find({ product: { $in: ids } })
		.select(PUBLIC_FIELDS)
		.populate("substitutions.product", "name price unit saleUnit images")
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
	// Les validateurs du sous-document ne voient pas `this.product` lors d'un
	// `findOneAndUpdate` : l'auto-substitution est refusée ici explicitement.
	const selfSubstitution = (data.substitutions || []).some(
		(entry) => String(entry?.product) === String(productId)
	);
	if (selfSubstitution) throw new AppError("validation.substitution_self_invalid", 400);
	const payload = {
		status: data.status,
		availabilityMonths: data.availabilityMonths,
		substitutions: data.substitutions,
	};
	const doc = await Seasonality.findOneAndUpdate(
		{ product: productId },
		{ $set: payload, $setOnInsert: { product: productId } },
		{ new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
	)
		.populate("substitutions.product", "name price unit saleUnit images")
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


