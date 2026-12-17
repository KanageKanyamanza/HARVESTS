/**
 * Jours 95-96 — écrans « Mon programme » : création, ajustement et historique.
 *
 * Aucune connexion Mongo (.env = production) : helpers purs, documents en
 * mémoire et jest.spyOn sur les méthodes de modèles / services.
 */
const mongoose = require("mongoose");

const {
	estimateDeliveryTotal,
	nextDeliveryDate,
	modificationState,
	programSummary,
} = require("../utils/supplyProgramView");
const SupplyProgram = require("../models/SupplyProgram");
const SupplyProgramLine = require("../models/SupplyProgramLine");
const DeliveryOccurrence = require("../models/DeliveryOccurrence");
const {
	createProgram,
	listPrograms,
	getProgram,
	setProgramStatus,
	updateOccurrence,
	skipOccurrence,
	getHistory,
} = require("../services/supply/programService");
const fr = require("../locales/fr.json");
const en = require("../locales/en.json");

const oid = () => new mongoose.Types.ObjectId();
const at = (value) => new Date(value);

const lineFixture = (extra = {}) => ({
	product: oid(),
	quantity: 2,
	unit: "kg",
	referencePrice: 1500,
	...extra,
});

const payloadFixture = (extra = {}) => ({
	name: "Cuisine du jour",
	rhythm: "weekly",
	deliveryDays: ["monday", "thursday"],
	deliveryWindow: { start: "05:00", end: "08:00" },
	deliveryAddress: { street: "Rue 10", city: "Thiès", region: "Thiès" },
	lines: [lineFixture()],
	...extra,
});

const modelsFor = ({ programs = [], lines = [], occurrences = [], created, inserted, updated } = {}) => ({
	// Audit 10/12 : les produits des lignes sont relus côté serveur (en vente,
	// prix et unité du produit). Par défaut chaque produit demandé existe.
	Product: {
		find: jest.fn().mockImplementation(async (filter) =>
			(filter?._id?.$in || []).map((id) => ({
				_id: id,
				price: 1500,
				saleUnit: "kg",
				minimumOrderQuantity: 0,
			}))
		),
	},
	SupplyProgram: {
		find: jest.fn().mockResolvedValue(programs),
		findOne: jest.fn().mockResolvedValue(programs[0] || null),
		findOneAndUpdate: jest.fn().mockResolvedValue(programs[0] || null),
		create: jest.fn().mockImplementation(async (data) => created || { _id: oid(), ...data }),
	},
	SupplyProgramLine: {
		find: jest.fn().mockResolvedValue(lines),
		insertMany: jest.fn().mockImplementation(async (docs) => inserted || docs),
	},
	DeliveryOccurrence: {
		find: jest.fn().mockResolvedValue(occurrences),
		findOne: jest.fn().mockResolvedValue(occurrences[0] || null),
		updateOne: jest.fn().mockResolvedValue(updated || { modifiedCount: 1 }),
	},
});

describe("Jours 95-96 — A. helpers de présentation", () => {
	test("A1 prix indicatif = somme quantité × prix, arrondi au FCFA", () => {
		expect(estimateDeliveryTotal([
			{ quantity: 2, referencePrice: 1500 },
			{ quantity: 1.5, referencePrice: 1000.4 },
		])).toBe(4501);
		expect(estimateDeliveryTotal([])).toBe(0);
		expect(estimateDeliveryTotal([{ quantity: NaN, referencePrice: 100 }])).toBe(0);
		expect(estimateDeliveryTotal([{ quantity: -1, referencePrice: 100 }])).toBe(0);
	});

	test("A2 prochaine date : premier scheduled/frozen d'aujourd'hui, hors livraisons passées", () => {
		const now = at("2026-12-10T09:00:00Z");
		const occurrences = [
			{ date: at("2026-12-12T00:00:00Z"), status: "scheduled" },
			{ date: at("2026-12-11T00:00:00Z"), status: "skipped" },
			{ date: at("2026-12-13T00:00:00Z"), status: "frozen" },
		];
		expect(nextDeliveryDate(occurrences, now).toISOString()).toBe("2026-12-12T00:00:00.000Z");
		expect(nextDeliveryDate([{ date: at("2026-12-09T00:00:00Z"), status: "scheduled" }], now)).toBeNull();
		expect(nextDeliveryDate([], now)).toBeNull();
	});

	test("A3 modification autorisée avant le cut-off, bloquée après", () => {
		const date = at("2026-12-11T00:00:00Z");
		expect(modificationState({ date, status: "scheduled", frozenAt: null }, at("2026-12-10T16:00:00Z")))
			.toMatchObject({ allowed: true });
		expect(modificationState({ date, status: "scheduled", frozenAt: null }, at("2026-12-10T18:05:00Z")))
			.toMatchObject({ allowed: false, reason: "cutoff" });
		expect(modificationState({ date, status: "frozen", frozenAt: at("2026-12-10T18:00:00Z") }, at("2026-12-10T16:00:00Z")))
			.toMatchObject({ allowed: false, reason: "frozen" });
		expect(modificationState({ date, status: "skipped", frozenAt: null }, at("2026-12-10T16:00:00Z")))
			.toMatchObject({ allowed: false, reason: "closed" });
	});

	test("A4 résumé : prix, prochaine date, statut et nombre de lignes", () => {
		const summary = programSummary(
			{ _id: oid(), name: "Cuisine", rhythm: "weekly", status: "active" },
			[lineFixture(), lineFixture({ quantity: 1, referencePrice: 500 })],
			[{ date: at("2026-12-11T00:00:00Z"), status: "scheduled" }],
			at("2026-12-10T09:00:00Z")
		);
		expect(summary).toMatchObject({ name: "Cuisine", status: "active", lineCount: 2, indicativeTotal: 3500 });
		expect(summary.nextDate.toISOString()).toBe("2026-12-11T00:00:00.000Z");
	});
});

