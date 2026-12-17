/**
 * Jour 94 — génération des livraisons d'un programme, gel au cut-off de 18 h
 * et rappel à 16 h.
 *
 * Les modèles et la fonction de notification sont injectables : les tests
 * n'ouvrent jamais de connexion Mongo (le .env local pointe sur la production).
 * Toutes les dates sont des dates calendaires UTC (voir utils/supplyProgram).
 */
const Notification = require("../../models/Notification");
const Basket = require("../../models/Basket");
const SupplyProgram = require("../../models/SupplyProgram");
const SupplyProgramLine = require("../../models/SupplyProgramLine");
const DeliveryOccurrence = require("../../models/DeliveryOccurrence");
const {
	DEFAULT_HORIZON_DAYS,
	addDays,
	startOfUTCDay,
	occurrenceDatesBetween,
	buildOccurrenceKey,
	isCutoffReached,
	isReminderDue,
} = require("../../utils/supplyProgram");
const { subscriptionLines } = require("../../utils/basket");

const defaultModels = () => ({
	Basket,
	SupplyProgram,
	SupplyProgramLine,
	DeliveryOccurrence,
});

const isDuplicateKeyError = (error) =>
	error?.code === 11000 ||
	/E11000|duplicate key/i.test(error?.message || "") ||
	Boolean(error?.writeErrors?.some((entry) => entry?.code === 11000));

/**
 * Crée les occurrences des programmes actifs sur l'horizon (14 jours par
 * défaut). L'upsert filtré par `idempotencyKey` rend l'opération rejouable :
 * une occurrence existante — déjà figée ou modifiée — n'est jamais écrasée.
 */
async function generateOccurrences({
	now = new Date(),
	horizonDays = DEFAULT_HORIZON_DAYS,
	models = defaultModels(),
	programIds,
} = {}) {
	const empty = { attempted: 0, inserted: 0, skipped: 0 };
	// `programIds` limite la génération (création d'un programme) ; le worker
	// traite tous les programmes actifs.
	const programs = await models.SupplyProgram.find(
		Array.isArray(programIds)
			? { status: "active", _id: { $in: programIds } }
			: { status: "active" }
	);
	if (!Array.isArray(programs) || programs.length === 0) return empty;

	const ids = programs.map((program) => program?._id).filter(Boolean);
	if (ids.length === 0) return empty;
	const lines = await models.SupplyProgramLine.find({ program: { $in: ids } });

	const linesByProgram = new Map();
	for (const line of lines || []) {
		if (!line?.program) continue;
		const key = String(line.program);
		if (!linesByProgram.has(key)) linesByProgram.set(key, []);
		linesByProgram.get(key).push(line);
	}

	// Un programme sans ligne ne produit pas de livraison vide.
	const eligible = programs.filter(
		(program) => (linesByProgram.get(String(program?._id)) || []).length > 0
	);
	// Le contenu d'aujourd'hui a déjà été figé la veille à 18 h : générer à
	// partir de demain évite de créer une occurrence `scheduled` du jour J
	// que le rattrapage ne pourrait plus geler (ses requêtes exigent date > now).
	const from = addDays(startOfUTCDay(now), 1);
	const end = addDays(from, Math.max(1, horizonDays) - 1);
	const operations = [];
	for (const program of eligible) {
		for (const date of occurrenceDatesBetween(program, from, end)) {
			operations.push({
				updateOne: {
					filter: {
						idempotencyKey: buildOccurrenceKey(program._id, date),
					},
					update: {
						$setOnInsert: {
							program: program._id,
							date,
							status: "scheduled",
							lines: [],
							reminderSentAt: null,
						},
					},
					upsert: true,
				},
			});
		}
	}
	if (operations.length === 0) return empty;

	try {
		const result = await models.DeliveryOccurrence.bulkWrite(operations, {
			ordered: false,
		});
		const inserted = Number.isFinite(result?.upsertedCount)
			? result.upsertedCount
			: operations.length;
		return {
			attempted: operations.length,
			inserted,
			skipped: Math.max(0, operations.length - inserted),
		};
	} catch (error) {
		if (!isDuplicateKeyError(error)) throw error;
		const conflicts = Array.isArray(error?.writeErrors)
			? error.writeErrors.filter(isDuplicateKeyError).length
			: 1;
		const skipped = Math.min(operations.length, Math.max(1, conflicts));
		return {
			attempted: operations.length,
			inserted: operations.length - skipped,
			skipped,
		};
	}
}

/**
 * Fige le contenu des occurrences dont le cut-off est passé (18 h la veille).
 * Les lignes sont relues au moment du gel : c'est le contenu réellement livré.
 * Une occurrence déjà livrée, sautée, annulée ou gelée n'est jamais retouchée.
 */
