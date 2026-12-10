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
 * Jour 94 — génération, cut-off et rappels.
 *
 * Toutes les heures sont en UTC, comme les créneaux du Jour 93 : une clé
 * d'occurrence ne dépend jamais du fuseau ni de l'heure de la journée.
 */
const CUT_OFF_HOUR = 18; // gel du contenu la veille à 18 h
const REMINDER_HOUR = 16; // rappel la veille à 16 h (avant le gel)
const DEFAULT_HORIZON_DAYS = 14;
const MAX_GENERATION_DAYS = 366; // garde-fou : un appel ne peut pas boucler sans fin
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

/** Date calendaire à minuit UTC (retourne null pour une entrée invalide). */
function startOfUTCDay(value) {
	return normalizeOccurrenceDate(value);
}

/** Nouvelle date décalée de `days` jours, en conservant l'heure (UTC). */
function addDays(value, days) {
	if (!normalizeOccurrenceDate(value)) return null;
	const date = value instanceof Date ? value : new Date(value);
	return new Date(date.getTime() + days * DAY_MS);
}

/** Clé `AAAA-MM-JJ` d'une date calendaire UTC. */
function toDateKey(value) {
	const date = normalizeOccurrenceDate(value);
	return date ? date.toISOString().slice(0, 10) : null;
}

/** Nom de jour anglais minuscule (vocabulaire de `WEEKDAYS`) en UTC. */
function weekdayName(value) {
	const date = normalizeOccurrenceDate(value);
	return date ? WEEKDAYS[(date.getUTCDay() + 6) % 7] : null;
}

/**
 * Ancrage d'un rythme `biweekly` : `createdAt` du programme, ou horodatage de
 * son ObjectId pour les documents anciens. Sans ancrage stable, deux passages
 * avec des horizons différents produiraient des semaines différentes.
 */
function programAnchorDate(program) {
	if (!program) return new Date(0);
	const fromCreated = normalizeOccurrenceDate(program.createdAt);
	if (fromCreated) return fromCreated;
	const id = program._id;
	if (id && typeof id.getTimestamp === "function") {
		const fromId = normalizeOccurrenceDate(id.getTimestamp());
		if (fromId) return fromId;
	}
	return new Date(0);
}

/** Lundi UTC de la semaine de la date (les semaines sont alignées). */
function isoWeekStart(value) {
	const date = normalizeOccurrenceDate(value);
	if (!date) return new Date(0);
	return addDays(date, -((date.getUTCDay() + 6) % 7));
}

/** Index de semaine signé entre une date et l'ancrage (multiple exact de 7 j). */
function weekIndex(value, anchor) {
	return Math.round((isoWeekStart(value) - isoWeekStart(anchor)) / WEEK_MS);
}

/**
 * Dates de livraison d'un programme dans l'intervalle [`from`, `to`] inclus,
 * à minuit UTC. Le rythme `biweekly` alterne à partir de la semaine d'ancrage.
 * Une valeur inconnue (rythme ou jour) ne génère rien : la validation du
 * schéma du Jour 93 la refuse déjà à l'écriture.
 */
function occurrenceDatesBetween(program, from, to) {
	const start = startOfUTCDay(from);
	const end = startOfUTCDay(to);
	if (!program || !start || !end || start > end) return [];

	const limit = addDays(start, MAX_GENERATION_DAYS);
	const cappedEnd = end > limit ? limit : end;
	const days = new Set(
		Array.isArray(program.deliveryDays) ? program.deliveryDays : []
	);
	const anchor = isoWeekStart(programAnchorDate(program));
	const monthlyDay = Number(program.monthlyDay);
	const result = [];

	for (let date = start; date <= cappedEnd; date = addDays(date, 1)) {
		let include = false;
		switch (program.rhythm) {
			case "daily":
				include = true;
				break;
			case "weekly":
				include = days.has(weekdayName(date));
				break;
			case "biweekly": {
				const index = weekIndex(date, anchor);
				const parity = ((index % 2) + 2) % 2;
				include = days.has(weekdayName(date)) && parity === 0;
				break;
			}
			case "monthly":
				// Même borne que le modèle : 1-28, présent dans tous les mois.
				include =
					Number.isInteger(monthlyDay) &&
					monthlyDay >= 1 &&
					monthlyDay <= 28 &&
					date.getUTCDate() === monthlyDay;
				break;
			default:
				include = false;
		}
		if (include) result.push(date);
	}
	return result;
}

/** Instant du gel : minuit UTC la veille + 18 h. */
function cutoffTimeForDate(value) {
	const date = startOfUTCDay(value);
	return date ? new Date(addDays(date, -1).getTime() + CUT_OFF_HOUR * 60 * 60 * 1000) : null;
}

/** Instant du rappel : minuit UTC la veille + 16 h. */
function reminderTimeForDate(value) {
	const date = startOfUTCDay(value);
	return date ? new Date(addDays(date, -1).getTime() + REMINDER_HOUR * 60 * 60 * 1000) : null;
}

/** Le cut-off est atteint entre 18 h la veille et le début du jour J. */
function isCutoffReached(date, now) {
	const delivery = startOfUTCDay(date);
	const instant = now instanceof Date ? now : new Date(now);
	if (!delivery || Number.isNaN(instant?.getTime())) return false;
	const cutoff = cutoffTimeForDate(delivery);
	return instant >= cutoff && instant < delivery;
}

/** Le rappel est dû entre 16 h la veille et le début du jour J. */
function isReminderDue(date, now) {
	const delivery = startOfUTCDay(date);
	const instant = now instanceof Date ? now : new Date(now);
	if (!delivery || Number.isNaN(instant?.getTime())) return false;
	const reminder = reminderTimeForDate(delivery);
	return instant >= reminder && instant < delivery;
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
	CUT_OFF_HOUR,
	REMINDER_HOUR,
	DEFAULT_HORIZON_DAYS,
	MAX_GENERATION_DAYS,
	isValidTime,
	timeToMinutes,
	canonicalWeekdays,
	normalizeOccurrenceDate,
	startOfUTCDay,
	addDays,
	toDateKey,
	weekdayName,
	programAnchorDate,
	isoWeekStart,
	weekIndex,
	occurrenceDatesBetween,
	cutoffTimeForDate,
	reminderTimeForDate,
	isCutoffReached,
	isReminderDue,
	buildOccurrenceKey,
};
