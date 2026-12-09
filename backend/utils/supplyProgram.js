/**
 * Jour 93 — constantes et helpers purs du programme d'approvisionnement.
 *
 * Aucune connexion Mongo. Les dates d'occurrence sont des dates calendaires
 * stockées à minuit UTC : la clé d'idempotence ne dépend pas de l'heure de la
 * journée (Jour 94 générera une occurrence par jour de livraison).
 */

const WEEKDAYS = Object.freeze([
	"monday",
	"tuesday",
	"wednesday",
	"thursday",
	"friday",
	"saturday",
	"sunday",
]);

const SUPPLY_PROGRAM_RHYTHMS = Object.freeze([
	"daily",
	"weekly",
	"biweekly",
	"monthly",
]);

const SUPPLY_PROGRAM_STATUSES = Object.freeze(["active", "paused", "cancelled"]);

const OCCURRENCE_STATUSES = Object.freeze([
	"scheduled",
	"frozen",
	"delivered",
	"skipped",
	"cancelled",
]);

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function isValidTime(value) {
	return typeof value === "string" && TIME_PATTERN.test(value);
}

/** Minutes depuis minuit, ou null si le format HH:MM est invalide. */
function timeToMinutes(value) {
	if (!isValidTime(value)) return null;
	const [hours, minutes] = value.split(":").map(Number);
	return hours * 60 + minutes;
}

/**
 * Forme canonique des jours : minuscules, dédoublonnés, jours connus triés
 * dans l'ordre de la semaine. Les valeurs inconnues sont conservées en fin de
 * liste pour que la validation du schéma les refuse explicitement (au lieu de
 * les faire disparaître en silence).
 */
function canonicalWeekdays(days) {
	if (days === null || days === undefined) return [];
	if (!Array.isArray(days)) return days;

	const seen = new Set();
	const known = [];
	const unknown = [];
	for (const raw of days) {
		const value = typeof raw === "string" ? raw.trim().toLowerCase() : raw;
		if (seen.has(value)) continue;
		seen.add(value);
		if (WEEKDAYS.includes(value)) known.push(value);
		else unknown.push(value);
	}
	known.sort((a, b) => WEEKDAYS.indexOf(a) - WEEKDAYS.indexOf(b));
	return [...known, ...unknown];
}

const DATE_PREFIX_PATTERN = /^(\d{4})-(\d{2})-(\d{2})/;

/** Date calendaire à minuit UTC, ou null si la valeur n'est pas une date. */
function normalizeOccurrenceDate(value) {
	if (value === null || value === undefined || value === "") return null;

	// Une chaîne « 2026-02-31 » serait roulée au 3 mars par V8 : on refuse une
	// date impossible au lieu de déplacer silencieusement la livraison.
	if (typeof value === "string") {
		const match = DATE_PREFIX_PATTERN.exec(value.trim());
		if (match) {
			const year = Number(match[1]);
			const month = Number(match[2]);
			const day = Number(match[3]);
			const strict = new Date(Date.UTC(year, month - 1, day));
			if (
				strict.getUTCFullYear() !== year ||
				strict.getUTCMonth() !== month - 1 ||
				strict.getUTCDate() !== day
			) {
				return null;
			}
			return strict;
		}
	}

	const date = value instanceof Date ? value : new Date(value);
	if (Number.isNaN(date.getTime())) return null;
	return new Date(
		Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
	);
}

/**
 * Clé d'idempotence d'une occurrence : `<programme>:<AAAA-MM-JJ>`.
 * Une même occurrence ne peut pas être générée deux fois (Jour 94).
 */
function buildOccurrenceKey(programId, date) {
	if (!programId) throw new TypeError("programId is required");
	const normalized = normalizeOccurrenceDate(date);
	if (!normalized) throw new TypeError("date must be a valid date");
	return `${String(programId)}:${normalized.toISOString().slice(0, 10)}`;
}

module.exports = {
	WEEKDAYS,
	SUPPLY_PROGRAM_RHYTHMS,
	SUPPLY_PROGRAM_STATUSES,
	OCCURRENCE_STATUSES,
	isValidTime,
	timeToMinutes,
	canonicalWeekdays,
	normalizeOccurrenceDate,
	buildOccurrenceKey,
};