describe("Jours 95-96 — B. service de programme", () => {
	const now = at("2026-12-10T09:00:00Z");
	const accountId = oid();

	test("B1 création : programme + lignes + occurrences, résumé renvoyé", async () => {
		const models = modelsFor();
		const generated = { attempted: 1, inserted: 1, skipped: 0 };
		const generate = jest.fn().mockResolvedValue(generated);
		const result = await createProgram({
			accountId,
			payload: payloadFixture(),
			now,
			models,
			generate,
		});
		expect(models.SupplyProgram.create).toHaveBeenCalledTimes(1);
		expect(models.SupplyProgramLine.insertMany).toHaveBeenCalledTimes(1);
		expect(generate).toHaveBeenCalledWith(expect.objectContaining({ now, models }));
		expect(result).toMatchObject({
			status: "active",
			lineCount: 1,
			indicativeTotal: 3000,
			generated: 1,
		});
		const created = models.SupplyProgram.create.mock.calls[0][0];
		expect(String(created.account)).toBe(String(accountId));
	});

	test("B1 bis lignes invalides : aucun programme créé", async () => {
		const models = modelsFor();
		const generate = jest.fn();
		let error;
		try {
			await createProgram({
				accountId,
				payload: payloadFixture({ lines: [lineFixture({ quantity: 0 })] }),
				now,
				models,
				generate,
			});
		} catch (caught) {
			error = caught;
		}
		expect(error).toBeDefined();
		expect(error.statusCode).toBe(400);
		expect(models.SupplyProgram.create).not.toHaveBeenCalled();
		expect(generate).not.toHaveBeenCalled();
	});

	test("B2 liste : seuls les programmes du compte, avec résumé", async () => {
		const mine = { _id: oid(), account: accountId, name: "Mien", rhythm: "daily", status: "active" };
		const models = modelsFor({
			programs: [mine],
			lines: [{ program: mine._id, ...lineFixture() }],
			occurrences: [{ program: mine._id, date: at("2026-12-11T00:00:00Z"), status: "scheduled" }],
		});
		const result = await listPrograms({ accountId, now, models });
		expect(models.SupplyProgram.find).toHaveBeenCalledWith({ account: accountId });
		expect(result).toHaveLength(1);
		expect(result[0]).toMatchObject({ name: "Mien", indicativeTotal: 3000 });
	});

	test("B3 détail : 404 si le programme est hors du compte", async () => {
		const models = modelsFor({ programs: [] });
		let error;
		try {
			await getProgram({ accountId, programId: oid(), now, models });
		} catch (caught) {
			error = caught;
		}
		expect(error.statusCode).toBe(404);
		expect(error.message).toBe("validation.supply_program_not_found");
	});

	test("B3 bis détail : lignes et occurrences à venir renvoyées", async () => {
		const program = { _id: oid(), account: accountId, name: "Mien", rhythm: "weekly", status: "active" };
		const models = modelsFor({
			programs: [program],
			lines: [{ program: program._id, ...lineFixture() }],
			occurrences: [{ program: program._id, date: at("2026-12-11T00:00:00Z"), status: "scheduled" }],
		});
		const result = await getProgram({ accountId, programId: program._id, now, models });
		expect(models.DeliveryOccurrence.find).toHaveBeenCalledWith({
			program: program._id,
			date: { $gte: at("2026-12-10T00:00:00Z") },
		});
		expect(result.lines).toHaveLength(1);
		expect(result.upcoming).toHaveLength(1);
	});

	test("B4 pause : statut invalide refusé, hors périmètre 404", async () => {
		let error;
		try {
			await setProgramStatus({ accountId, programId: oid(), status: "inconnu", models: modelsFor() });
		} catch (caught) {
			error = caught;
		}
		expect(error.statusCode).toBe(400);

		const models = modelsFor({ programs: [] });
		let notFound;
		try {
			await setProgramStatus({ accountId, programId: oid(), status: "paused", models });
		} catch (caught) {
			notFound = caught;
		}
		expect(notFound.statusCode).toBe(404);
		expect(models.SupplyProgram.findOneAndUpdate).toHaveBeenCalledWith(
			// 17/12 : un programme annulé (désabonnement) n'est jamais réactivé.
			{ _id: expect.any(mongoose.Types.ObjectId), account: accountId, status: { $ne: "cancelled" } },
			{ $set: { status: "paused" } },
			{ new: true }
		);
	});

	test("B5 ajustement : quantités écrites sur l'occurrence avant le cut-off", async () => {
		const program = { _id: oid(), account: accountId, status: "active" };
		const occurrence = {
			_id: oid(),
			program: program._id,
			date: at("2026-12-11T00:00:00Z"),
			status: "scheduled",
			frozenAt: null,
			lines: [lineFixture({ quantity: 2 }), lineFixture({ quantity: 1 })],
		};
		const models = modelsFor({ programs: [program], occurrences: [occurrence] });
		const target = occurrence.lines[0].product;
		const result = await updateOccurrence({
			accountId,
			programId: program._id,
			occurrenceId: occurrence._id,
			lines: [{ product: target, quantity: 4 }],
			now: at("2026-12-10T16:00:00Z"),
			models,
		});
		const update = models.DeliveryOccurrence.updateOne.mock.calls[0];
		expect(update[0]).toMatchObject({ _id: occurrence._id, status: "scheduled" });
		expect(update[1].$set.lines[0].quantity).toBe(4);
		expect(update[1].$set.lines[1].quantity).toBe(1);
		expect(update[1].$set.lines[0].product).toEqual(target);
		expect(result.modifiedCount).toBe(1);
	});

	test("B5 bis après cut-off : 400 avec clé explicite, aucune écriture", async () => {
		const program = { _id: oid(), account: accountId, status: "active" };
		const occurrence = {
			_id: oid(), program: program._id, date: at("2026-12-11T00:00:00Z"),
			status: "scheduled", frozenAt: null, lines: [lineFixture()],
		};
		const models = modelsFor({ programs: [program], occurrences: [occurrence] });
		let error;
		try {
			await updateOccurrence({
				accountId, programId: program._id, occurrenceId: occurrence._id,
				lines: [{ product: occurrence.lines[0].product, quantity: 9 }],
				now: at("2026-12-10T18:05:00Z"), models,
			});
		} catch (caught) {
			error = caught;
		}
		expect(error.statusCode).toBe(400);
		expect(error.message).toBe("validation.supply_occurrence_cutoff_passed");
		expect(models.DeliveryOccurrence.updateOne).not.toHaveBeenCalled();
	});

	test("B6 saut : occurrence passée en skipped, idem après cut-off refusé", async () => {
		const program = { _id: oid(), account: accountId, status: "active" };
		const occurrence = {
			_id: oid(), program: program._id, date: at("2026-12-11T00:00:00Z"),
			status: "scheduled", frozenAt: null, lines: [lineFixture()],
		};
		const models = modelsFor({ programs: [program], occurrences: [occurrence] });
		await skipOccurrence({
			accountId, programId: program._id, occurrenceId: occurrence._id,
			now: at("2026-12-10T16:00:00Z"), models,
		});
		expect(models.DeliveryOccurrence.updateOne).toHaveBeenCalledWith(
			// Audit 10/12 : même garde que l'ajustement contre un gel concurrent.
			{ _id: occurrence._id, status: "scheduled", frozenAt: null },
			{ $set: { status: "skipped" } }
		);

		const models2 = modelsFor({ programs: [program], occurrences: [occurrence] });
		let error;
		try {
			await skipOccurrence({
				accountId, programId: program._id, occurrenceId: occurrence._id,
				now: at("2026-12-10T18:05:00Z"), models: models2,
			});
		} catch (caught) {
			error = caught;
		}
		expect(error.statusCode).toBe(400);
		expect(models2.DeliveryOccurrence.updateOne).not.toHaveBeenCalled();
	});

	test("B7 historique : occurrences passées du seul programme, du plus récent au plus ancien", async () => {
		const program = { _id: oid(), account: accountId, status: "active" };
		const occurrences = [
			{ program: program._id, date: at("2026-12-08T00:00:00Z"), status: "delivered" },
			{ program: program._id, date: at("2026-12-09T00:00:00Z"), status: "skipped" },
		];
		const models = modelsFor({ programs: [program], occurrences });
		const result = await getHistory({ accountId, programId: program._id, now, models });
		expect(models.DeliveryOccurrence.find).toHaveBeenCalledWith({
			program: program._id,
			date: { $lt: at("2026-12-10T00:00:00Z") },
			status: { $in: ["delivered", "skipped", "frozen"] },
		});
		expect(result.map((entry) => entry.status)).toEqual(["skipped", "delivered"]);
	});

	test("B8 gel : les ajustements déjà écrits survivent au cut-off", () => {
		const product = oid();
		const occurrence = new DeliveryOccurrence({
			program: oid(),
			date: at("2026-12-11T00:00:00Z"),
			lines: [{ product, quantity: 4, unit: "kg", referencePrice: 1500 }],
		});
		occurrence.freeze(
			[{ product, quantity: 2, unit: "kg", referencePrice: 1500 }],
			at("2026-12-10T18:00:00Z")
		);
		expect(occurrence.status).toBe("frozen");
		expect(occurrence.lines[0].quantity).toBe(4);
	});
});

