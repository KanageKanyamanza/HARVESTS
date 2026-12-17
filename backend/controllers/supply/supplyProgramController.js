// Jours 95-96 — routes HTTP des écrans « Mon programme ».
// Le garde-fou B2B est posé sur le routeur (voir routes/supplyProgramRoutes.js).
const catchAsync = require("../../utils/catchAsync");
const AppError = require("../../utils/appError");
const programService = require("../../services/supply/programService");

const accountOf = (req) => req.user?._id || req.user?.id;

exports.listPrograms = catchAsync(async (req, res) => {
	const programs = await programService.listPrograms({
		accountId: accountOf(req),
		now: new Date(),
	});
	res.status(200).json({
		status: "success",
		results: programs.length,
		data: { programs },
	});
});

exports.createProgram = catchAsync(async (req, res) => {
	// Jour 100 : le client choisit un panier, il ne compose plus ses lignes.
	if (!req.body?.basket) {
		throw new AppError("validation.supply_program_basket_required", 400);
	}
	const program = await programService.createProgram({
		accountId: accountOf(req),
		payload: req.body || {},
		now: new Date(),
	});
	res.status(201).json({
		status: "success",
		data: { program },
	});
});

// Jour 100 : l'ajout de produit au programme par le client est supprimé.
// Le service reste en place pour les anciens programmes composés par le client
// (lecture seule), mais plus aucune route ne peut écrire de ligne.
exports.addLine = catchAsync(async () => {
	throw new AppError("validation.supply_program_line_add_disabled", 410);
});

exports.getProgram = catchAsync(async (req, res) => {
	const detail = await programService.getProgram({
		accountId: accountOf(req),
		programId: req.params.id,
		now: new Date(),
	});
	res.status(200).json({
		status: "success",
		data: detail,
	});
});

exports.setStatus = catchAsync(async (req, res) => {
	const program = await programService.setProgramStatus({
		accountId: accountOf(req),
		programId: req.params.id,
		status: req.body?.status,
	});
	res.status(200).json({
		status: "success",
		data: { program },
	});
});

exports.updateOccurrence = catchAsync(async (req, res) => {
	const result = await programService.updateOccurrence({
		accountId: accountOf(req),
		programId: req.params.id,
		occurrenceId: req.params.occurrenceId,
		lines: req.body?.lines || [],
		now: new Date(),
	});
	res.status(200).json({
		status: "success",
		data: { modifiedCount: result.modifiedCount },
	});
});

exports.skipOccurrence = catchAsync(async (req, res) => {
	const result = await programService.skipOccurrence({
		accountId: accountOf(req),
		programId: req.params.id,
		occurrenceId: req.params.occurrenceId,
		now: new Date(),
	});
	res.status(200).json({
		status: "success",
		data: { modifiedCount: result.modifiedCount },
	});
});

exports.getHistory = catchAsync(async (req, res) => {
	const history = await programService.getHistory({
		accountId: accountOf(req),
		programId: req.params.id,
		now: new Date(),
	});
	res.status(200).json({
		status: "success",
		results: history.length,
		data: { history },
	});
});
