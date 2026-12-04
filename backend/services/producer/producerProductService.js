const Product = require('../../models/Product');
const { toPlainText } = require('../../utils/localization');
const { assertProductLimit } = require('../../utils/subscriptionLimits');
const {
  stripProtectedFields,
  resolveCreateStatus,
  resolveUpdateStatus,
} = require('../../utils/vendorProductGuard');

/**
 * Service pour la gestion des produits du producteur
 */

async function getProducts(producerId) {
  const products = await Product.find({ producer: producerId })
    .sort('-createdAt');
  return products;
}

async function createProduct(producerId, productData) {
  const {
    name, description, shortDescription, category, subcategory,
    tags, price, compareAtPrice, stock, minimumOrderQuantity,
    maximumOrderQuantity, unit, currency, status, images,
    saleUnit, conversionFactor, provenance
  } = productData;

  if (!name || !description || !category || !price || stock === undefined) {
    throw new Error('product.required_fields');
  }

  // Jour 59 (sécurité) : la limite du plan n'était vérifiée que côté interface
  await assertProductLimit('producer', producerId);

  // Jour 45 (bascule bilingue) : on ne fige plus name/description/
  // shortDescription en chaîne ici — la forme brute (chaîne legacy ou
  // {fr, en}) est transmise telle quelle, productMiddleware.js (pre('save'))
  // la normalise et complète `en` par traduction automatique si absent.
  const plainNameForValidation = toPlainText(name, '');
  const plainDescriptionForValidation = toPlainText(description, '');

  if (!plainNameForValidation || !plainDescriptionForValidation) {
    throw new Error('product.name_description_required');
  }

  const productDataToCreate = {
    name,
    description,
    shortDescription: shortDescription || undefined,
    category,
    subcategory: subcategory || category || undefined,
    tags: tags || [],
    price: parseFloat(price),
    compareAtPrice: compareAtPrice ? parseFloat(compareAtPrice) : undefined,
    inventory: {
      quantity: parseInt(stock) || 0
    },
    minimumOrderQuantity: minimumOrderQuantity !== undefined ? minimumOrderQuantity : 0,
    maximumOrderQuantity: maximumOrderQuantity || undefined,
    unit: unit || 'unité',
    // Jour 90 — unité de vente normalisée (facultative, compatibilité ascendante)
    saleUnit: saleUnit || undefined,
    conversionFactor: conversionFactor !== undefined ? conversionFactor : undefined,
    provenance: provenance || undefined,
    currency: currency || 'XOF',
    // Jamais "approved" à la création : validation admin obligatoire
    status: resolveCreateStatus(status),
    images: images ? images.map((img, index) => ({
      ...img,
      order: index,
      isPrimary: index === 0
    })) : [],
    producer: producerId,
    userType: 'producer'
  };
  
  return await Product.create(productDataToCreate);
}

async function getProduct(productId, producerId) {
  const product = await Product.findOne({
    _id: productId,
    producer: producerId
  });
  
  if (!product) {
    throw new Error('product.not_found');
  }
  
  return product;
}

async function updateProduct(productId, producerId, updateData) {
  const product = await Product.findOne({
    _id: productId,
    producer: producerId
  });
  
  if (!product) {
    throw new Error('product.not_found');
  }

  // Jour 45 (bascule bilingue) : name/description/shortDescription passent
  // tels quels à product.save() ci-dessous ; productMiddleware.js s'occupe
  // de la normalisation et de la traduction automatique.
  // Champs réservés à l'admin/au système retirés, statut décidé par le
  // garde-fou (voir utils/vendorProductGuard.js) : validation admin
  // obligatoire, y compris après modification du contenu d'un produit
  // approuvé.
  const data = stripProtectedFields(updateData);
  const nextStatus = resolveUpdateStatus(product, updateData.status, data);
  Object.assign(product, data);
  if (nextStatus !== product.status) {
    if (product.status === 'approved') product.isActive = false;
    product.status = nextStatus;
  }
  await product.save();
  
  return product;
}

async function deleteProduct(productId, producerId) {
  const product = await Product.findOneAndDelete({
    _id: productId,
    producer: producerId
  });
  
  if (!product) {
    throw new Error('product.not_found');
  }
  
  return product;
}

module.exports = {
  getProducts,
  createProduct,
  getProduct,
  updateProduct,
  deleteProduct
};