// Le routeur est testé avec la chaîne Express réelle, mais sans base : les
// deux gardes passent et le service est simulé.
jest.mock("../controllers/auth/authMiddleware", () => ({
	protect: function protect(req, res, next) {
		next();
	},
	requireB2bAccess: function requireB2bAccess(req, res, next) {
		next();
	},
	// 10/12 : garde-fou propre aux programmes (tous acheteurs sauf producteur).
	requireSupplyProgramAccess: function requireSupplyProgramAccess(req, res, next) {
		next();
	},
}));

describe("Jours 95-96 — C0. routes et garde-fou", () => {
	const express = require("express");
	const request = require("supertest");
	const AppError = require("../utils/appError");
	const router = require("../routes/supplyProgramRoutes");
	const programService = require("../services/supply/programService");
	const accountId = oid();

	const makeApp = () => {
		const app = express();
		app.use(express.json());
		app.use((req, res, next) => {
			req.user = { _id: accountId };
			next();
		});
		app.use("/api/v1/supply-programs", router);
		app.use((err, req, res, next) =>
			res.status(err.statusCode || 500).json({ status: "error", message: err.message })
		);
		return app;
	};

	test("C0-1 toutes les routes passent par protect + requireSupplyProgramAccess", () => {
		const guards = router.stack.filter((layer) => !layer.route).map((layer) => layer.name);
		// 10/12 : garde-fou propre aux programmes (tous acheteurs sauf producteur).
		expect(guards).toEqual(["protect", "requireSupplyProgramAccess"]);
		expect(router.stack.filter((layer) => layer.route)).toHaveLength(8);
	});

	test("C0-2 liste : réponse 200 et compte du propriétaire transmis", async () => {
		const list = jest.spyOn(programService, "listPrograms").mockResolvedValue([]);
		const response = await request(makeApp()).get("/api/v1/supply-programs");
		expect(response.status).toBe(200);
		expect(response.body.data.programs).toEqual([]);
		expect(list.mock.calls[0][0].accountId).toEqual(accountId);
		list.mockRestore();
	});

	test("C0-3 erreur métier 404 traduite par la clé du service", async () => {
		const detail = jest
			.spyOn(programService, "getProgram")
			.mockRejectedValue(new AppError("validation.supply_program_not_found", 404));
		const response = await request(makeApp()).get(`/api/v1/supply-programs/${oid()}`);
		expect(response.status).toBe(404);
		expect(response.body.message).toBe("validation.supply_program_not_found");
		detail.mockRestore();
	});
});

describe("Jours 95-96 — C. i18n", () => {
	test("C1 clés d'erreur présentes en fr et en", () => {
		for (const key of [
			"supply_program_not_found",
			"supply_occurrence_not_found",
			"supply_occurrence_cutoff_passed",
			"supply_occurrence_not_modifiable",
		]) {
			expect(fr.validation[key]).toBeDefined();
			expect(en.validation[key]).toBeDefined();
		}
	});
});
