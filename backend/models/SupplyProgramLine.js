// Ligne d'un programme d'approvisionnement (Jour 93) : un produit, une
// quantité, l'unité de vente normalisée (Jour 90) et le prix de référence
// constaté à l'ajout. Le contenu réellement livré sera figé par occurrence
// (DeliveryOccurrence.lines) au cut-off du Jour 94.
const mongoose = require("mongoose");
const { SALE_UNITS } = require("../utils/productSaleUnit");

const supplyProgramLineSchema = new mongoose.Schema(
	{
		program: {
			type: mongoose.Schema.Types.ObjectId,
			ref: "SupplyProgram",
			required: [true, "validation.supply_program_line_program_required"],
		},

		product: {
			type: mongoose.Schema.Types.ObjectId,
			ref: "Product",
			required: [true, "validation.supply_program_line_product_required"],
		},

		// Quantité dans l'unité de vente. Positive et finie ; les décimales
		// sont acceptées (kg), le minimum du produit est contrôlé par le
		// service d'ajout (Jour 95).
		quantity: {
			type: Number,
			required: [true, "validation.supply_program_line_quantity_invalid"],
			cast: "validation.supply_program_line_quantity_invalid",
			validate: {
				validator(value) {
					return Number.isFinite(value) && value > 0;
				},
				message: "validation.supply_program_line_quantity_invalid",
			},
		},

		unit: {
			type: String,
			enum: {
				values: SALE_UNITS,
				message: "validation.supply_program_line_unit_invalid",
			},
			required: [true, "validation.supply_program_line_unit_invalid"],
		},

		// Prix indicatif d'une unité de vente, en FCFA (entier ou décimal).
		referencePrice: {
			type: Number,
			required: [true, "validation.supply_program_line_price_required"],
			cast: "validation.supply_program_line_price_invalid",
			min: [0, "validation.price_negative"],
			validate: {
				// `min` laisse passer Infinity : un prix infini n'est pas un prix.
				validator: Number.isFinite,
				message: "validation.supply_program_line_price_invalid",
			},
		},
	},
	{ timestamps: true }
);

// Un produit ne figure qu'une fois par programme (quantité à ajuster, pas
// deux lignes concurrentes).
supplyProgramLineSchema.index({ program: 1, product: 1 }, { unique: true });

const SupplyProgramLine = mongoose.model(
	"SupplyProgramLine",
	supplyProgramLineSchema
);

module.exports = SupplyProgramLine;
