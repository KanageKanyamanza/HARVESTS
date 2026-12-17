/**
 * Jour 100 — abonnement à un panier, catalogue acheteur et gel du contenu.
 *
 * Aucune connexion Mongo : les modèles sont simulés et injectés (le .env local
 * pointe sur la base de production). Les gardes Express sont simulés pour
 * monter les routeurs, comme aux Jours 97 et 98.
 */
jest.mock("../controllers/auth/authMiddleware", () => ({
	protect: (req, res, next) => next(),
	requireB2bAccess: (req, res, next) => next(),
	requireVerification: (req, res, next) => next(),
	restrictTo: () => (req, res, next) => next(),
	requireSupplyProgramAccess: (req, res, next) => next(),
}));

const mongoose = require("mongoose");
const express = require("express");
const request = require("supertest");

const basketService = require("../services/supply/basketService");
const programService = require("../services/supply/programService");
const occurrenceService = require("../services/supply/occurrenceService");
const { programSummary } = require("../utils/supplyProgramView");
const { subscriptionLines } = require("../utils/basket");

const oid = () => new mongoose.Types.ObjectId();
const at = (value) => new Date(value);
const accountId = oid();

const valueAt = (doc, path) =>
	String(path)
		.split(".")
		.reduce((value, key) => (value == null ? undefined : value[key]), doc);

const matches = (doc, filter = {}) =>
	Object.entries(filter || {}).every(([path, expected]) => {
		const actual = valueAt(doc, path);
		const stringify = (value) => String(value?._id || value);
		if (expected && typeof expected === "object" && !(expected instanceof Date)) {
			if (Array.isArray(expected.$in)) {
				return expected.$in.some((item) => stringify(item) === stringify(actual));
			}
			if ("$ne" in expected) return stringify(actual) !== stringify(expected.$ne);
			if ("$gte" in expected && actual != null && actual >= expected.$gte) return true;
			if ("$lte" in expected && actual != null && actual <= expected.$lte) return true;
			if ("$gt" in expected && actual != null && actual > expected.$gt) return true;
			if ("$lt" in expected && actual != null && actual < expected.$lt) return true;
		}
		return stringify(actual) === stringify(expected);
	});

const productFixture = (extra = {}) => ({
	_id: oid(),
	name: "Tomates",
	price: 1500,
	unit: "kg",
	saleUnit: "kg",
	conversionFactor: 1,
	minimumOrderQuantity: 2,
	status: "approved",
	isActive: true,
	isPublic: true,
	category: "vegetables",
	...extra,
});

const basketFixture = (extra = {}) => ({
	_id: oid(),
	name: "Panier légumes",
	description: "Légumes de saison",
	photo: "/images/panier.jpg",
	creator: { kind: "producer", producer: oid() },
	lines: [{ product: oid(), quantity: 2, unit: "kg", referencePrice: 1500 }],
	price: 5000,
	rhythms: ["weekly", "daily"],
	status: "published",
	version: 3,
	...extra,
});

const programFixture = (extra = {}) => ({
	_id: oid(),
	account: accountId,
	name: "Panier légumes",
	rhythm: "weekly",
	deliveryDays: ["monday"],
	deliveryWindow: { start: "05:00", end: "08:00" },
	deliveryAddress: { street: "Rue 10", city: "Thiès", region: "Thiès" },
	status: "active",
	...extra,
});

const subscriptionPayload = (extra = {}) => ({
	rhythm: "weekly",
	deliveryDays: ["monday"],
	deliveryWindow: { start: "05:00", end: "08:00" },
	deliveryAddress: { street: "Rue 10", city: "Thiès", region: "Thiès" },
	...extra,
});

