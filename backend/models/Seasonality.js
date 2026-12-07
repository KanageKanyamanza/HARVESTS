// Calendrier saisonnier d'un produit (Jour 91).
//
// Un document par produit : les mois où il est disponible, son état de saison
// et la table des produits de substitution proposés lorsque la saison se
// termine. Aucun champ saisonnier n'existait dans product/ : ce modèle est
// autonome et sera branché aux écrans du Jour 92 puis au marché du Jour 98.
//
// États (valeurs techniques, libellés bilingues côté interface) :
//   peak          → pleine saison
//   year_round    → toute l'année
//   end_of_season → fin de saison (déclenche la proposition de substitution)
//   out_of_season → hors saison
const mongoose = require("mongoose");

const SEASONALITY_STATUSES = Object.freeze([
	"peak",
	"year_round",
	"end_of_season",
	"out_of_season",
]);

// Écart de prix d'une substitution, en FCFA entiers. Négatif accepté : le
// produit proposé peut être moins cher que le produit indisponible.
const isIntegerAmount = {
	validator: Number.isInteger,
	message: "validation.price_difference_invalid",
};

const MONTHS = Object.freeze(Array.from({ length: 12 }, (_, i) => i + 1));

// Forme canonique des mois : vide plutôt que null, entiers triés et uniques.
// Appliquée à l'assignation et avant sauvegarde ; une mutation directe du
// tableau (`doc.availabilityMonths.push(…)`) ou un `$push` Mongo passe à côté
// et doit être revalidé côté écran (Jour 92).
const canonicalMonths = (months) => {
	if (months === null || months === undefined) return [];
	if (!Array.isArray(months)) return months;
	return [...new Set(months.map(Number))].sort((a, b) => a - b);
};

// Une ligne de la table de substitutions : le produit proposé et l'écart de
// prix constaté par rapport au produit saisonnier.
const substitutionSchema = new mongoose.Schema(
	{
		product: {
			type: mongoose.Schema.Types.ObjectId,
			ref: "Product",
			required: [true, "validation.substitution_product_required"],
		},
		priceDifference: {
			type: Number,
			default: 0,
			validate: isIntegerAmount,
		},
	},
	{ _id: false }
);

const seasonalitySchema = new mongoose.Schema(
	{
		// Un seul calendrier par produit : l'index unique évite deux vérités.
		product: {
			type: mongoose.Schema.Types.ObjectId,
			ref: "Product",
			required: [true, "validation.seasonality_product_required"],
			unique: true,
		},

		// Mois de disponibilité (1 = janvier … 12 = décembre). Vide pour un
		// produit hors saison ou « toute l'année » sans liste explicite.
		availabilityMonths: {
			type: [
				{
					type: Number,
					validate: {
						validator: (month) => Number.isInteger(month) && MONTHS.includes(month),
						message: "validation.availability_month_invalid",
					},
				},
			],
			default: [],
			// Stockage canonique quel que soit l'ordre saisi par l'écran vendeur.
			set: canonicalMonths,
			validate: {
				validator: (months) =>
					(months || []).every((month) => Number.isInteger(month) && MONTHS.includes(month)),
				message: "validation.availability_months_invalid",
			},
		},

		status: {
			type: String,
			enum: {
				values: SEASONALITY_STATUSES,
				message: "validation.seasonality_status_invalid",
			},
			default: "out_of_season",
		},

		// Table de substitutions : le produit proposé ne doit être ni le produit
		// lui-même, ni présent deux fois (deux écarts de prix contradictoires).
		substitutions: {
			type: [substitutionSchema],
			default: [],
			validate: [
				{
					// Une ligne nulle ou sans produit contourne le `required` du
					// sous-schéma (qui ne s'applique qu'aux objets) : on la refuse ici.
					validator(value) {
						return (value || []).every((entry) => entry && entry.product);
					},
					message: "validation.substitution_product_required",
				},
				{
					validator(value) {
						const parent = this?.product ? String(this.product) : null;
						if (!parent) return true;
						return (value || []).every((entry) => String(entry?.product) !== parent);
					},
					message: "validation.substitution_self_invalid",
				},
				{
					validator(value) {
						const ids = (value || []).map((entry) => String(entry?.product));
						return new Set(ids).size === ids.length;
					},
					message: "validation.substitution_duplicate",
				},
			],
		},
	},
	{ timestamps: true }
);

// Une mutation directe du tableau avant sauvegarde est recanonicalisée.
seasonalitySchema.pre("save", function () {
	if (Array.isArray(this.availabilityMonths)) {
		this.availabilityMonths = canonicalMonths(this.availabilityMonths);
	}
});

// Recherche inversée : « quels produits peut-on proposer à la place de X ? »
seasonalitySchema.index({ "substitutions.product": 1 });

/**
 * Le produit est-il disponible au mois demandé (1-12) ?
 * « Toute l'année » ignore la liste des mois.
 * @param {number} month
 * @returns {boolean}
 */
seasonalitySchema.methods.isAvailableInMonth = function (month) {
	const value = Number(month);
	if (!Number.isInteger(value) || !MONTHS.includes(value)) return false;
	if (this.status === "year_round") return true;
	return (this.availabilityMonths || []).includes(value);
};

const Seasonality = mongoose.model("Seasonality", seasonalitySchema);

module.exports = Seasonality;
module.exports.SEASONALITY_STATUSES = SEASONALITY_STATUSES;
module.exports.MONTHS = MONTHS;
module.exports.substitutionSchema = substitutionSchema;
