/**
 * Jours 95-96 — service des écrans « Mon programme ».
 *
 * Un compte professionnel = un seul établissement : toutes les requêtes sont
 * filtrées par `account`. Les modèles et l'étape de génération sont injectables
 * pour les tests (aucune connexion Mongo, .env = production).
 */
const mongoose = require("mongoose");
const AppError = require("../../utils/appError");
const SupplyProgram = require("../../models/SupplyProgram");
const SupplyProgramLine = require("../../models/SupplyProgramLine");
const DeliveryOccurrence = require("../../models/DeliveryOccurrence");
const occurrenceService = require("./occurrenceService");
const {
	SUPPLY_PROGRAM_STATUSES,
	startOfUTCDay,
} = require("../../utils/supplyProgram");
const {
	modificationState,
	predictedDeliveryDates,
	programSummary,
} = require("../../utils/supplyProgramView");

const DEFAULT_HORIZON_DAYS = 14;

const defaultModels = () => ({
	SupplyProgram,
	SupplyProgramLine,
	DeliveryOccurrence,
});

const fail = (message, statusCode) => {
	throw new AppError(message, statusCode);
};

/** Clé i18n d'erreur selon la raison du blocage. */
const blockErrorKey = (reason) =>
	reason === "cutoff"
		? "validation.supply_occurrence_cutoff_passed"
		: "validation.supply_occurrence_not_modifiable";

/**
 * Crée un programme et ses lignes. La validation est faite en mémoire avant
 * toute écriture : pas de programme orphelin si une ligne est invalide.
 */
async function createProgram({
	accountId,
	payload = {},
	now = new Date(),
	models = defaultModels(),
	generate = occurrenceService.generateOccurrences,
	horizonDays = DEFAULT_HORIZON_DAYS,
} = {}) {
	const { lines = [], ...programData } = payload;
	// La validation est intrinsèque au modèle : elle ne touche pas à la base
	// et n'a pas besoin d'être injectée avec les opérations d'écriture.
	const program = new SupplyProgram({ ...programData, account: accountId });
	const programErrors = program.validateSync();
	if (programErrors) {
		fail(Object.values(programErrors.errors)[0]?.message || "validation.supply_program_invalid", 400);
	}

	const placeholder = new mongoose.Types.ObjectId();
	const validatedLines = lines.map((line) => {
		const document = new SupplyProgramLine({
			...(line || {}),
			program: placeholder,
		});
		const errors = document.validateSync();
		if (errors) {
			fail(Object.values(errors.errors)[0]?.message || "validation.supply_program_line_quantity_invalid", 400);
		}
		return line;
	});

	const created = await models.SupplyProgram.create({ ...programData, account: accountId });
	const createdLines = await models.SupplyProgramLine.insertMany(
		validatedLines.map((line) => ({ ...line, program: created._id }))
	);
	const generation = await generate({ now, models, horizonDays });
	const predicted = predictedDeliveryDates(created, now, horizonDays).map((date) => ({
		date,
		status: "scheduled",
	}));

	return {
		...programSummary(created, createdLines, predicted, now),
		generated: generation?.inserted || 0,
		program: created,
		lines: createdLines,
	};
}

/** Liste des programmes du compte avec prix indicatif et prochaine date. */
async function listPrograms({
	accountId,
	now = new Date(),
	models = defaultModels(),
} = {}) {
	const programs = await models.SupplyProgram.find({ account: accountId });
	if (!Array.isArray(programs) || programs.length === 0) return [];
	const ids = programs.map((program) => program?._id).filter(Boolean);
	const lines = await models.SupplyProgramLine.find({ program: { $in: ids } });
	const occurrences = await models.DeliveryOccurrence.find({
		program: { $in: ids },
		date: { $gte: startOfUTCDay(now) },
	});

	const linesByProgram = new Map();
	for (const line of lines || []) {
		const key = String(line?.program);
		if (!linesByProgram.has(key)) linesByProgram.set(key, []);
		linesByProgram.get(key).push(line);
	}
	const occurrencesByProgram = new Map();
	for (const occurrence of occurrences || []) {
		const key = String(occurrence?.program);
		if (!occurrencesByProgram.has(key)) occurrencesByProgram.set(key, []);
		occurrencesByProgram.get(key).push(occurrence);
	}

	return programs.map((program) =>
		programSummary(
			program,
			linesByProgram.get(String(program?._id)) || [],
			occurrencesByProgram.get(String(program?._id)) || [],
			now
		)
	);
}