const modelsFor = ({
	baskets = [],
	products = [],
	programs = [],
	lines = [],
	occurrences = [],
	created,
	inserted,
} = {}) => ({
	Basket: {
		find: jest.fn(async (filter) => baskets.filter((basket) => matches(basket, filter))),
		findOne: jest.fn(async (filter) => baskets.find((basket) => matches(basket, filter)) || null),
		countDocuments: jest.fn(async () => 0),
	},
	Product: {
		find: jest.fn(async (filter) => products.filter((product) => matches(product, filter))),
	},
	SupplyProgram: {
		find: jest.fn(async (filter) => programs.filter((program) => matches(program, filter))),
		findOne: jest.fn(async (filter) => programs.find((program) => matches(program, filter)) || null),
		findOneAndUpdate: jest.fn(async (filter, update) => {
			const index = programs.findIndex((program) => matches(program, filter));
			if (index === -1) return null;
			programs[index] = { ...programs[index], ...(update.$set || {}) };
			return programs[index];
		}),
		create: jest.fn(async (data) => created || { _id: oid(), ...data }),
	},
	SupplyProgramLine: {
		find: jest.fn(async (filter) => lines.filter((line) => matches(line, filter))),
		findOne: jest.fn(async (filter) => lines.find((line) => matches(line, filter)) || null),
		create: jest.fn(async (data) => ({ _id: oid(), ...data })),
		insertMany: jest.fn(async (docs) => inserted || docs),
	},
	DeliveryOccurrence: {
		find: jest.fn(async (filter) => occurrences.filter((item) => matches(item, filter))),
		findOne: jest.fn(async (filter) => occurrences.find((item) => matches(item, filter)) || null),
		updateOne: jest.fn(async () => ({ matchedCount: 1, modifiedCount: 1 })),
	},
});

const errorFrom = async (run) => {
	try {
		await run();
		return null;
	} catch (error) {
		return error;
	}
};

describe("Jour 100 — A. catalogue acheteur", () => {
	test("A1 filtre catégorie : seuls les paniers contenant un produit de la catégorie", async () => {
		const vegetables = productFixture({ category: "vegetables" });
		const fruits = productFixture({ category: "fruits" });
		const baskets = [
			basketFixture({
				name: "Légumes",
				lines: [{ product: vegetables._id, quantity: 2, unit: "kg", referencePrice: 1500 }],
			}),
			basketFixture({
				name: "Fruits",
				lines: [{ product: fruits._id, quantity: 2, unit: "kg", referencePrice: 2000 }],
			}),
		];
		const models = modelsFor({ baskets, products: [vegetables, fruits] });
		const result = await basketService.listPublishedBaskets({
			filters: { category: "vegetables" },
			models,
		});
		expect(result.map((basket) => basket.name)).toEqual(["Légumes"]);
	});

	test("A2 filtres de prix min/max et alias, bornes incluses", async () => {
		const baskets = [
			basketFixture({ name: "Petit", price: 3000 }),
			basketFixture({ name: "Moyen", price: 5000 }),
			basketFixture({ name: "Grand", price: 9000 }),
		];
		const models = modelsFor({ baskets, products: [] });
		const priced = await basketService.listPublishedBaskets({
			filters: { priceMin: 3000, priceMax: 5000 },
			models,
		});
		expect(priced.map((basket) => basket.name)).toEqual(["Petit", "Moyen"]);
		const aliased = await basketService.listPublishedBaskets({
			filters: { minPrice: 5000, maxPrice: 9000 },
			models,
		});
		expect(aliased.map((basket) => basket.name)).toEqual(["Moyen", "Grand"]);
	});

	test("A3 prix invalide refusé ; non publiés invisibles ; producteur conservé ; vue porte _id", async () => {
		const producer = oid();
		const product = productFixture();
		const baskets = [
			basketFixture({ price: 5000, creator: { kind: "producer", producer } }),
			basketFixture({ status: "hidden" }),
			basketFixture({ status: "draft" }),
		];
		const models = modelsFor({ baskets, products: [product] });
		const invalid = await errorFrom(() =>
			basketService.listPublishedBaskets({ filters: { priceMin: "abc" }, models })
		);
		expect(invalid).toMatchObject({
			statusCode: 400,
			message: "validation.basket_price_filter_invalid",
		});
		const all = await basketService.listPublishedBaskets({ models });
		expect(all).toHaveLength(1);
		// Le contrat de la vue catalogue repose sur `_id` (le frontend lit `_id`).
		expect(all[0]._id).toBeDefined();
		expect(String(all[0]._id)).toBe(String(baskets[0]._id));
		const filtered = await basketService.listPublishedBaskets({
			filters: { producer: String(producer) },
			models,
		});
		expect(filtered).toHaveLength(1);
	});
});

