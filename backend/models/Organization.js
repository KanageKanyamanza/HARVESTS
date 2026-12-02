const mongoose = require("mongoose");

/**
 * Jour 88 — socle professionnel B2B.
 * L'organisation est l'entité contractuelle (titulaire, raison sociale,
 * conditions de paiement) ; les établissements en sont les sites de livraison
 * et de facturation. `User` reste le compte de connexion.
 *
 * Décision (02/12/2026) : un compte = un seul établissement. Ce schéma est
 * conservé en réserve pour un futur lointain, sans API ni interface publique.
 * Ne pas brancher le multi-établissements sans nouvelle décision explicite.
 */
const organizationSchema = new mongoose.Schema(
	{
		// Titulaire du compte (un User, quel que soit son rôle métier)
		owner: {
			type: mongoose.Schema.Types.ObjectId,
			ref: "User",
			required: [true, "validation.user_required"],
			index: true,
		},

		// Raison sociale
		businessName: {
			type: String,
			required: [true, "validation.business_name_required"],
			trim: true,
			maxlength: [150, "validation.company_name_maxlength_150"],
		},

		// NINEA : identifiant fiscal sénégalais, facultatif à l'inscription.
		// Aucune contrainte d'unicité ni de format dans ce jour.
		ninea: {
			type: String,
			trim: true,
			default: "",
		},

		// Conditions de paiement : mêmes valeurs que les préférences du
		// restaurateur, reprises comme source unique de vocabulaire.
		paymentTerms: {
			type: String,
			enum: ["immediate", "net-7", "net-15", "net-30"],
			default: "immediate",
		},

		// Plafond de crédit du compte (Jour 106 : source unique
		// `Restaurateur.paymentPreferences.creditLimit`), pas par établissement.
		creditLimit: {
			type: Number,
			default: 0,
			min: [0, "validation.credit_limit_negative"],
		},
	},
	{ timestamps: true }
);

organizationSchema.index({ owner: 1, businessName: 1 });

const Organization = mongoose.model("Organization", organizationSchema);

module.exports = Organization;