/** Détail d'un programme : lignes et livraisons à venir. */
async function getProgram({
	accountId,
	programId,
	now = new Date(),
	models = defaultModels(),
} = {}) {
	const program = await models.SupplyProgram.findOne({
		_id: programId,
		account: accountId,
	});
	if (!program) fail("validation.supply_program_not_found", 404);
	const lines = await models.SupplyProgramLine.find({ program: programId });
	const occurrences = await models.DeliveryOccurrence.find({
		program: programId,
		date: { $gte: startOfUTCDay(now) },
	});
	return {
		...programSummary(program, lines, occurrences, now),
		program,
		lines: lines || [],
		upcoming: occurrences || [],
	};
}

/** Met en pause, reprend ou annule un programme du compte. */
async function setProgramStatus({
	accountId,
	programId,
	status,
	models = defaultModels(),
} = {}) {
	if (!SUPPLY_PROGRAM_STATUSES.includes(status)) {
		fail("validation.supply_program_status_invalid", 400);
	}
	const program = await models.SupplyProgram.findOneAndUpdate(
		{ _id: programId, account: accountId },
		{ $set: { status } },
		{ new: true }
	);
	if (!program) fail("validation.supply_program_not_found", 404);
	return program;
}

/** Charge une occurrence dont le programme appartient bien au compte. */
async function loadOwnedOccurrence({ accountId, programId, occurrenceId, models, now }) {
	const program = await models.SupplyProgram.findOne({
		_id: programId,
		account: accountId,
	});
	if (!program) fail("validation.supply_program_not_found", 404);
	const occurrence = await models.DeliveryOccurrence.findOne({
		_id: occurrenceId,
		program: programId,
	});
	if (!occurrence) fail("validation.supply_occurrence_not_found", 404);
	const state = modificationState(occurrence, now);
	if (!state.allowed) fail(blockErrorKey(state.reason), 400);
	return occurrence;
}

/**
 * Ajuste les quantités d'une occurrence en une seule écriture. Les produits,
 * unités et prix sont conservés : seule la quantité demandée change. Le filtre
 * `status: "scheduled"` empêche d'écraser un gel concurrent (Jour 94).
 */
async function updateOccurrence({
	accountId,
	programId,
	occurrenceId,
	lines = [],
	now = new Date(),
	models = defaultModels(),
} = {}) {
	const occurrence = await loadOwnedOccurrence({
		accountId, programId, occurrenceId, models, now,
	});
	const existing = (occurrence.lines || []).filter(Boolean);
	const updated = existing.map((line) => ({ ...line }));
	for (const requested of lines || []) {
		const quantity = Number(requested?.quantity);
		if (!Number.isFinite(quantity) || quantity <= 0) {
			fail("validation.supply_program_line_quantity_invalid", 400);
		}
		const index = updated.findIndex(
			(line) => String(line.product) === String(requested?.product)
		);
		if (index === -1) fail("validation.supply_program_line_product_required", 400);
		updated[index].quantity = quantity;
	}
	const result = await models.DeliveryOccurrence.updateOne(
		{ _id: occurrenceId, status: "scheduled", frozenAt: null },
		{ $set: { lines: updated } }
	);
	if (!result || result.modifiedCount === 0) {
		fail("validation.supply_occurrence_not_modifiable", 400);
	}
	return result;
}

/** Saute une livraison, seulement avant le cut-off. */
async function skipOccurrence({
	accountId,
	programId,
	occurrenceId,
	now = new Date(),
	models = defaultModels(),
} = {}) {
	await loadOwnedOccurrence({ accountId, programId, occurrenceId, models, now });
	const result = await models.DeliveryOccurrence.updateOne(
		{ _id: occurrenceId, status: "scheduled" },
		{ $set: { status: "skipped" } }
	);
	if (!result || result.modifiedCount === 0) {
		fail("validation.supply_occurrence_not_modifiable", 400);
	}
	return result;
}

/** Historique des livraisons passées du programme. */
async function getHistory({
	accountId,
	programId,
	now = new Date(),
	models = defaultModels(),
} = {}) {
	const program = await models.SupplyProgram.findOne({
		_id: programId,
		account: accountId,
	});
	if (!program) fail("validation.supply_program_not_found", 404);
	const occurrences = await models.DeliveryOccurrence.find({
		program: programId,
		date: { $lt: startOfUTCDay(now) },
		status: { $in: ["delivered", "skipped", "frozen"] },
	});
	return (occurrences || []).slice().sort((a, b) => new Date(b.date) - new Date(a.date));
}

module.exports = {
	createProgram,
	listPrograms,
	getProgram,
	setProgramStatus,
	updateOccurrence,
	skipOccurrence,
	getHistory,
	blockErrorKey,
};
