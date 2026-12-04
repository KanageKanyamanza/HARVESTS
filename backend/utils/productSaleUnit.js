/**
 * Jour 90 — unité de vente normalisée des produits B2B.
 *
 * Source unique pour le schéma Product, le virtual `saleUnitInfo` et le
 * service de commande. Aucune connexion Mongo, aucune écriture : toutes les
 * fonctions sont pures et testables sans base.
 *
 * `conversionFactor` = poids net en kg d'UNE unité de vente (référence kg).
 * Le prix reste celui d'une unité de vente : le facteur sert au suivi des
 * poids (réception, Jour 101), pas au recalcul du prix.
 */
const SALE_UNITS = Object.freeze(["kg", "botte", "cagette", "pièce"]);

// Unités historiques des produits (`unit`, texte libre) → vocabulaire Jour 90.
// Les unités inconnues sont conservées telles quelles : aucun produit existant
// ne doit être refusé ni réécrit à l'insu du vendeur.
const LEGACY_UNIT_MAP = Object.freeze({
	kg: "kg",
	bunch: "botte",
	botte: "botte",
	box: "cagette",
	caisse: "cagette",
	cagette: "cagette",
	pieces: "pièce",
	pièces: "pièce",
	piece: "pièce",
	pièce: "pièce",
	unit: "unité",
});

function normalizeLegacyUnit(unit) {
	if (typeof unit !== "string" || !unit.trim()) return "unité";
	const trimmed = unit.trim();
	return LEGACY_UNIT_MAP[trimmed.toLowerCase()] || trimmed;
}

function positiveOrOne(value) {
	const number = Number(value);
	return Number.isFinite(number) && number > 0 ? number : 1;
}

function nonnegativeOrZero(value) {
	const number = Number(value);
	return Number.isFinite(number) && number >= 0 ? number : 0;
}

/** Informations d'unité de vente, avec repli sur les produits historiques. */
function getSaleUnitInfo(product = {}) {
	const declaredUnit =
		typeof product?.saleUnit === "string" && SALE_UNITS.includes(product.saleUnit)
			? product.saleUnit
			: null;

	return {
		unit: declaredUnit || normalizeLegacyUnit(product?.unit),
		conversionFactorKg: positiveOrOne(product?.conversionFactor),
		minimumOrderQuantity: nonnegativeOrZero(product?.minimumOrderQuantity),
		hasSaleUnit: Boolean(declaredUnit),
	};
}

/** Poids en kg d'une quantité donnée, arrondi au gramme près. */
function weightKgForQuantity(product, quantity) {
	const number = Number(quantity);
	if (!Number.isFinite(number) || number < 0) {
		throw new TypeError("quantity must be a non-negative finite number");
	}
	const kilograms = number * getSaleUnitInfo(product).conversionFactorKg;
	return Math.round(kilograms * 1000) / 1000;
}

/** Vérifie le minimum de commande, sans jamais lever d'exception sur l'entrée. */
function checkMinimumOrderQuantity(product, quantity) {
	const { minimumOrderQuantity: minimum, unit } = getSaleUnitInfo(product);
	const numericQuantity = Number(quantity);
	const value = Number.isFinite(numericQuantity) ? numericQuantity : quantity;
	return {
		ok: minimum === 0 || (Number.isFinite(numericQuantity) && value >= minimum),
		minimum,
		quantity: value,
		unit,
	};
}

module.exports = {
	SALE_UNITS,
	normalizeLegacyUnit,
	getSaleUnitInfo,
	weightKgForQuantity,
	checkMinimumOrderQuantity,
};
