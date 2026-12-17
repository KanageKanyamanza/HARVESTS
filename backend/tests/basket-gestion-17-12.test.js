/**
 * Filtre producteur du catalogue de paniers (17/12/2026) : la liste des
 * producteurs vient des paniers publiés (et non de l'annuaire /suppliers,
 * réservé aux restaurateurs payants), et chaque panier acheteur indique son
 * vendeur. Modèles simulés : aucune connexion Mongo.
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

const oid = () => new mongoose.Types.ObjectId();
const producerA = oid();
const producerB = oid();
const producerHidden = oid();
const admin = oid();

const basket = (extra = {}) => ({
	_id: oid(),
	name: "Panier",
	price: 5000,
	status: "published",
	rhythms: ["weekly"],
	version: 1,
	lines: [],
	creator: { kind: "producer", producer: producerA },
	...extra,
});

const BASKETS = [
	basket({ name: "A1" }),
	basket({ name: "A2" }),
	basket({ name: "B1", creator: { kind: "producer", producer: producerB } }),
	basket({ name: "Brouillon", status: "draft", creator: { kind: "producer", producer: producerHidden } }),
	basket({ name: "Archivé", status: "archived", creator: { kind: "producer", producer: producerHidden } }),
	basket({ name: "Mix", creator: { kind: "admin", admin } }),
];

const USERS = [
	{ _id: producerA, farmName: "Ferme des Niayes", firstName: "Awa", lastName: "Diop", shopInfo: { shopName: "" } },
	{ _id: producerB, farmName: "", firstName: "Moussa", lastName: "Ba", shopInfo: { shopName: "Boutique Ba" } },
	{ _id: producerHidden, farmName: "Ferme cachée" },
];

const matches = (doc, filter = {}) =>
	Object.entries(filter).every(([path, expected]) => {
		const actual = path.split(".").reduce((v, k) => (v == null ? undefined : v[k]), doc);
		if (expected && typeof expected === "object" && Array.isArray(expected.$in)) {
			return expected.$in.some((item) => String(item) === String(actual));
		}
		if (expected && typeof expected === "object" && "$ne" in expected) {
			return String(actual) !== String(expected.$ne);
		}
		return String(actual) === String(expected);
	});

const modelsFor = () => ({
	Basket: {
		find: jest.fn(async (filter) => BASKETS.filter((b) => matches(b, filter))),
		findOne: jest.fn(async (filter) => BASKETS.find((b) => matches(b, filter)) || null),
	},
	Product: { find: jest.fn(async () => []) },
	SupplyProgram: { countDocuments: jest.fn(async () => 0) },
	Seasonality: { find: jest.fn(async () => []) },
	User: {
		find: jest.fn(async (filter) => USERS.filter((u) => matches(u, filter))),
	},
});

describe("Catalogue de paniers — producteurs", () => {
	test("P1 producteurs = créateurs des paniers publiés, avec nom affichable et nombre de paniers", async () => {
		const result = await basketService.listPublishedProducers({ models: modelsFor() });
		expect(result).toEqual([
			{ _id: String(producerB), name: "Boutique Ba", basketCount: 1 },
			{ _id: String(producerA), name: "Ferme des Niayes", basketCount: 2 },
		]);
	});

	test("P2 un panier brouillon / archivé ou composé par un admin n'ajoute aucun producteur", async () => {
		const result = await basketService.listPublishedProducers({ models: modelsFor() });
		const ids = result.map((p) => p._id);
		expect(ids).not.toContain(String(producerHidden));
		expect(ids).not.toContain(String(admin));
	});

	test("P3 sans modèle User (ou producteur introuvable) : repli sur un nom générique, jamais de plantage", async () => {
		const models = modelsFor();
		delete models.User;
		const result = await basketService.listPublishedProducers({ models });
		expect(result).toHaveLength(2);
		result.forEach((p) => expect(typeof p.name).toBe("string"));
	});

	test("P4 chaque panier du catalogue indique son vendeur (producteur nommé ou Harvests)", async () => {
		const views = await basketService.listPublishedBaskets({ models: modelsFor() });
		const byName = Object.fromEntries(views.map((v) => [v.name, v.seller]));
		expect(byName.A1).toEqual({ kind: "producer", _id: String(producerA), name: "Ferme des Niayes" });
		expect(byName.B1).toEqual({ kind: "producer", _id: String(producerB), name: "Boutique Ba" });
		expect(byName.Mix).toEqual({ kind: "admin" });
		// pas de fuite de l'identifiant admin
		expect(JSON.stringify(byName.Mix)).not.toContain(String(admin));
	});

	test("P5 la fiche acheteur d'un panier indique aussi son vendeur", async () => {
		const target = BASKETS[2];
		const view = await basketService.getPublishedBasket({ basketId: String(target._id), models: modelsFor() });
		expect(view.seller).toEqual({ kind: "producer", _id: String(producerB), name: "Boutique Ba" });
	});

	test("P6 GET /baskets/producers est routé avant /:basketId", async () => {
		const spy = jest
			.spyOn(basketService, "listPublishedProducers")
			.mockResolvedValue([{ _id: String(producerA), name: "Ferme des Niayes", basketCount: 2 }]);
		const app = express();
		app.use("/api/v1/baskets", require("../routes/basketRoutes"));
		app.use((err, req, res, next) => res.status(err.statusCode || 500).json({ message: err.message }));
		const res = await request(app).get("/api/v1/baskets/producers");
		expect(res.status).toBe(200);
		expect(res.body.data.producers).toEqual([{ _id: String(producerA), name: "Ferme des Niayes", basketCount: 2 }]);
		spy.mockRestore();
	});
});

// ---------------------------------------------------------------------------
// Gestion producteur : restaurer un panier archivé, supprimer un panier.
// ---------------------------------------------------------------------------
const producerActor = { kind: "producer", id: producerA };
const adminActor = { kind: "admin", id: admin };

const storeFor = ({ baskets = [], programs = [] } = {}) => {
	const store = baskets.map((b) => ({ ...b }));
	return {
		store,
		Basket: {
			find: jest.fn(async (filter) => store.filter((b) => matches(b, filter))),
			findOne: jest.fn(async (filter) => store.find((b) => matches(b, filter)) || null),
			findOneAndUpdate: jest.fn(async (filter, update) => {
				const found = store.find((b) => matches(b, filter));
				if (!found) return null;
				Object.assign(found, update.$set || {});
				return found;
			}),
			findOneAndDelete: jest.fn(async (filter) => {
				const index = store.findIndex((b) => matches(b, filter));
				if (index < 0) return null;
				return store.splice(index, 1)[0];
			}),
		},
		Product: { find: jest.fn(async () => []) },
		Seasonality: { find: jest.fn(async () => []) },
		SupplyProgram: {
			countDocuments: jest.fn(async (filter) => programs.filter((p) => matches(p, filter)).length),
			exists: jest.fn(async (filter) => (programs.some((p) => matches(p, filter)) ? { _id: oid() } : null)),
		},
	};
};

const errorOf = async (promise) => {
	try {
		await promise;
	} catch (error) {
		return error;
	}
	throw new Error("aucune erreur levée");
};

describe("Panier archivé : restauration", () => {
	test("R1 archivé → masqué : le panier redevient modifiable, sans être republié", async () => {
		const b = basket({ status: "archived" });
		const models = storeFor({ baskets: [b] });
		await basketService.setBasketStatus({ actor: producerActor, basketId: String(b._id), status: "hidden", models });
		expect(models.store[0].status).toBe("hidden");
	});

	test("R2 archivé → publié ou brouillon reste refusé (409 basket_archived)", async () => {
		for (const status of ["published", "draft"]) {
			const b = basket({ status: "archived" });
			const models = storeFor({ baskets: [b] });
			const error = await errorOf(
				basketService.setBasketStatus({ actor: producerActor, basketId: String(b._id), status, models })
			);
			expect(error).toMatchObject({ statusCode: 409, message: "validation.basket_archived" });
		}
	});

	test("R3 un producteur ne restaure pas le panier d'un autre (404)", async () => {
		const b = basket({ status: "archived", creator: { kind: "producer", producer: producerB } });
		const models = storeFor({ baskets: [b] });
		const error = await errorOf(
			basketService.setBasketStatus({ actor: producerActor, basketId: String(b._id), status: "hidden", models })
		);
		expect(error).toMatchObject({ statusCode: 404 });
		expect(models.store[0].status).toBe("archived");
	});
});

describe("Panier : suppression", () => {
	test("D1 un panier sans aucun abonnement (actif ou passé) est supprimé", async () => {
		const b = basket({ status: "draft" });
		const models = storeFor({ baskets: [b] });
		await basketService.deleteBasket({ actor: producerActor, basketId: String(b._id), models });
		expect(models.store).toHaveLength(0);
	});

	test("D2 un panier déjà souscrit (même abonnement annulé) est refusé : 409, à archiver", async () => {
		const b = basket({ status: "archived" });
		const models = storeFor({ baskets: [b], programs: [{ _id: oid(), basket: b._id, status: "cancelled" }] });
		const error = await errorOf(basketService.deleteBasket({ actor: producerActor, basketId: String(b._id), models }));
		expect(error).toMatchObject({ statusCode: 409, message: "validation.basket_has_subscriptions" });
		expect(models.store).toHaveLength(1);
	});

	test("D3 un producteur ne supprime pas le panier d'un autre (404) ; l'admin peut supprimer un panier admin", async () => {
		const other = basket({ creator: { kind: "producer", producer: producerB } });
		const mine = basket({ status: "hidden", creator: { kind: "admin", admin } });
		const models = storeFor({ baskets: [other, mine] });
		const error = await errorOf(basketService.deleteBasket({ actor: producerActor, basketId: String(other._id), models }));
		expect(error).toMatchObject({ statusCode: 404 });
		await basketService.deleteBasket({ actor: adminActor, basketId: String(mine._id), models });
		expect(models.store.map((x) => x.name)).toEqual([other.name]);
	});

	test("D5 un panier publié n'est pas supprimable (409) : il faut d'abord le masquer", async () => {
		const b = basket({ status: "published" });
		const models = storeFor({ baskets: [b] });
		const error = await errorOf(basketService.deleteBasket({ actor: producerActor, basketId: String(b._id), models }));
		expect(error).toMatchObject({ statusCode: 409, message: "validation.basket_delete_published" });
		expect(models.store).toHaveLength(1);
	});

	test("D4 routes DELETE producteur et admin montées", () => {
		const fs = require("fs");
		const producerRoutes = fs.readFileSync(require.resolve("../routes/producerRoutes"), "utf8");
		const adminRoutes = fs.readFileSync(require.resolve("../routes/adminRoutes"), "utf8");
		expect(producerRoutes).toMatch(/router\.delete\(\s*['"]\/me\/baskets\/:basketId['"],\s*basketController\.deleteBasket/);
		expect(adminRoutes).toMatch(/router\.delete\(\s*['"]\/baskets\/:basketId['"],\s*basketController\.adminDeleteBasket/);
	});
});

// ---------------------------------------------------------------------------
// Client : se désabonner (programme annulé, définitif).
// ---------------------------------------------------------------------------
describe("Programme : désabonnement", () => {
	const programService = require("../services/supply/programService");
	const account = oid();
	const programModels = (program, occurrences = []) => ({
		occurrences,
		SupplyProgram: {
			findOne: jest.fn(async (filter) => (matches(program, filter) ? program : null)),
			findOneAndUpdate: jest.fn(async (filter, update) => {
				if (!matches(program, filter)) return null;
				Object.assign(program, update.$set || {});
				return program;
			}),
		},
		DeliveryOccurrence: {
			updateMany: jest.fn(async (filter, update) => {
				let modified = 0;
				for (const occ of occurrences) {
					const okDate = !filter.date?.$gt || occ.date > filter.date.$gt;
					if (String(occ.program) === String(filter.program) && occ.status === filter.status && okDate) {
						Object.assign(occ, update.$set || {});
						modified += 1;
					}
				}
				return { modifiedCount: modified };
			}),
		},
	});

	test("U1 annuler : programme cancelled + livraisons « prévues » à venir annulées, les gelées conservées", async () => {
		const program = { _id: oid(), account, status: "active" };
		const later = new Date(Date.now() + 5 * 86400000);
		const occurrences = [
			{ _id: oid(), program: program._id, status: "scheduled", date: later },
			{ _id: oid(), program: program._id, status: "frozen", date: new Date(Date.now() + 0.5 * 86400000) },
			{ _id: oid(), program: program._id, status: "delivered", date: new Date(Date.now() - 86400000) },
		];
		const models = programModels(program, occurrences);
		await programService.setProgramStatus({ accountId: account, programId: program._id, status: "cancelled", models });
		expect(program.status).toBe("cancelled");
		expect(occurrences.map((o) => o.status)).toEqual(["cancelled", "frozen", "delivered"]);
	});

	test("U2 un programme annulé ne peut plus être réactivé ni mis en pause (409)", async () => {
		for (const status of ["active", "paused"]) {
			const program = { _id: oid(), account, status: "cancelled" };
			const models = programModels(program);
			const error = await errorOf(
				programService.setProgramStatus({ accountId: account, programId: program._id, status, models })
			);
			expect(error).toMatchObject({ statusCode: 409, message: "validation.supply_program_cancelled" });
			expect(program.status).toBe("cancelled");
		}
	});

	test("U3 le programme d'un autre compte : 404, rien n'est annulé", async () => {
		const program = { _id: oid(), account: oid(), status: "active" };
		const occurrences = [{ _id: oid(), program: program._id, status: "scheduled", date: new Date(Date.now() + 5 * 86400000) }];
		const models = programModels(program, occurrences);
		const error = await errorOf(
			programService.setProgramStatus({ accountId: account, programId: program._id, status: "cancelled", models })
		);
		expect(error).toMatchObject({ statusCode: 404 });
		expect(occurrences[0].status).toBe("scheduled");
	});

	test("U4 nouvelles clés traduites fr/en", () => {
		const fr = require("../locales/fr.json");
		const en = require("../locales/en.json");
		for (const key of ["supply_program_cancelled", "basket_has_subscriptions", "basket_delete_published"]) {
			expect(fr.validation[key]).toEqual(expect.any(String));
			expect(en.validation[key]).toEqual(expect.any(String));
		}
	});
});
