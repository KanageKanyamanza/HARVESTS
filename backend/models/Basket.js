// Panier composé par un producteur ou un admin (Jour 98).
//
// Un panier regroupe des produits en quantités fixées, avec un nom, une photo,
// une description et un prix fixé par son créateur. Le client ne compose pas :
// il s'abonnera à un panier publié (Jour 100). Les lignes reprennent l'unité de
// vente normalisée du Jour 90 et le prix de référence lu sur le produit.
const mongoose = require("mongoose");
const { SALE_UNITS } = require("../utils/productSaleUnit");
const { SUPPLY_PROGRAM_RHYTHMS } = require("../utils/supplyProgram");
const {
	BASKET_STATUSES,
	BASKET_CREATOR_KINDS,
	isValidBasketPhoto,
} = require("../utils/basket");

// Ligne d'un panier : produit en vente, quantité, unité de vente et prix de
// référence constaté côté serveur (jamais fourni par le client).
const basketLineSchema = new mongoose.Schema(
	{
		product: {
			type: mongoose.Schema.Types.ObjectId,
			ref: "Product",
			required: [true, "validation.basket_line_product_required"],
		},
		quantity: {
			type: Number,
			required: [true, "validation.basket_line_quantity_invalid"],
			cast: "validation.basket_line_quantity_invalid",
			validate: {
				validator(value) {
					return Number.isFinite(value) && value > 0;
				},
				message: "validation.basket_line_quantity_invalid",
			},
		},
		unit: {
			type: String,
			enum: {
				values: SALE_UNITS,
				message: "validation.basket_line_unit_invalid",
			},
			required: [true, "validation.basket_line_unit_invalid"],
		},
		referencePrice: {
			type: Number,
			required: [true, "validation.basket_line_price_required"],
			cast: "validation.basket_line_price_invalid",
			min: [0, "validation.basket_line_price_invalid"],
			validate: {
				validator: Number.isFinite,
				message: "validation.basket_line_price_invalid",
			},
		},
	},
	{ _id: false }
);

// Créateur : producteur (User) ou administrateur (Admin). Le champ porteur est
// requis selon le kind, sans aucun branchement sur Organization/Establishment.
const basketCreatorSchema = new mongoose.Schema(
	{
		kind: {
			type: String,
			enum: {
				values: BASKET_CREATOR_KINDS,
				message: "validation.basket_creator_kind_invalid",
			},
			required: [true, "validation.basket_creator_required"],
		},
		producer: {
			type: mongoose.Schema.Types.ObjectId,
			ref: "User",
			required: [
				function () {
					return this.kind === "producer";
				},
				"validation.basket_creator_producer_required",
			],
		},
		admin: {
			type: mongoose.Schema.Types.ObjectId,
			ref: "Admin",
			required: [
				function () {
					return this.kind === "admin";
				},
				"validation.basket_creator_admin_required",
			],
		},
	},
	{ _id: false }
);

const basketSchema = new mongoose.Schema(
	{
		name: {
			type: String,
			required: [true, "validation.basket_name_required"],
			trim: true,
			maxlength: [120, "validation.basket_name_maxlength"],
		},
		description: {
			type: String,
			trim: true,
			maxlength: [1000, "validation.basket_description_maxlength"],
		},
		photo: {
			type: String,
			trim: true,
			validate: {
				validator: isValidBasketPhoto,
				message: "validation.basket_photo_invalid",
			},
		},
		creator: {
			type: basketCreatorSchema,
			required: [true, "validation.basket_creator_required"],
		},
		lines: {
			type: [basketLineSchema],
			default: [],
			validate: {
				// Un produit ne figure qu'une fois dans un panier.
				validator(value) {
					const ids = (value || [])
						.filter(Boolean)
						.map((line) => String(line.product?._id || line.product));
					return new Set(ids).size === ids.length;
				},
				message: "validation.basket_line_duplicate",
			},
		},
		// Prix du panier fixé par son créateur, pas la somme des lignes.
		price: {
			type: Number,
			default: 0,
			min: [0, "validation.basket_price_invalid"],
			validate: {
				validator: Number.isFinite,
				message: "validation.basket_price_invalid",
			},
		},
		// Rythmes proposés pour l'abonnement (le client choisira plus tard).
		rhythms: {
			type: [
				{
					type: String,
					enum: {
						values: SUPPLY_PROGRAM_RHYTHMS,
						message: "validation.basket_rhythms_invalid",
					},
				},
			],
			default: ["weekly"],
			validate: {
				validator(value) {
					return Array.isArray(value) && value.length > 0;
				},
				message: "validation.basket_rhythms_required",
			},
		},
		status: {
			type: String,
			enum: {
				values: BASKET_STATUSES,
				message: "validation.basket_status_invalid",
			},
			default: "draft",
		},
		version: {
			type: Number,
			default: 1,
			min: [1, "validation.basket_version_invalid"],
			validate: {
				validator: Number.isInteger,
				message: "validation.basket_version_invalid",
			},
		},
	},
	{ timestamps: true }
);

basketSchema.index({ status: 1 });
basketSchema.index({ "creator.producer": 1, status: 1 });

const Basket = mongoose.model("Basket", basketSchema);

module.exports = Basket;
module.exports.BASKET_STATUSES = BASKET_STATUSES;
module.exports.BASKET_CREATOR_KINDS = BASKET_CREATOR_KINDS;
module.exports.basketLineSchema = basketLineSchema;
module.exports.basketCreatorSchema = basketCreatorSchema;