describe("Jour 100 — B. abonnement à un panier", () => {
	const now = at("2026-12-17T09:00:00Z");

	test("B1 création : lignes du panier × nombre de paniers, version mémorisée", async () => {
		const product = productFixture();
		const basket = basketFixture({
			lines: [{ product: product._id, quantity: 2, unit: "kg", referencePrice: 1500 }],
		});
		const models = modelsFor({
			baskets: [basket],
			products: [product],
		});
		const generate = jest.fn().mockResolvedValue({ inserted: 1 });
		const result = await programService.createProgram({
			accountId,
			payload: subscriptionPayload({ basket: String(basket._id), basketQuantity: 2 }),
			now,
			models,
			generate,
		});
		const created = models.SupplyProgram.create.mock.calls[0][0];
		expect(String(created.basket)).toBe(String(basket._id));
		expect(created.basketVersion).toBe(3);
		expect(created.basketQuantity).toBe(2);
		expect(created.name).toBe("Panier légumes");
		expect(models.SupplyProgramLine.insertMany.mock.calls[0][0]).toEqual([
			expect.objectContaining({ product: product._id, quantity: 4, unit: "kg", referencePrice: 1500 }),
		]);
		expect(generate).toHaveBeenCalledWith(
			expect.objectContaining({ programIds: [expect.anything()] })
		);
		// Le prix du panier est fixé par son créateur, pas la somme des lignes.
		expect(result).toMatchObject({ lineCount: 1, indicativeTotal: 10000 });
	});

	test("B2 panier inconnu ou non publié : rien n'est créé", async () => {
		const hidden = basketFixture({ status: "hidden" });
		for (const basketId of [oid(), hidden._id]) {
			const models = modelsFor({ baskets: [hidden] });
			const generate = jest.fn();
			const error = await errorFrom(() =>
				programService.createProgram({
					accountId,
					payload: subscriptionPayload({ basket: String(basketId) }),
					now,
					models,
					generate,
				})
			);
			expect(error).toMatchObject({ statusCode: 404, message: "validation.basket_not_found" });
			expect(models.SupplyProgram.create).not.toHaveBeenCalled();
			expect(generate).not.toHaveBeenCalled();
		}
	});

	test("B3 sans panier, la route refuse la création", async () => {
		const spy = jest.spyOn(programService, "createProgram");
		const router = require("../routes/supplyProgramRoutes");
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
		const response = await request(app)
			.post("/api/v1/supply-programs")
			.send(subscriptionPayload());
		expect(response.status).toBe(400);
		expect(response.body.message).toBe("validation.supply_program_basket_required");
		expect(spy).not.toHaveBeenCalled();
		spy.mockRestore();
	});

	test("B4 détail et liste : vue du panier abonné et prix par livraison", async () => {
		const basket = basketFixture({ price: 5000 });
		const program = programFixture({
			basket: basket._id,
			basketVersion: basket.version,
			basketQuantity: 2,
		});
		const line = { program: program._id, product: oid(), quantity: 4, unit: "kg", referencePrice: 1500 };
		const models = modelsFor({
			baskets: [basket],
			programs: [program],
			lines: [line],
			products: [productFixture({ _id: line.product })],
		});
		const detail = await programService.getProgram({
			accountId,
			programId: program._id,
			now,
			models,
		});
		expect(detail.basket).toMatchObject({
			id: basket._id,
			name: "Panier légumes",
			price: 5000,
			version: 3,
			quantity: 2,
		});
		expect(detail.indicativeTotal).toBe(10000);
		const listed = await programService.listPrograms({ accountId, now, models });
		expect(listed[0]).toMatchObject({
			basket: basket._id,
			basketQuantity: 2,
			indicativeTotal: 10000,
		});
	});

	test("B5 programSummary pure : prix du panier × quantité", () => {
		const basket = basketFixture({ price: 3750 });
		const summary = programSummary(
			programFixture({ basket: basket._id, basketQuantity: 3 }),
			[],
			[],
			now,
			{ basket, basketQuantity: 3 }
		);
		expect(summary.indicativeTotal).toBe(11250);
		expect(summary.basketName).toBe("Panier légumes");
		expect(programSummary(programFixture(), [], [], now).indicativeTotal).toBe(0);
	});

	test("B6 helper pur : lignes de panier mises à l'échelle", () => {
		const product = oid();
		const basket = {
			lines: [{ product, quantity: 1.5, unit: "kg", referencePrice: 1200 }],
			toObject: () => ({
				lines: [{ product, quantity: 1.5, unit: "kg", referencePrice: 1200 }],
			}),
		};
		expect(subscriptionLines(basket, 2)).toEqual([
			{ product, quantity: 3, unit: "kg", referencePrice: 1200 },
		]);
	});
});

