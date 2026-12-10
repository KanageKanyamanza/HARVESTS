/**
 * Audit du 10/12/2026 — correctifs des Jours 92 à 96.
 *
 * Aucune connexion Mongo : modèles simulés ou `jest.spyOn` (.env = production).
 */
const mongoose = require("mongoose");
const Product = require("../models/Product");
const Seasonality = require("../models/Seasonality");
const DeliveryOccurrence = require("../models/DeliveryOccurrence");
const programService = require("../services/supply/programService");
const occurrenceService = require("../services/supply/occurrenceService");
const seasonalityService = require("../services/product/seasonalityService");
const fr = require("../locales/fr.json");
const en = require("../locales/en.json");

const oid = () => new mongoose.Types.ObjectId();
const at = (value) => new Date(value);
const NOW = at("2026-12-10T09:00:00Z");
const accountId = oid();

const product = (extra = {}) => ({
	_id: oid(),
	price: 1200,
	saleUnit: "kg",
	minimumOrderQuantity: 0,
	name: "Tomate",
	...extra,
});

const payload = (lines) => ({
	name: "Cuisine",
	rhythm: "weekly",
	deliveryDays: ["monday"],
	deliveryWindow: { start: "05:00", end: "08:00" },
	deliveryAddress: { street: "Rue 1", city: "Dakar", region: "Dakar" },
	lines,
});

const modelsWith = ({ products = [], programs = [], lines = [], occurrences = [], updateResult } = {}) => ({
	Product: {
		find: jest.fn().mockImplementation(async (filter) => {
			const wanted = (filter?._id?.$in || []).map(String);
			return products.filter((entry) => wanted.includes(String(entry._id)));
		}),
	},
	SupplyProgram: {
		find: jest.fn().mockResolvedValue(programs),
		findOne: jest.fn().mockResolvedValue(programs[0] || null),
		create: jest.fn().mockImplementation(async (data) => ({ _id: oid(), ...data })),
	},
	SupplyProgramLine: {
		find: jest.fn().mockResolvedValue(lines),
		insertMany: jest.fn().mockImplementation(async (docs) => docs),
	},
	DeliveryOccurrence: {
		find: jest.fn().mockResolvedValue(occurrences),
		findOne: jest.fn().mockResolvedValue(occurrences[0] || null),
		updateOne: jest.fn().mockResolvedValue(updateResult || { matchedCount: 1, modifiedCount: 1 }),
	},
});

const reject = async (promise) => {
	try {
		await promise;
	} catch (error) {
		return error;
	}
	throw new Error("aucune erreur levée");
};

describe("Audit — création de programme : produits vérifiés côté serveur", () => {
	test("le prix et l'unité viennent du produit, pas du client", async () => {
		const tomate = product({ price: 1200, saleUnit: "cagette" });
		const models = modelsWith({ products: [tomate] });
		await programService.createProgram({
			accountId,
			payload: payload([{ product: tomate._id, quantity: 3, unit: "kg", referencePrice: 1 }]),
			now: NOW,
			models,
			generate: jest.fn().mockResolvedValue({ inserted: 0 }),
		});
		const [line] = models.SupplyProgramLine.insertMany.mock.calls[0][0];
		expect(line).toMatchObject({ quantity: 3, unit: "cagette", referencePrice: 1200 });
	});

	test("un produit absent du marché est refusé sans rien écrire", async () => {
		const models = modelsWith({ products: [] });
		const error = await reject(
			programService.createProgram({
				accountId,
				payload: payload([{ product: oid(), quantity: 1 }]),
				now: NOW,
				models,
				generate: jest.fn(),
			})
		);
		expect(error).toMatchObject({ statusCode: 400, message: "validation.supply_program_line_product_unavailable" });
		expect(models.SupplyProgram.create).not.toHaveBeenCalled();
		const filter = models.Product.find.mock.calls[0][0];
		expect(filter).toMatchObject({ status: "approved", isActive: true });
	});

	test("le minimum de commande du produit s'applique", async () => {
		const riz = product({ minimumOrderQuantity: 5 });
		const models = modelsWith({ products: [riz] });
		const error = await reject(
			programService.createProgram({
				accountId,
				payload: payload([{ product: riz._id, quantity: 2 }]),
				now: NOW,
				models,
				generate: jest.fn(),
			})
		);
		expect(error).toMatchObject({ statusCode: 400, message: "validation.supply_program_line_below_minimum" });
	});

	test("doublon de produit, identifiant invalide et programme sans ligne refusés", async () => {
		const tomate = product();
		const models = modelsWith({ products: [tomate] });
		const run = (lines) =>
			reject(programService.createProgram({ accountId, payload: payload(lines), now: NOW, models, generate: jest.fn() }));
		expect(await run([{ product: tomate._id, quantity: 1 }, { product: tomate._id, quantity: 2 }]))
			.toMatchObject({ message: "validation.supply_program_line_duplicate" });
		expect(await run([{ product: { $ne: null }, quantity: 1 }]))
			.toMatchObject({ message: "validation.supply_program_line_product_required" });
		expect(await run([])).toMatchObject({ message: "validation.supply_program_line_product_required" });
		expect(models.SupplyProgram.create).not.toHaveBeenCalled();
	});

	test("seuls les champs autorisés sont enregistrés ; la génération vise ce programme", async () => {
		const tomate = product();
		const models = modelsWith({ products: [tomate] });
		const generate = jest.fn().mockResolvedValue({ inserted: 2 });
		const forcedId = oid();
		await programService.createProgram({
			accountId,
			payload: { ...payload([{ product: tomate._id, quantity: 1 }]), _id: forcedId, status: "cancelled", account: oid() },
			now: NOW,
			models,
			generate,
		});
		const created = models.SupplyProgram.create.mock.calls[0][0];
		expect(created._id).toBeUndefined();
		expect(created.status).toBeUndefined();
		expect(String(created.account)).toBe(String(accountId));
		expect(generate.mock.calls[0][0].programIds).toHaveLength(1);
	});
});

