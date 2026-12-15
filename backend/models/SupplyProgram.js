// Programme d'approvisionnement d'un compte professionnel (Jour 93).
//
// Un compte professionnel = un seul établissement (décision du 02/12/2026) :
// le programme est rattaché au compte (`User`), sans `Organization`,
// `Establishment` ni `Membership`. Il décrit un rythme de livraison récurrent
// (jour(s), créneau, adresse) ; les occurrences datées sont générées au
// Jour 94. `Subscription` n'a aucun lien : c'est un abonnement SaaS vendeur.
const mongoose = require("mongoose");
const {
	WEEKDAYS,
	SUPPLY_PROGRAM_RHYTHMS,
	SUPPLY_PROGRAM_STATUSES,
	canonicalWeekdays,
	isValidTime,
	timeToMinutes,
} = require("../utils/supplyProgram");

// Adresse de livraison du programme (même vocabulaire que la commande).
const supplyAddressSchema = new mongoose.Schema(
	{
		street: {
			type: String,
			required: [true, "validation.street_required"],
			trim: true,
		},
		city: {
			type: String,
			required: [true, "validation.city_required"],
			trim: true,
		},
		region: {
			type: String,
			required: [true, "validation.region_required"],
			trim: true,
		},
		country: {
			type: String,
			default: "Sénégal",
			trim: true,
		},
		instructions: {
			type: String,
			trim: true,
		},
	},
	{ _id: false }
);

// Créneau de livraison : heures au format HH:MM (UTC local du lieu).
const deliveryWindowSchema = new mongoose.Schema(
	{
		start: {
			type: String,
			required: [true, "validation.supply_program_window_required"],
			validate: {
				validator: isValidTime,
				message: "validation.supply_program_window_invalid",
			},
		},
		end: {
			type: String,
			required: [true, "validation.supply_program_window_required"],
			validate: {
				validator: isValidTime,
				message: "validation.supply_program_window_invalid",
			},
		},
	},
	{ _id: false }
);

const supplyProgramSchema = new mongoose.Schema(
	{
		// Compte professionnel propriétaire (acheteur restaurateur).
		account: {
			type: mongoose.Schema.Types.ObjectId,
			ref: "User",
			required: [true, "validation.supply_program_account_required"],
		},

		name: {
			type: String,
			required: [true, "validation.supply_program_name_required"],
			trim: true,
			maxlength: [
				120,
				"validation.supply_program_name_maxlength",
			],
		},

		rhythm: {
			type: String,
			enum: {
				values: SUPPLY_PROGRAM_RHYTHMS,
				message: "validation.supply_program_rhythm_invalid",
			},
			default: "weekly",
		},

		// Jours de livraison (weekly / biweekly). Vide pour daily / monthly.
		deliveryDays: {
			type: [
				{
					type: String,
					enum: {
						values: WEEKDAYS,
						message: "validation.supply_program_days_invalid",
					},
				},
			],
			default: [],
			set: canonicalWeekdays,
			validate: {
				validator(value) {
					if (this.rhythm !== "weekly" && this.rhythm !== "biweekly") {
						return true;
					}
					return Array.isArray(value) && value.length > 0;
				},
				message: "validation.supply_program_days_required",
			},
		},

		// Jour du mois pour le rythme monthly (1-28 : présent tous les mois).
		monthlyDay: {
			type: Number,
			cast: "validation.supply_program_monthly_day_invalid",
			required: [
				function () {
					return this.rhythm === "monthly";
				},
				"validation.supply_program_monthly_day_invalid",
			],
			validate: {
				validator(value) {
					if (this.rhythm !== "monthly") return true;
					return (
						Number.isInteger(value) && value >= 1 && value <= 28
					);
				},
				message: "validation.supply_program_monthly_day_invalid",
			},
		},

		deliveryWindow: {
			type: deliveryWindowSchema,
			required: [true, "validation.supply_program_window_required"],
			validate: {
				validator(value) {
					// Les formats invalides sont déjà refusés par les champs.
					if (
						!value ||
						!isValidTime(value.start) ||
						!isValidTime(value.end)
					) {
						return true;
					}
					return timeToMinutes(value.end) > timeToMinutes(value.start);
				},
				message: "validation.supply_program_window_order_invalid",
			},
		},

		// Lettre d'accompagnement du programme : l'adresse de livraison est
		// obligatoire, ses champs rue/ville/région aussi.
		deliveryAddress: {
			type: supplyAddressSchema,
			required: [true, "validation.supply_program_address_required"],
		},

		status: {
			type: String,
			enum: {
				values: SUPPLY_PROGRAM_STATUSES,
				message: "validation.supply_program_status_invalid",
			},
			default: "active",
		},

		// Jour 98 — abonnement à un panier. Les champs sont optionnels : les
		// anciens programmes composés par le client restent lisibles. Le contenu
		// du panier est recopié dans l'occurrence au gel (Jour 100), d'où la
		// version mémorisée ici.
		basket: {
			type: mongoose.Schema.Types.ObjectId,
			ref: "Basket",
		},
		basketVersion: {
			type: Number,
			min: [1, "validation.supply_program_basket_version_invalid"],
		},
		basketQuantity: {
			type: Number,
			default: 1,
			min: [1, "validation.supply_program_basket_quantity_invalid"],
			validate: {
				validator: Number.isInteger,
				message: "validation.supply_program_basket_quantity_invalid",
			},
		},
	},
	{ timestamps: true }
);

// Lecture des programmes d'un compte par statut (écrans des Jours 95-96).
supplyProgramSchema.index({ account: 1, status: 1 });

const SupplyProgram = mongoose.model("SupplyProgram", supplyProgramSchema);

module.exports = SupplyProgram;
module.exports.SUPPLY_PROGRAM_RHYTHMS = SUPPLY_PROGRAM_RHYTHMS;
module.exports.SUPPLY_PROGRAM_STATUSES = SUPPLY_PROGRAM_STATUSES;
module.exports.WEEKDAYS = WEEKDAYS;
module.exports.supplyAddressSchema = supplyAddressSchema;
module.exports.deliveryWindowSchema = deliveryWindowSchema;