async function freezeDueOccurrences({
	now = new Date(),
	models = defaultModels(),
	linesFor,
} = {}) {
	const candidates = await models.DeliveryOccurrence.find({
		status: "scheduled",
		date: { $gt: now, $lte: addDays(now, 1) },
	});
	const due = (Array.isArray(candidates) ? candidates : []).filter(
		(occurrence) =>
			occurrence &&
			occurrence.status === "scheduled" &&
			!occurrence.frozenAt &&
			isCutoffReached(occurrence.date, now)
	);

	// Un programme mis en pause ou annulé après la génération ne doit pas être
	// livré : ses occurrences sont closes au lieu d'être gelées.
	const programsById = new Map();
	if (due.length > 0) {
		const programs = await models.SupplyProgram.find({
			_id: { $in: [...new Set(due.map((occurrence) => String(occurrence.program)))] },
		});
		for (const program of Array.isArray(programs) ? programs : []) {
			programsById.set(String(program?._id), program);
		}
	}

	let frozen = 0;
	let failed = 0;
	let closed = 0;
	for (const occurrence of due) {
		const program = programsById.get(String(occurrence.program));
		const programStatus = program?.status || "active";
		if (programStatus === "paused" || programStatus === "cancelled") {
			try {
				occurrence.status = programStatus === "paused" ? "skipped" : "cancelled";
				await occurrence.save();
				closed += 1;
			} catch (error) {
				failed += 1;
				console.error(
					"⚠️ [Approvisionnement] Clôture d'occurrence impossible:",
					error?.message || error
				);
			}
			continue;
		}
		try {
			// Jour 100 : un abonnement puise son contenu dans le panier **au
			// moment du gel**. Une modification du créateur entre la souscription
			// et 18 h la veille s'applique donc aux occurrences non encore
			// figées, jamais à une livraison déjà gelée.
			let lines = null;
			if (program?.basket && models.Basket?.findOne) {
				const basket = await models.Basket.findOne({ _id: program.basket });
				const fromBasket = subscriptionLines(basket, program.basketQuantity);
				if (fromBasket.length > 0) lines = fromBasket;
			}
			if (!lines) {
				lines = linesFor
					? await linesFor(occurrence)
					: await models.SupplyProgramLine.find({
							program: occurrence.program,
					  });
			}
			occurrence.freeze(lines, now);
			await occurrence.save();
			frozen += 1;
		} catch (error) {
			failed += 1;
			console.error(
				"⚠️ [Approvisionnement] Gel d'occurrence impossible:",
				error?.message || error
			);
		}
	}
	return { due: due.length, frozen, failed, closed };
}

/** Notification in-app bilingue (le texte est choisi à la lecture). */
async function createDeliveryReminder({ account, occurrence, program, now }) {
	const deliveryDate = occurrence.date;
	const cutoffPassed = isCutoffReached(deliveryDate, now);
	const label = program?.name || "programme";
	const day = deliveryDate.toISOString().slice(0, 10);
	return Notification.createNotification({
		recipient: account?._id || account,
		recipientModel: "User",
		type: "supply_delivery_reminder",
		category: "order",
		priority: "medium",
		title: "Livraison de programme à vérifier",
		// Texte enregistré = repli ; le catalogue choisit la variante selon
		// `cutoffPassed` pour ne pas promettre un ajustement déjà passé.
		message: cutoffPassed
			? `Le contenu de votre livraison "${label}" du ${day} a été figé à 18 h.`
			: `Votre livraison "${label}" est prévue le ${day}. Vous pouvez encore l'ajuster jusqu'à 18 h.`,
		data: {
			programName: label,
			programId: occurrence.program,
			occurrenceId: occurrence._id,
			deliveryDate: deliveryDate.toISOString(),
			cutoffPassed,
			remindedAt: now instanceof Date ? now.toISOString() : null,
		},
	});
}

/**
 * Rappels à 16 h (ou lors d'un rattrapage avant le jour J). La réservation
 * `reminderSentAt` est atomique et précède l'envoi : deux cycles ne peuvent
 * pas notifier deux fois, et un envoi raté libère la réservation.
 */
async function sendDueReminders({
	now = new Date(),
	models = defaultModels(),
	notify = createDeliveryReminder,
} = {}) {
	const summary = { due: 0, sent: 0, skipped: 0, failed: 0 };
	const candidates = await models.DeliveryOccurrence.find({
		date: { $gt: now, $lte: addDays(now, 1) },
		status: { $in: ["scheduled", "frozen"] },
		reminderSentAt: null,
	});
	const due = (Array.isArray(candidates) ? candidates : []).filter(
		(occurrence) =>
			occurrence &&
			!occurrence.reminderSentAt &&
			isReminderDue(occurrence.date, now)
	);
	summary.due = due.length;
	if (due.length === 0) return summary;

	const programIds = [
		...new Set(due.map((occurrence) => String(occurrence.program)).filter(Boolean)),
	];
	const programs = await models.SupplyProgram.find({ _id: { $in: programIds } });
	const byId = new Map(
		(Array.isArray(programs) ? programs : []).map((program) => [
			String(program?._id),
			program,
		])
	);

	for (const occurrence of due) {
		const program = byId.get(String(occurrence.program));
		if (!program?.account || (program.status && program.status !== "active")) {
			summary.skipped += 1;
			continue;
		}
		const claim = await models.DeliveryOccurrence.updateOne(
			{ _id: occurrence._id, reminderSentAt: null },
			{ $set: { reminderSentAt: now } }
		);
		if (!claim || claim.modifiedCount === 0) {
			summary.skipped += 1;
			continue;
		}
		try {
			await notify({
				account: program.account,
				occurrence,
				program,
				now,
			});
			summary.sent += 1;
		} catch (error) {
			summary.failed += 1;
			console.error(
				"⚠️ [Approvisionnement] Rappel de livraison impossible:",
				error?.message || error
			);
			try {
				// Nouveau cycle possible : la notification n'a pas été envoyée.
				await models.DeliveryOccurrence.updateOne(
					{ _id: occurrence._id },
					{ $set: { reminderSentAt: null } }
				);
			} catch (releaseError) {
				console.error(
					"⚠️ [Approvisionnement] Libération du rappel impossible:",
					releaseError?.message || releaseError
				);
			}
		}
	}
	return summary;
}

module.exports = {
	generateOccurrences,
	freezeDueOccurrences,
	sendDueReminders,
	createDeliveryReminder,
};
