// Occurrence datée d'un programme d'approvisionnement (Jour 93).
//
// Une ligne par date de livraison : elle porte le contenu figé au cut-off
// (lignes produit/quantité/unité/prix) et une clé d'idempotence
// `<programme>:<AAAA-MM-JJ>` pour que la génération du Jour 94 ne produise
// jamais deux fois la même occurrence. Les dates sont des dates calendaires
// stockées à minuit UTC (voir utils/supplyProgram.js).
const mongoose = require("mongoose");
const { SALE_UNITS } = require("../utils/productSaleUnit");
const {
	OCCURRENCE_STATUSES,
	buildOccurrenceKey,
	normalizeOccurrenceDate,
} = require("../utils/supplyProgram");

// Contenu figé d'une occurrence : copie des lignes du programme au cut-off.
const occurrenceLineSchema = new mongoose.Schema(
	{
		product: {
			type: mongoose.Schema.Types.ObjectId,
			ref: "Product",
			required: [true, "validation.supply_program_line_product_required"],
		},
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
		referencePrice: {
			type: Number,
			required: [true, "validation.supply_program_line_price_required"],
			cast: "validation.supply_program_line_price_invalid",
			min: [0, "validation.price_negative"],
			validate: {
				validator: Number.isFinite,
				message: "validation.supply_program_line_price_invalid",
			},
		},
	},
	{ _id: false }
);

const deliveryOccurrenceSchema = new mongoose.Schema(
	{
		program: {
			type: mongoose.Schema.Types.ObjectId,
			ref: "SupplyProgram",
			required: [true, "validation.delivery_occurrence_program_required"],
		},

		// Date calendaire de livraison, normalisée à minuit UTC.
		date: {
			type: Date,
			required: [true, "validation.delivery_occurrence_date_required"],
			set: (value) => normalizeOccurrenceDate(value),
		},

		status: {
			type: String,
			enum: {
				values: OCCURRENCE_STATUSES,
				message: "validation.delivery_occurrence_status_invalid",
			},
			default: "scheduled",
		},

		// Clé d'idempotence unique (programme + date). Calculée par défaut et
		// resynchronisée avant validation si la date a changé.
		idempotencyKey: {
			type: String,
			required: [true, "validation.delivery_occurrence_key_required"],
			unique: true,
			default: function () {
				try {
					return buildOccurrenceKey(this.program, this.date);
				} catch (error) {
					return undefined;
				}
			},
		},

		// Contenu figé au cut-off de 18 h la veille (Jour 94).
		lines: {
			type: [occurrenceLineSchema],
			default: [],
			validate: {
				// Seules les entrées nulles sont refusées ici : elles
				// contourneraient le `required` du sous-schéma. Un validateur
				// sur le tableau masquerait les erreurs de ses éléments.
				validator(value) {
					return (value || []).every((entry) => entry != null);
				},
				message: "validation.supply_program_line_product_required",
			},
		},

		frozenAt: {
			type: Date,
			default: null,
		},

		// Rappel de 16 h (Jour 94) : réservé atomiquement avant l'envoi pour
		// qu'un passage concurrent ou un rattrapage ne l'envoie pas deux fois.
		reminderSentAt: {
			type: Date,
			default: null,
		},
	},
	{ timestamps: true }
);

// Une seule occurrence par programme et par jour (double sécurité avec la
// clé d'idempotence).
deliveryOccurrenceSchema.index({ program: 1, date: 1 }, { unique: true });
// Lecture des livraisons à venir (Jour 107).
deliveryOccurrenceSchema.index({ status: 1, date: 1 });
// Rappels à envoyer : les occurrences déjà notifiées sont exclues (Jour 94).
deliveryOccurrenceSchema.index({ date: 1, reminderSentAt: 1 });

deliveryOccurrenceSchema.pre("validate", function () {
	if (this.program && this.date) {
		try {
			this.idempotencyKey = buildOccurrenceKey(this.program, this.date);
		} catch (error) {
			// La validation des champs requis produira le message.
		}
	}
});

/**
 * Fige le contenu de l'occurrence (cut-off) : copie des lignes fournies,
 * horodatage et passage scheduled → frozen. Aucune écriture en base.
 * Une occurrence déjà livrée, sautée ou annulée n'est jamais regelée.
 * @param {Array} lines
 * @param {Date} [at]
 * @returns {this}
 */
deliveryOccurrenceSchema.methods.freeze = function (lines, at = new Date()) {
	if (this.status !== "scheduled") return this;
	// Un ajustement du Jour 96 a déjà été écrit dans `occurrence.lines` : le
	// gel ne doit pas l'écraser avec la quantité du programme. On fusionne par
	// produit, en gardant les valeurs déjà présentes sur l'occurrence.
	const existing = new Map(
		(this.lines || []).filter(Boolean).map((line) => [String(line.product), line])
	);
	this.lines = (lines || []).map((line) => {
		const previous = existing.get(String(line.product));
		return {
			product: line.product,
			quantity: previous ? previous.quantity : line.quantity,
			unit: previous?.unit || line.unit,
			referencePrice:
				previous && Number.isFinite(previous.referencePrice)
					? previous.referencePrice
					: line.referencePrice,
		};
	});
	this.frozenAt = at;
	this.status = "frozen";
	return this;
};

/** Modifiable seulement avant le gel et tant que l'occurrence est prévue. */
deliveryOccurrenceSchema.methods.canBeModified = function () {
	return !this.frozenAt && this.status === "scheduled";
};

const DeliveryOccurrence = mongoose.model(
	"DeliveryOccurrence",
	deliveryOccurrenceSchema
);

module.exports = DeliveryOccurrence;
module.exports.OCCURRENCE_STATUSES = OCCURRENCE_STATUSES;
module.exports.occurrenceLineSchema = occurrenceLineSchema;
