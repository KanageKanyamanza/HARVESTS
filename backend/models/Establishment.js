const mongoose = require("mongoose");

/**
 * Jour 88 — établissement : périmètre des commandes, des adresses et des
 * factures d'un client professionnel.
 *
 * Décision (02/12/2026) : un compte = un seul établissement, pas de
 * mini-comptes. Ce schéma reste en réserve, inutilisé et non exposé (ni API,
 * ni interface, ni `Membership`, ni en-tête X-Establishment-Id) pour un futur
 * lointain. Ne le brancher que sur une nouvelle décision explicite.
 */
const contactSchema = new mongoose.Schema(
	{
		label: { type: String, trim: true },
		name: { type: String, trim: true },
		email: {
			type: String,
			trim: true,
			lowercase: true,
			validate: {
				validator: (value) => !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
				message: "validation.email_invalid",
			},
		},
		phone: { type: String, trim: true },
		isPrimary: { type: Boolean, default: false },
	},
	{ _id: false }
);

const establishmentAddressSchema = new mongoose.Schema(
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
		country: { type: String, trim: true, default: "Senegal" },
		postalCode: { type: String, trim: true },
		coordinates: {
			latitude: Number,
			longitude: Number,
		},
	},
	{ _id: false }
);

const establishmentSchema = new mongoose.Schema(
	{
		organization: {
			type: mongoose.Schema.Types.ObjectId,
			ref: "Organization",
			required: [true, "validation.organization_required"],
			index: true,
		},

		// Compte principal de l'établissement (choix de l'inscription).
		// Décision (02/12/2026) : pas d'accès délégués ni de Membership.
		// Intention pour un futur branchement : `user` et `Organization.owner`
		// désigneraient le même compte (ObjectId aujourd'hui indépendants).
		user: {
			type: mongoose.Schema.Types.ObjectId,
			ref: "User",
			required: [true, "validation.user_required"],
			index: true,
		},

		name: {
			type: String,
			required: [true, "validation.name_required"],
			trim: true,
			maxlength: [150, "validation.company_name_maxlength_150"],
		},

		businessType: {
			type: String,
			enum: ["restaurant", "hotel", "cafe", "bar", "catering", "other"],
			default: "restaurant",
		},

		address: {
			type: establishmentAddressSchema,
			required: [true, "validation.address_required"],
		},

		// Zone de livraison : texte libre, compatible avec les futurs créneaux
		// (DeliverySlot du Jour 99) et les frais de livraison du Jour 100.
		deliveryZone: {
			type: String,
			required: [true, "validation.delivery_zone_required"],
			trim: true,
		},

		contacts: {
			type: [contactSchema],
			default: [],
		},

		// Facturation du compte (Jour 103) : un compte = un établissement,
		// donc une seule facture mensuelle par compte.
		separateInvoicing: {
			type: Boolean,
			default: false,
		},
	},
	{ timestamps: true }
);

establishmentSchema.index({ organization: 1, deliveryZone: 1 });

const Establishment = mongoose.model("Establishment", establishmentSchema);

module.exports = Establishment;