describe("Jour 100 — C. lecture seule de l'abonnement", () => {
	const now = at("2026-12-17T09:00:00Z");

	test("C1 POST /lines refusé côté serveur sans appel au service", async () => {
		const spy = jest.spyOn(programService, "addLine");
		const router = require("../routes/supplyProgramRoutes");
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
		const response = await request(app)
			.post(`/api/v1/supply-programs/${oid()}/lines`)
			.send({ product: String(oid()), quantity: 3 });
		expect(response.status).toBe(410);
		expect(response.body.message).toBe("validation.supply_program_line_add_disabled");
		expect(spy).not.toHaveBeenCalled();
		spy.mockRestore();
	});

	test("C2 réglage des lignes refusé sur un abonnement, mais saut autorisé", async () => {
		const program = programFixture({ basket: oid(), basketQuantity: 1 });
		const occurrence = { _id: oid(), program: program._id, date: at("2026-12-18T00:00:00Z"), status: "scheduled", frozenAt: null };
		const models = modelsFor({ programs: [program], occurrences: [occurrence] });
		const error = await errorFrom(() =>
			programService.updateOccurrence({
				accountId,
				programId: program._id,
				occurrenceId: occurrence._id,
				lines: [{ product: oid(), quantity: 3 }],
				now,
				models,
			})
		);
		expect(error).toMatchObject({
			statusCode: 400,
			message: "validation.supply_program_lines_readonly",
		});
		expect(models.DeliveryOccurrence.updateOne).not.toHaveBeenCalled();
		await expect(
			programService.skipOccurrence({
				accountId,
				programId: program._id,
				occurrenceId: occurrence._id,
				now,
				models,
			})
		).resolves.toMatchObject({ modifiedCount: 1 });
	});
});

describe("Jour 100 — D. gel du contenu du panier", () => {
	const now = at("2026-12-16T19:00:00Z");
	const delivery = at("2026-12-17T00:00:00Z");
	const DeliveryOccurrence = require("../models/DeliveryOccurrence");

	const scheduled = (extra = {}) => {
		const occurrence = new DeliveryOccurrence({
			program: oid(),
			date: delivery,
			status: "scheduled",
		});
		occurrence.save = jest.fn(async () => occurrence);
		return Object.assign(occurrence, extra);
	};

	test("D1 le gel relit le panier courant, pas les lignes de la souscription", async () => {
		const oldProduct = oid();
		const newProduct = oid();
		const basket = basketFixture({
			version: 4,
			lines: [{ product: newProduct, quantity: 3, unit: "kg", referencePrice: 900 }],
		});
		const program = programFixture({ basket: basket._id, basketQuantity: 2 });
		const occurrence = scheduled();
		occurrence.program = program._id;
		const models = modelsFor({
			baskets: [basket],
			programs: [program],
			occurrences: [occurrence],
			lines: [{ program: program._id, product: oldProduct, quantity: 1, unit: "kg", referencePrice: 1000 }],
		});
		const result = await occurrenceService.freezeDueOccurrences({ now, models });
		expect(result.frozen).toBe(1);
		expect(occurrence.status).toBe("frozen");
		expect(occurrence.lines.map((line) => String(line.product))).toEqual([String(newProduct)]);
		expect(occurrence.lines[0].quantity).toBe(6);
		expect(occurrence.save).toHaveBeenCalledTimes(1);
	});

	test("D2 une occurrence déjà figée n'est pas réécrite", async () => {
		const program = programFixture({ basket: oid(), basketQuantity: 1 });
		const occurrence = scheduled();
		occurrence.program = program._id;
		occurrence.freeze(
			[{ product: oid(), quantity: 2, unit: "kg", referencePrice: 1500 }],
			at("2026-12-16T18:00:00Z")
		);
		occurrence.save = jest.fn(async () => occurrence);
		const before = occurrence.lines.map((line) => line.quantity);
		const basket = basketFixture({
			lines: [{ product: oid(), quantity: 9, unit: "kg", referencePrice: 900 }],
		});
		const models = modelsFor({ baskets: [basket], programs: [program], occurrences: [occurrence] });
		const result = await occurrenceService.freezeDueOccurrences({ now, models });
		expect(result.due).toBe(0);
		expect(occurrence.lines.map((line) => line.quantity)).toEqual(before);
		expect(occurrence.save).not.toHaveBeenCalled();
	});

	test("D3 sans modèle Basket, repli sur les lignes du programme", async () => {
		const product = oid();
		const program = programFixture();
		const occurrence = scheduled();
		occurrence.program = program._id;
		const models = modelsFor({
			programs: [program],
			occurrences: [occurrence],
			lines: [{ program: program._id, product, quantity: 2, unit: "kg", referencePrice: 1500 }],
		});
		delete models.Basket;
		const result = await occurrenceService.freezeDueOccurrences({ now, models });
		expect(result.frozen).toBe(1);
		expect(occurrence.lines.map((line) => String(line.product))).toEqual([String(product)]);
	});
});
