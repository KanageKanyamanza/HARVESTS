/**
 * Jour 89 — garde-fou d'accès à l'offre B2B.
 *
 * `User.subscriptionFeatures.b2bAccess` est aujourd'hui un simple libellé
 * recopié du plan d'abonnement (`Subscription` : gratuit → limited, standard →
 * medium, premium → priority). Ce module lui donne enfin un effet : seuil
 * `medium`, donc seuls les plans standard et premium accèdent à
 * l'approvisionnement professionnel. Les comptes de test sont exemptés pour
 * les recettes à venir (cf. décision utilisateur 02/12/2026).
 *
 * Un compte = un établissement : aucun établissement multiple, aucun rôle
 * délégué, aucun en-tête d'établissement — le socle du Jour 88 reste dormant.
 * Modules purs : aucune lecture de base, aucune mutation.
 */

const B2B_ACCESS_RANK = { limited: 0, medium: 1, priority: 2 };
const B2B_MIN_ACCESS = "medium";

/**
 * @param {object|null|undefined} user - utilisateur authentifié (document ou objet)
 * @returns {boolean} vrai si l'utilisateur peut accéder aux endpoints B2B
 */
function hasB2bAccess(user) {
	if (!user) return false;
	// Exemption limitée au restaurateur de test : l'annuaire /suppliers est
	// accessible à tout utilisateur connecté, on ne veut pas ouvrir l'offre B2B
	// à tous les comptes de test des autres métiers.
	if (user.isTestAccount === true && user.userType === "restaurateur") return true;

	const level = user.subscriptionFeatures?.b2bAccess;
	const rank = B2B_ACCESS_RANK[level];
	return rank !== undefined && rank >= B2B_ACCESS_RANK[B2B_MIN_ACCESS];
}

/**
 * Programmes d'approvisionnement : ouverts à tous les acheteurs sauf les
 * producteurs (décision utilisateur du 10/12/2026). L'offre reste payante :
 * même seuil d'abonnement que le reste du B2B, et tous les comptes de test de
 * ces rôles sont exemptés pour la recette.
 */
const SUPPLY_PROGRAM_ROLES = Object.freeze([
	"restaurateur",
	"transformer",
	"consumer",
	"exporter",
	"transporter",
]);

function canHaveSupplyPrograms(user) {
	return Boolean(user) && SUPPLY_PROGRAM_ROLES.includes(user.userType);
}

function hasSupplyProgramAccess(user) {
	if (!canHaveSupplyPrograms(user)) return false;
	if (user.isTestAccount === true) return true;
	return hasB2bAccess(user);
}

module.exports = {
	B2B_ACCESS_RANK,
	B2B_MIN_ACCESS,
	SUPPLY_PROGRAM_ROLES,
	hasB2bAccess,
	canHaveSupplyPrograms,
	hasSupplyProgramAccess,
};