describe("Audit — ajustement d'une livraison (Jour 96)", () => {
	const tomate = product();
	const programId = oid();
	const program = { _id: programId, account: accountId, status: "active" };
	const programLine = { program: programId, product: tomate._id, quantity: 2, unit: "kg", referencePrice: 1200 };

	test("une livraison générée (sans lignes) s'ajuste à partir des lignes du programme", async () => {
		const occurrence = { _id: oid(), program: programId, date: at("2026-12-12T00:00:00Z"), status: "scheduled", frozenAt: null, lines: [] };
		const models = modelsWith({ products: [tomate], programs: [program], lines: [programLine], occurrences: [occurrence] });
		await programService.updateOccurrence({
			accountId, programId, occurrenceId: occurrence._id,
			lines: [{ product: String(tomate._id), quantity: 7 }],
			now: NOW, models,
		});
		const [filter, update] = models.DeliveryOccurrence.updateOne.mock.calls[0];
		expect(filter).toMatchObject({ status: "scheduled", frozenAt: null });
		expect(update.$set.lines).toEqual([
			{ product: tomate._id, quantity: 7, unit: "kg", referencePrice: 1200 },
		]);
	});

	test("une livraison déjà ajustée (sous-documents Mongoose) écrit bien la nouvelle quantité", async () => {
		const document = new DeliveryOccurrence({
			program: programId,
			date: "2026-12-12",
			lines: [{ product: tomate._id, quantity: 4, unit: "kg", referencePrice: 1200 }],
		});
		const models = modelsWith({ products: [tomate], programs: [program], lines: [programLine], occurrences: [document] });
		await programService.updateOccurrence({
			accountId, programId, occurrenceId: document._id,
			lines: [{ product: String(tomate._id), quantity: 9 }],
			now: NOW, models,
		});
		const [, update] = models.DeliveryOccurrence.updateOne.mock.calls[0];
		// Le cast Mongoose réel ne doit pas revenir à l'ancienne quantité.
		const cast = DeliveryOccurrence.updateOne({ _id: document._id }, update);
		expect(cast._castUpdate(cast._update).$set.lines[0].quantity).toBe(9);
	});

	test("enregistrer sans changement n'est pas une erreur", async () => {
		const occurrence = { _id: oid(), program: programId, date: at("2026-12-12T00:00:00Z"), status: "scheduled", frozenAt: null, lines: [] };
		const models = modelsWith({
			products: [tomate], programs: [program], lines: [programLine], occurrences: [occurrence],
			updateResult: { matchedCount: 1, modifiedCount: 0 },
		});
		await expect(programService.updateOccurrence({
			accountId, programId, occurrenceId: occurrence._id,
			lines: [{ product: String(tomate._id), quantity: 2 }],
			now: NOW, models,
		})).resolves.toBeDefined();
	});

	test("le minimum de commande s'applique à l'ajustement", async () => {
		const riz = product({ minimumOrderQuantity: 5 });
		const line = { ...programLine, product: riz._id, quantity: 5 };
		const occurrence = { _id: oid(), program: programId, date: at("2026-12-12T00:00:00Z"), status: "scheduled", frozenAt: null, lines: [] };
		const models = modelsWith({ products: [riz], programs: [program], lines: [line], occurrences: [occurrence] });
		const error = await reject(programService.updateOccurrence({
			accountId, programId, occurrenceId: occurrence._id,
			lines: [{ product: String(riz._id), quantity: 1 }],
			now: NOW, models,
		}));
		expect(error).toMatchObject({ message: "validation.supply_program_line_below_minimum" });
		expect(models.DeliveryOccurrence.updateOne).not.toHaveBeenCalled();
	});

	test("programme en pause : ajustement refusé", async () => {
		const occurrence = { _id: oid(), program: programId, date: at("2026-12-12T00:00:00Z"), status: "scheduled", frozenAt: null, lines: [] };
		const models = modelsWith({ products: [tomate], programs: [{ ...program, status: "paused" }], lines: [programLine], occurrences: [occurrence] });
		const error = await reject(programService.updateOccurrence({
			accountId, programId, occurrenceId: occurrence._id,
			lines: [{ product: String(tomate._id), quantity: 3 }],
			now: NOW, models,
		}));
		expect(error).toMatchObject({ statusCode: 400, message: "validation.supply_occurrence_not_modifiable" });
	});
});

