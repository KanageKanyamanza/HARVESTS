/**
 * Jour 98 — constantes et transitions des paniers.
 *
 * Module pur : aucune connexion Mongo, aucune écriture. Partagé entre le modèle
 * `Basket`, le service et les contrôleurs pour éviter toute dérive du
 * vocabulaire (statuts, créateur, champs modifiables).
 */

const BASKET_STATUSES = Object.freeze([
	"draft",
	"published",
	"hidden",
	"archived",
]);

const BASKET_CREATOR_KINDS = Object.freeze(["producer", "admin"]);

// Transitions autorisées. `archived` est définitif (aucune sortie).
const BASKET_STATUS_TRANSITIONS = Object.freeze({
	draft: ["published", "archived"],
	published: ["hidden", "archived"],
	hidden: ["published", "archived"],
	archived: [],
});

// Seuls ces champs peuvent venir d'un client : creator, status et version
// restent sous le contrôle du serveur.
const BASKET_FIELDS = Object.freeze([
	"name",
	"description",
	"photo",
	"price",
	"rhythms",
	"lines",
]);

/**
 * Photo d'un panier : URL http(s) absolue ou chemin relatif commençant par `/`.
 * Refuse notamment `javascript:`, `data:` et les chemins relatifs sans `/`
 * (`../../secret`), qui n'ont rien à faire dans un catalogue.
 */
function isValidBasketPhoto(value) {
	if (value === undefined || value === null || value === "") return true;
	if (typeof value !== "string") return false;
	const photo = value.trim();
	return /^https?:\/\/\S+$/i.test(photo) || photo.startsWith("/");
}

module.exports = {
	BASKET_STATUSES,
	BASKET_CREATOR_KINDS,
	BASKET_STATUS_TRANSITIONS,
	BASKET_FIELDS,
	isValidBasketPhoto,
};
