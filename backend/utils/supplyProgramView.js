/**
 * Jours 95-96 — calculs de présentation d'un programme d'approvisionnement.
 *
 * Fonctions pures, sans Mongo : prix indicatif, prochaine livraison et
 * possiblité d'ajustement (le message affiché dépend de la raison du blocage).
 */
const {
	startOfUTCDay,
	isCutoffReached,
	occurrenceDatesBetween,
} = require("./supplyProgram");

const OPEN_STATUSES = new Set(["scheduled", "frozen"]);

/** Total indicatif d'une livraison, en FCFA entiers. */
function estimateDeliveryTotal(lines) {
	return Math.round(
		(lines || []).reduce((total, line) => {
			const quantity = Number(line?.quantity);
			const price = Number(line?.referencePrice);
			if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(price) || price < 0) {
				return total;
			}
			return total + quantity * price;
		}, 0)
	);
}

/** Première date de livraison à venir (minuit UTC), ou null. */
function nextDeliveryDate(occurrences, now = new Date()) {
	const start = startOfUTCDay(now);
	if (!start) return null;
	const dates = (occurrences || [])
		.filter(
			(occurrence) =>
				occurrence && OPEN_STATUSES.has(occurrence.status) &&
				startOfUTCDay(occurrence.date) >= start
		)
		.map((occurrence) => startOfUTCDay(occurrence.date))
		.filter(Boolean)
		.sort((a, b) => a - b);
	return dates[0] || null;
}

/**
 * État d'ajustement d'une occurrence. `reason` est la clé lue par l'interface
 * pour afficher pourquoi l'action est bloquée (et non seulement qu'elle l'est).
 */
function modificationState(occurrence, now = new Date()) {
	if (!occurrence) return { allowed: false, reason: "closed" };
	if (occurrence.status === "frozen" || occurrence.frozenAt) {
		return { allowed: false, reason: "frozen" };
	}
	if (occurrence.status !== "scheduled") {
		return { allowed: false, reason: "closed" };
	}
	const delivery = startOfUTCDay(occurrence.date);
	if (!delivery || delivery <= (now instanceof Date ? now : new Date(now))) {
		return { allowed: false, reason: "closed" };
	}
	if (isCutoffReached(occurrence.date, now)) {
		return { allowed: false, reason: "cutoff" };
	}
	return { allowed: true, reason: null };
}

/** Dates prévues d'un programme sur l'horizon, pour l'aperçu à la création. */
function predictedDeliveryDates(program, now = new Date(), horizonDays = 14) {
	const start = startOfUTCDay(now);
	if (!start) return [];
	const last = new Date(start.getTime() + Math.max(1, horizonDays) * 24 * 60 * 60 * 1000);
	return occurrenceDatesBetween(program, start, last);
}

/** Résumé affiché dans la liste et sur la fiche du programme. */
function programSummary(program, lines = [], occurrences = [], now = new Date(), extra = {}) {
	const nextDate = nextDeliveryDate(occurrences, now);
	const basket = extra.basket;
	const quantity = Number(extra.basketQuantity);
	return {
		id: program?._id,
		name: program?.name,
		rhythm: program?.rhythm,
		status: program?.status || "active",
		lineCount: (lines || []).filter(Boolean).length,
		indicativeTotal:
			basket && Number.isFinite(quantity) && quantity > 0
				? Math.round(Number(basket.price || 0) * quantity)
				: estimateDeliveryTotal(lines),
		nextDate,
		// Jour 100 : contexte de l'abonnement (absent sur les anciens programmes).
		...(basket?._id
			? {
					basket: basket._id,
					basketName: basket.name,
					basketPhoto: basket.photo || null,
					basketVersion: basket.version || 1,
					basketQuantity: quantity,
			  }
			: {}),
	};
}

module.exports = {
	OPEN_STATUSES,
	estimateDeliveryTotal,
	nextDeliveryDate,
	modificationState,
	predictedDeliveryDates,
	programSummary,
};