describe("Audit — fiche programme", () => {
	const tomate = product({ name: "Tomate" });
	const programId = oid();
	const programLine = { program: programId, product: tomate._id, quantity: 2, unit: "kg", referencePrice: 1200 };
	const later = { _id: oid(), program: programId, date: at("2026-12-17T00:00:00Z"), status: "scheduled", frozenAt: null, lines: [] };
	const sooner = { _id: oid(), program: programId, date: at("2026-12-14T00:00:00Z"), status: "scheduled", frozenAt: null, lines: [] };

	test("livraisons triées par date, contenu et nom du produit affichés avant le gel", async () => {
		const models = modelsWith({
			products: [tomate],
			programs: [{ _id: programId, account: accountId, status: "active" }],
			lines: [programLine],
			occurrences: [later, sooner],
		});
		const detail = await programService.getProgram({ accountId, programId, now: NOW, models });
		expect(detail.upcoming.map((entry) => entry._id)).toEqual([sooner._id, later._id]);
		expect(detail.upcoming[0].lines).toEqual([
			expect.objectContaining({ quantity: 2, unit: "kg", referencePrice: 1200, name: "Tomate" }),
		]);
		expect(detail.nextDate.toISOString()).toBe("2026-12-14T00:00:00.000Z");
	});

	test("programme en pause : aucune livraison à venir", async () => {
		const models = modelsWith({
			products: [tomate],
			programs: [{ _id: programId, account: accountId, status: "paused" }],
			lines: [programLine],
			occurrences: [sooner],
		});
		const detail = await programService.getProgram({ accountId, programId, now: NOW, models });
		expect(detail.upcoming).toEqual([]);
		expect(detail.nextDate).toBeNull();
		const list = await programService.listPrograms({ accountId, now: NOW, models });
		expect(list[0].nextDate).toBeNull();
	});
});

