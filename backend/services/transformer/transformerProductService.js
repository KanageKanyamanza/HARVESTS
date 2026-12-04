const Product = require("../../models/Product");
const Transformer = require("../../models/Transformer");
const { toPlainText } = require("../../utils/localization");
const { testAccountScope } = require("../../utils/testAccounts");
const { assertProductLimit } = require("../../utils/subscriptionLimits");
const {
	resolveCreateStatus,
	resolveUpdateStatus,
	stripProtectedFields,
} = require("../../utils/vendorProductGuard");

/**
 * Service pour la gestion des produits du transformateur
 */

async function getMyProducts(transformerId) {
	const products = await Product.find({
		transformer: transformerId,
		userType: "transformer",
	}).sort("-createdAt");
	return products;
}

async function getProduct(productId, transformerId) {
	const product = await Product.findOne({
		_id: productId,
		transformer: transformerId,
		userType: "transformer",
	});

	if (!product) {
		throw new Error("Produit non trouvé");
	}

	return product;
}

async function createProduct(transformerId, productData) {
	// Vérifier les limites de produits selon le plan
	await assertProductLimit("transformer", transformerId);

	const {
		name,
		description,
		shortDescription,
		category,
		subcategory,
		tags,
		price,
		compareAtPrice,
		stock,
		minimumOrderQuantity,
		maximumOrderQuantity,
		unit,
		// Jour 90 — unité de vente, conversion et provenance
		saleUnit,
		conversionFactor,
		provenance,
		status,
		images,
		currency,
	} = productData;

	// Validation des champs obligatoires
	if (!name || !description || !category || !price || stock === undefined) {
		throw new Error("Tous les champs obligatoires doivent être remplis");
	}

	// Jour 45 (bascule bilingue) : on ne fige plus name/description/
	// shortDescription en chaîne ici — la forme brute (chaîne legacy ou
	// {fr, en}) est transmise telle quelle, productMiddleware.js (pre('save'))
	// la normalise et complète `en` par traduction automatique si absent.
	const plainNameForValidation = toPlainText(name, "");
	const plainDescriptionForValidation = toPlainText(description, "");

	if (!plainNameForValidation || !plainDescriptionForValidation) {
		throw new Error("Le nom et la description doivent être fournis");
	}

	// S'assurer que subcategory a une valeur par défaut si non fournie
	const finalSubcategory = subcategory || category || undefined;

	// Préparer les données du produit
	const productDataToCreate = {
		name,
		description,
		shortDescription: shortDescription || undefined,
		category,
		subcategory: finalSubcategory,
		tags: tags || [],
		price: parseFloat(price),
		compareAtPrice: compareAtPrice ? parseFloat(compareAtPrice) : undefined,
		inventory: {
			quantity: parseInt(stock) || 0,
		},
		minimumOrderQuantity:
			minimumOrderQuantity !== undefined ? minimumOrderQuantity : 0,
		maximumOrderQuantity: maximumOrderQuantity || undefined,
		unit: unit || "unité",
		saleUnit: saleUnit || undefined,
		conversionFactor: conversionFactor !== undefined ? conversionFactor : undefined,
		provenance: provenance || undefined,
		currency: currency || "XOF",
		// Jamais "approved" à la création : validation admin obligatoire
		status: resolveCreateStatus(status),
		images:
			images ?
				images.map((img, index) => ({
					...img,
					order: index,
					isPrimary: index === 0,
				}))
			:	[],
		transformer: transformerId,
		userType: "transformer",
	};

	// Jour 90 : currency, unit et les champs B2B sont bien persistés par le
	// modèle Product (l'ancien commentaire était faux).

	const product = await Product.create(productDataToCreate);

	return product;
}

// Jour 51 : la route PATCH /transformers/me/products/:id répondait « succès »
// sans rien enregistrer (fonction temporaire). Même logique que le producteur :
// champs réservés retirés et statut décidé par le garde-fou (validation admin
// obligatoire, retour en révision si le contenu d'un produit approuvé change).
async function updateProduct(productId, transformerId, updateData) {
	const product = await Product.findOne({
		_id: productId,
		transformer: transformerId,
	});

	if (!product) {
		throw new Error("Produit non trouvé");
	}

	const data = stripProtectedFields(updateData);
	const nextStatus = resolveUpdateStatus(product, updateData.status, data);
	Object.assign(product, data);
	if (nextStatus !== product.status) {
		if (product.status === "approved") product.isActive = false;
		product.status = nextStatus;
	}
	await product.save();

	return product;
}

async function deleteProduct(productId, transformerId) {
	const product = await Product.findOneAndDelete({
		_id: productId,
		transformer: transformerId,
		userType: "transformer",
	});

	if (!product) {
		throw new Error("Produit non trouvé");
	}

	return product;
}

async function submitProductForReview(productId, transformerId) {
	const product = await Product.findOneAndUpdate(
		{ _id: productId, transformer: transformerId },
		{ status: "pending-review" },
		{ new: true },
	);

	if (!product) {
		throw new Error("Produit non trouvé");
	}

	return product;
}

async function getPublicProducts(transformerId, isTestView = false) {
	// Vérifier que la boutique appartient au même périmètre que le visiteur
	const transformerExists = await Transformer.exists({
		_id: transformerId,
		...testAccountScope(isTestView),
	});
	if (!transformerExists) {
		throw new Error("Transformateur non trouvé");
	}

	const products = await Product.find({
		transformer: transformerId,
		userType: "transformer",
		status: "approved",
		isActive: true,
	}).sort("-createdAt");

	return products;
}

module.exports = {
	getMyProducts,
	getProduct,
	createProduct,
	updateProduct,
	deleteProduct,
	submitProductForReview,
	getPublicProducts,
};
