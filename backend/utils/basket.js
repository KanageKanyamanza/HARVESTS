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

/**
 * Lignes d'un panier recopiées dans un abonnement ou une occurrence (Jour 100).
 * Pure et sans Mongo : un sous-document Mongoose est lu via `toObject()` (une
 * copie `{ ...subdoc }` relirait `_doc`), et chaque quantité est multipliée par
 * le nombre de paniers commandés pour une livraison.
 */
function subscriptionLines(basket, quantity = 1) {
	const source = typeof basket?.toObject === "function" ? basket.toObject() : basket || {};
	const count = Number.isFinite(Number(quantity)) && Number(quantity) > 0 ? Number(quantity) : 1;
	return (Array.isArray(source.lines) ? source.lines : [])
		.filter(Boolean)
		.map((line) => ({
			product: line.product?._id || line.product,
			quantity: Number(line.quantity) * count,
			unit: line.unit,
			referencePrice: Number(line.referencePrice),
		}));
}

module.exports = {
	BASKET_STATUSES,
	BASKET_CREATOR_KINDS,
	BASKET_STATUS_TRANSITIONS,
	BASKET_FIELDS,
	isValidBasketPhoto,
	subscriptionLines,
};