describe("Audit — worker : la pause arrête les livraisons déjà générées", () => {
	const cutoffPassed = at("2026-12-13T18:30:00Z");
	const occurrenceFor = (programId) => {
		const occurrence = {
			_id: oid(),
			program: programId,
			date: at("2026-12-14T00:00:00Z"),
			status: "scheduled",
			frozenAt: null,
			reminderSentAt: null,
			freeze: jest.fn(),
			save: jest.fn().mockResolvedValue(undefined),
		};
		return occurrence;
	};

	test("gel : occurrence d'un programme en pause sautée, d'un programme annulé annulée", async () => {
		const paused = { _id: oid(), status: "paused" };
		const cancelled = { _id: oid(), status: "cancelled" };
		const active = { _id: oid(), status: "active" };
		const [a, b, c] = [occurrenceFor(paused._id), occurrenceFor(cancelled._id), occurrenceFor(active._id)];
		const models = {
			SupplyProgram: { find: jest.fn().mockResolvedValue([paused, cancelled, active]) },
			SupplyProgramLine: { find: jest.fn().mockResolvedValue([]) },
			DeliveryOccurrence: { find: jest.fn().mockResolvedValue([a, b, c]) },
		};
		const summary = await occurrenceService.freezeDueOccurrences({ now: cutoffPassed, models });
		expect(a.status).toBe("skipped");
		expect(b.status).toBe("cancelled");
		expect(a.freeze).not.toHaveBeenCalled();
		expect(c.freeze).toHaveBeenCalled();
		expect(summary).toMatchObject({ frozen: 1, closed: 2 });
	});

	test("rappel : aucun rappel pour un programme en pause", async () => {
		const paused = { _id: oid(), status: "paused", account: oid() };
		const occurrence = occurrenceFor(paused._id);
		const notify = jest.fn();
		const models = {
			SupplyProgram: { find: jest.fn().mockResolvedValue([paused]) },
			DeliveryOccurrence: {
				find: jest.fn().mockResolvedValue([occurrence]),
				updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
			},
		};
		const summary = await occurrenceService.sendDueReminders({ now: at("2026-12-13T16:05:00Z"), models, notify });
		expect(notify).not.toHaveBeenCalled();
		expect(summary.skipped).toBe(1);
	});

	test("génération ciblée : filtre sur les programmes demandés", async () => {
		const find = jest.fn().mockResolvedValue([]);
		const id = oid();
		await occurrenceService.generateOccurrences({ now: NOW, models: { SupplyProgram: { find } }, programIds: [id] });
		expect(find).toHaveBeenCalledWith({ status: "active", _id: { $in: [id] } });
	});
});

describe("Audit — saisonnalité (Jour 92)", () => {
	const ownerId = oid();
	const owned = () =>
		jest.spyOn(Product, "findById").mockReturnValue({
			select: async () => ({ _id: oid(), producer: ownerId }),
		});
	const user = { id: String(ownerId), userType: "producer" };

	afterEach(() => jest.restoreAllMocks());

	test("un substitut privé, refusé ou inexistant est refusé", async () => {
		owned();
		jest.spyOn(Product, "countDocuments").mockResolvedValue(0);
		const upsert = jest.spyOn(Seasonality, "findOneAndUpdate");
		const error = await reject(
			seasonalityService.upsertSeasonality(oid(), { status: "peak", availabilityMonths: [1], substitutions: [{ product: oid() }] }, user)
		);
		expect(error).toMatchObject({ statusCode: 400, message: "validation.substitution_product_unavailable" });
		expect(Product.countDocuments.mock.calls[0][0]).toMatchObject({ status: "approved", isActive: true });
		expect(upsert).not.toHaveBeenCalled();
	});

	test("auto-substitution refusée même avec un identifiant en majuscules", async () => {
		owned();
		const productId = oid();
		const error = await reject(
			seasonalityService.upsertSeasonality(
				String(productId).toUpperCase(),
				{ status: "peak", availabilityMonths: [1], substitutions: [{ product: String(productId) }] },
				user
			)
		);
		expect(error).toMatchObject({ statusCode: 400, message: "validation.substitution_self_invalid" });
	});

	test("substitutions qui ne sont pas un tableau : 400 propre", async () => {
		owned();
		const error = await reject(
			seasonalityService.upsertSeasonality(oid(), { status: "peak", substitutions: "abc" }, user)
		);
		expect(error).toMatchObject({ statusCode: 400, message: "validation.substitution_product_required" });
	});

	test("la fiche publique écarte un substitut masqué et filtre le populate", async () => {
		let populateArg;
		jest.spyOn(Seasonality, "findOne").mockReturnValue({
			select: () => ({
				populate: (arg) => {
					populateArg = arg;
					return {
						lean: async () => ({
							status: "out_of_season",
							availabilityMonths: [],
							substitutions: [{ product: null, priceDifference: 10 }],
						}),
					};
				},
			}),
		});
		const summary = await seasonalityService.getSeasonalityForProduct(oid());
		expect(populateArg).toMatchObject({ match: { status: "approved", isActive: true } });
		expect(summary.substitutions).toEqual([]);
		expect(summary.proposeSubstitution).toBe(false);
	});
});

describe("Audit — messages d'erreur bilingues", () => {
	test.each([
		"supply_program_line_duplicate",
		"supply_program_line_product_unavailable",
		"supply_program_line_below_minimum",
		"substitution_product_unavailable",
	])("%s existe en fr et en", (key) => {
		expect(fr.validation[key]).toEqual(expect.any(String));
		expect(en.validation[key]).toEqual(expect.any(String));
	});

	test("aucune connexion Mongo ouverte", () => {
		expect(mongoose.connection.readyState).toBe(0);
	});
});
