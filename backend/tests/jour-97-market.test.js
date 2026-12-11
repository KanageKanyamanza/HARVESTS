/**
 * Jour 97 — marché professionnel (filtres, fiche produit, ajout au programme).
 *
 * Aucune connexion Mongo (.env = production) : modèles simulés, visibilité et
 * saisonnalité injectées. Le routeur est monté avec la vraie chaîne Express,
 * les gardes et les services étant simulés.
 */

// Gardes simulés pour pouvoir importer les routeurs sans authentification.
jest.mock("../controllers/auth/authMiddleware", () => ({
	isLoggedIn: function isLoggedIn(req, res, next) {
		next();
	},
	protect: function protect(req, res, next) {
		next();
	},
	requireB2bAccess: function requireB2bAccess(req, res, next) {
		next();
	},
	requireSupplyProgramAccess: function requireSupplyProgramAccess(req, res, next) {
		next();
	},
	requireVerification: function requireVerification(req, res, next) {
		next();
	},
	restrictTo: () => (req, res, next) => next(),
}));

const mongoose = require("mongoose");

const {
	listMarketProducts,
	getMarketProduct,
	marketProductView,
	availabilityIds,
} = require("../services/restaurateur/restaurateurMarketService");
const { addLine } = require("../services/supply/programService");
const fr = require("../locales/fr.json");
const en = require("../locales/en.json");

const oid = () => new mongoose.Types.ObjectId();
const NOW = new Date("2026-12-11T09:00:00Z");

/** Chaîne de requête Mongoose simulée : chaque méthode renvoie la chaîne. */
function chain(result) {
	const query = {};
	for (const method of ["populate", "select", "sort", "skip", "limit"]) {
		query[method] = jest.fn(() => query);
	}
	query.then = (resolve, reject) => Promise.resolve(result).then(resolve, reject);
	query.catch = (reject) => Promise.resolve(result).catch(reject);
	return query;
}

function seasonalityChain(docs) {
	const query = chain(docs);
	query.lean = jest.fn(() => Promise.resolve(docs));
	return query;
}

const identityVisibility = async (filter) => filter;

function modelsFor({
	products = [],
	total = products.length,
	detail = null,
	seasonalityDocs = [],
	categories = [],
	zones = [],
} = {}) {
	return {
		Product: {
			find: jest.fn(() => chain(products)),
			findOne: jest.fn(() => chain(detail)),
			countDocuments: jest.fn().mockResolvedValue(total),
			distinct: jest.fn(async (field) =>
				field === "category" ? categories : zones
			),
		},
		Seasonality: {
			find: jest.fn(() => seasonalityChain(seasonalityDocs)),
		},
	};
}

const productFixture = (extra = {}) => ({
	_id: oid(),
	name: { fr: "Tomates", en: "Tomatoes" },
	description: "Frais",
	category: "vegetables",
	price: 1500,
	currency: "XOF",
	saleUnit: "kg",
	conversionFactor: 1,
	minimumOrderQuantity: 2,
	provenance: { zone: "Niayes", locality: "Thiès", distanceKm: 70 },
	images: [],
	producer: {
		_id: oid(),
		farmName: "Ferme des Niayes",
		address: { region: "Thiès" },
	},
	seasonality: {
		status: "peak",
		availableNow: true,
		availabilityMonths: [11, 12],
		proposeSubstitution: false,
		substitutions: [],
	},
	...extra,
});

const clausesOf = (filter) => filter.$and || [];

describe("Jour 97 — A. filtres du marché", () => {
	test("A1 base : produits approuvés, actifs, publics, vendus par producteur/transformateur", async () => {
		const models = modelsFor();
		await listMarketProducts({
			query: {},
			now: NOW,
			models,
			visibility: identityVisibility,
			attachSeasonality: async (products) => products,
		});
		const filter = models.Product.find.mock.calls[0][0];
		expect(filter).toMatchObject({
			status: "approved",
			isActive: true,
			isPublic: { $ne: false },
			userType: { $in: ["producer", "transformer"] },
		});
		// L'unité de vente doit être utilisable par un programme (Jour 90).
		expect(clausesOf(filter)[0]).toEqual({
			$or: expect.arrayContaining([
				{ saleUnit: { $in: expect.arrayContaining(["kg", "botte", "cagette", "pièce"]) } },
				{ saleUnit: null, unit: expect.any(Object) },
			]),
		});
	});

	test("A2 catégorie, provenance, recherche et fournisseur combinés", async () => {
		const supplier = oid();
		const models = modelsFor();
		await listMarketProducts({
			query: {
				category: "fruits",
				provenance: "Niayes",
				search: "mangue",
				supplier: String(supplier),
			},
			now: NOW,
			models,
			visibility: identityVisibility,
			attachSeasonality: async (products) => products,
		});
		const clauses = clausesOf(models.Product.find.mock.calls[0][0]);
		expect(clauses).toEqual(
			expect.arrayContaining([
				{ category: "fruits" },
				expect.objectContaining({ $or: expect.any(Array) }),
			])
		);
		// Le fournisseur est accepté sous ses deux formes (producteur, transformateur).
		expect(clauses).toContainEqual({
			$or: [{ producer: String(supplier) }, { transformer: String(supplier) }],
		});
		const regexClause = clauses.find((clause) =>
			(clause.$or || []).some((entry) => entry["provenance.zone"])
		);
		expect(regexClause.$or[0]["provenance.zone"].test("Niayes")).toBe(true);
	});

	test("A2b provenance : correspondance exacte de la zone, sans casse", async () => {
		const models = modelsFor();
		await listMarketProducts({
			query: { provenance: "Nord" },
			now: NOW,
			models,
			visibility: identityVisibility,
			attachSeasonality: async (products) => products,
		});
		const clauses = clausesOf(models.Product.find.mock.calls[0][0]);
		const zone = clauses.find((clause) => (clause.$or || []).some((entry) => entry["provenance.zone"])).$or[0]["provenance.zone"];
		expect(zone.test("nord")).toBe(true);
		expect(zone.test("Extrême-Nord")).toBe(false);
		expect(zone.test("Nord-Ouest")).toBe(false);
	});

	test("A3 filtres invalides : catégorie, disponibilité et fournisseur refusés", async () => {
		const models = modelsFor();
		const call = (query) =>
			listMarketProducts({
				query,
				now: NOW,
				models,
				visibility: identityVisibility,
				attachSeasonality: async (products) => products,
			});
		await expect(call({ category: "inconnue" })).rejects.toMatchObject({
			statusCode: 400,
			message: "validation.market_category_invalid",
		});
		await expect(call({ availability: "parfois" })).rejects.toMatchObject({
			statusCode: 400,
			message: "validation.market_availability_invalid",
		});
		await expect(call({ supplier: "pas-un-identifiant" })).rejects.toMatchObject({
			statusCode: 400,
			message: "validation.market_supplier_invalid",
		});
	});

	test("A4 disponibilité : disponible maintenant, hors saison, fin de saison", () => {
		const docs = [
			{ product: "a", status: "year_round", availabilityMonths: [] },
			{ product: "b", status: "peak", availabilityMonths: [12] },
			{ product: "c", status: "peak", availabilityMonths: [1] },
			{ product: "d", status: "end_of_season", availabilityMonths: [1] },
		];
		expect(availabilityIds(docs, 12)).toEqual({
			available: ["a", "b"],
			out: ["c", "d"],
			ending: ["d"],
		});
	});

	test("A5 disponibilité : la clause exclut les produits hors saison", async () => {
		const docs = [
			{ product: "a", status: "year_round", availabilityMonths: [] },
			{ product: "b", status: "peak", availabilityMonths: [12] },
			{ product: "c", status: "peak", availabilityMonths: [1] },
			{ product: "d", status: "end_of_season", availabilityMonths: [1] },
		];
		const models = modelsFor({ seasonalityDocs: docs });
		const run = (availability) =>
			listMarketProducts({
				query: { availability },
				now: NOW,
				models,
				visibility: identityVisibility,
				attachSeasonality: async (products) => products,
			});

		await run("in_season");
		let clauses = clausesOf(models.Product.find.mock.calls[0][0]);
		expect(clauses).toContainEqual({
			$or: [{ _id: { $in: ["a", "b"] } }, { _id: { $nin: ["a", "b", "c", "d"] } }],
		});

		await run("out_of_season");
		clauses = clausesOf(models.Product.find.mock.calls[1][0]);
		expect(clauses).toContainEqual({ _id: { $in: ["c", "d"] } });

		await run("end_of_season");
		clauses = clausesOf(models.Product.find.mock.calls[2][0]);
		expect(clauses).toContainEqual({ _id: { $in: ["d"] } });
	});

	test("A6 pagination et facettes : la page est bornée, les facettes portent sur tout le périmètre", async () => {
		const models = modelsFor({
			total: 25,
			categories: ["fruits", "vegetables", "fruits"],
			zones: ["Thiès", "Niayes", "Thiès"],
		});
		const result = await listMarketProducts({
			query: { page: "2", limit: "10" },
			now: NOW,
			models,
			visibility: identityVisibility,
			attachSeasonality: async (products) => products,
		});
		expect(result).toMatchObject({ page: 2, limit: 10, total: 25, totalPages: 3 });
		const productQuery = models.Product.find.mock.calls[0][0];
		expect(productQuery).toBeDefined();
		const skip = models.Product.find.mock.results[0].value.skip;
		expect(skip).toHaveBeenCalledWith(10);
		expect(result.facets.categories).toEqual(["fruits", "vegetables"]);
		expect(result.facets.zones).toEqual(["Niayes", "Thiès"]);
	});
	test("A7 visibilité réelle appelée une fois avec le périmètre sandbox", async () => {
		const visibility = jest.fn(async (filter) => filter);
		await listMarketProducts({
			query: {},
			models: modelsFor(),
			visibility,
			attachSeasonality: async (products) => products,
			isTestView: true,
		});
		expect(visibility).toHaveBeenCalledTimes(1);
		expect(visibility).toHaveBeenCalledWith(
			expect.objectContaining({ status: "approved", isActive: true }),
			true
		);
	});
});

describe("Jour 97 — B. fiche produit", () => {
	const attach = async (products) => products;

	test("B1 vue : prix à l'unité, minimum, provenance et vendeur", () => {
		const product = productFixture();
		const view = marketProductView(product, 12);
		expect(view).toMatchObject({
			price: 1500,
			unit: "kg",
			minimumOrderQuantity: 2,
			eligible: true,
			availableNow: true,
			provenance: { zone: "Niayes", locality: "Thiès", distanceKm: 70 },
		});
		expect(view.supplier).toMatchObject({
			type: "producer",
			name: "Ferme des Niayes",
			region: "Thiès",
		});
		expect(view.seasonality.status).toBe("peak");
	});

	test("B2 unité historique : reconnue si elle se normalise vers une unité de vente", () => {
		expect(marketProductView(productFixture({ saleUnit: undefined, unit: "botte" })).eligible).toBe(
			true
		);
		expect(marketProductView(productFixture({ saleUnit: undefined, unit: "litre" })).eligible).toBe(
			false
		);
	});

	test("B3 détail : 404 si produit absent ou identifiant invalide", async () => {
		await expect(
			getMarketProduct({
				productId: "invalide",
				models: modelsFor(),
				visibility: identityVisibility,
				attachSeasonality: attach,
			})
		).rejects.toMatchObject({
			statusCode: 404,
			message: "validation.market_product_not_found",
		});

		await expect(
			getMarketProduct({
				productId: String(oid()),
				models: modelsFor({ detail: null }),
				visibility: identityVisibility,
				attachSeasonality: attach,
			})
		).rejects.toMatchObject({ statusCode: 404 });
	});

	test("B4 détail : le produit du périmètre est renvoyé avec sa saisonnalité", async () => {
		const product = productFixture();
		const models = modelsFor({ detail: product });
		const result = await getMarketProduct({
			productId: String(product._id),
			models,
			visibility: identityVisibility,
			attachSeasonality: async (products) => products,
		});
		expect(result.product.id).toBe(String(product._id));
		expect(result.product.supplier.name).toBe("Ferme des Niayes");
		const filter = models.Product.findOne.mock.calls[0][0];
		expect(filter).toMatchObject({
			status: "approved",
			isActive: true,
			userType: { $in: ["producer", "transformer"] },
		});
	});
});

describe("Jour 97 — C. ajout au programme en un geste", () => {
	const accountId = oid();
	const programId = oid();
	const productId = oid();

	const lineModels = ({
		program = { _id: programId, account: accountId, status: "active" },
		product = {
			_id: productId,
			price: 1500,
			saleUnit: "kg",
			unit: "kg",
			minimumOrderQuantity: 2,
		},
		existing = null,
		create = jest.fn(async (doc) => ({ _id: oid(), ...doc })),
	} = {}) => ({
		SupplyProgram: { findOne: jest.fn().mockResolvedValue(program) },
		Product: { find: jest.fn().mockResolvedValue(product ? [product] : []) },
		SupplyProgramLine: {
			findOne: jest.fn().mockResolvedValue(existing),
			create,
		},
	});

	// La visibilité réelle interroge la base : les cas unitaires la neutralisent.
	const runAdd = (args) => addLine({ visibility: identityVisibility, ...args });

	test("C1 sans quantité : le minimum du produit est appliqué, prix et unité viennent du serveur", async () => {
		const models = lineModels();
		const result = await runAdd({ accountId, programId, productId, models });
		expect(models.SupplyProgramLine.create).toHaveBeenCalledWith({
			program: programId,
			product: productId,
			quantity: 2,
			unit: "kg",
			referencePrice: 1500,
		});
		expect(result.line.quantity).toBe(2);
	});

	test("C2 quantité explicite supérieure au minimum conservée", async () => {
		const models = lineModels();
		await runAdd({ accountId, programId, productId, quantity: 4, models });
		expect(models.SupplyProgramLine.create.mock.calls[0][0].quantity).toBe(4);
	});

	test("C3 sous le minimum : 400 et aucune écriture", async () => {
		const models = lineModels();
		await expect(
			runAdd({ accountId, programId, productId, quantity: 1, models })
		).rejects.toMatchObject({
			statusCode: 400,
			message: "validation.supply_program_line_below_minimum",
		});
		expect(models.SupplyProgramLine.create).not.toHaveBeenCalled();
	});

	test("C4 produit déjà dans le programme : 409, pas de doublon", async () => {
		const models = lineModels({ existing: { _id: oid() } });
		await expect(
			runAdd({ accountId, programId, productId, quantity: 3, models })
		).rejects.toMatchObject({
			statusCode: 409,
			message: "validation.supply_program_line_duplicate",
		});
		expect(models.SupplyProgramLine.create).not.toHaveBeenCalled();
	});

	test("C5 index unique : une double demande concurrente renvoie aussi 409", async () => {
		const models = lineModels({
			create: jest.fn().mockRejectedValue({ code: 11000 }),
		});
		await expect(
			runAdd({ accountId, programId, productId, quantity: 3, models })
		).rejects.toMatchObject({ statusCode: 409 });
	});

	test("C6 produit indisponible ou non achetable : 400", async () => {
		await expect(
			runAdd({ accountId, programId, productId, models: lineModels({ product: null }) })
		).rejects.toMatchObject({
			statusCode: 400,
			message: "validation.supply_program_line_product_unavailable",
		});

		await expect(
			runAdd({
				accountId,
				programId,
				productId,
				models: lineModels({
					product: { _id: productId, price: 500, saleUnit: "L", minimumOrderQuantity: 0 },
				}),
			})
		).rejects.toMatchObject({
			statusCode: 400,
			message: "validation.supply_program_line_unit_invalid",
		});
	});

	test("C7 programme d'un autre compte : 404", async () => {
		const models = lineModels({ program: null });
		await expect(runAdd({ accountId, programId, productId, models })).rejects.toMatchObject({
			statusCode: 404,
			message: "validation.supply_program_not_found",
		});
		expect(models.Product.find).not.toHaveBeenCalled();
	});

	test("C8 programme en pause ou annulé : 409, aucune lecture produit", async () => {
		const models = lineModels({
			program: { _id: programId, account: accountId, status: "paused" },
		});
		await expect(runAdd({ accountId, programId, productId, models })).rejects.toMatchObject({
			statusCode: 409,
			message: "validation.supply_program_not_active",
		});
		expect(models.Product.find).not.toHaveBeenCalled();
	});

	test("C9 visibilité et périmètre sandbox appliqués au produit", async () => {
		const visibility = jest.fn(async (filter) => filter);
		const models = lineModels();
		await runAdd({
			accountId,
			programId,
			productId,
			isTestView: true,
			models,
			visibility,
		});
		expect(visibility).toHaveBeenCalledWith(expect.objectContaining({ _id: productId }), true);
	});
});

describe("Jour 97 — D. routes et i18n", () => {
	const express = require("express");
	const request = require("supertest");

	test("D1 POST /supply-programs/:id/lines ajoute une ligne au programme", async () => {
		const programService = require("../services/supply/programService");
		const router = require("../routes/supplyProgramRoutes");
		const spy = jest
			.spyOn(programService, "addLine")
			.mockResolvedValue({ line: { _id: oid(), quantity: 3 } });
		const app = express();
		app.use(express.json());
		app.use((req, res, next) => {
			req.user = { _id: accountIdOf() };
			next();
		});
		app.use("/api/v1/supply-programs", router);
		app.use((err, req, res, next) =>
			res.status(err.statusCode || 500).json({ status: "error", message: err.message })
		);
		const id = oid();
		const product = oid();
		const response = await request(app)
			.post(`/api/v1/supply-programs/${id}/lines`)
			.send({ product: String(product), quantity: 3 });
		expect(response.status).toBe(201);
		expect(response.body.data.line.quantity).toBe(3);
		expect(spy.mock.calls[0][0]).toMatchObject({
			programId: String(id),
			productId: String(product),
			quantity: 3,
		});
		spy.mockRestore();
	});

	test("D1bis /market porte protect + requireSupplyProgramAccess", () => {
		const router = require("../routes/restaurateurRoutes");
		const guards = router.stack
			.filter(
				(layer) =>
					!layer.route && layer.regexp && layer.name && layer.regexp.test("/market")
			)
			.map((layer) => layer.name);
		expect(guards).toEqual(
			expect.arrayContaining(["protect", "requireSupplyProgramAccess"])
		);
		const paths = router.stack
			.filter((layer) => layer.route && layer.route.path.startsWith("/market"))
			.map((layer) => layer.route.path);
		expect(paths).toEqual(["/market", "/market/:productId"]);
	});

	test("D2 contrôleur du marché : liste et détail", async () => {
		const controller = require("../controllers/restaurateur/restaurateurMarketController");
		const marketService = require("../services/restaurateur/restaurateurMarketService");
		const list = jest.spyOn(marketService, "listMarketProducts").mockResolvedValue({
			products: [{ id: "p1" }],
			total: 1,
			page: 1,
			limit: 12,
			totalPages: 1,
			facets: { categories: [], zones: [] },
		});
		const detail = jest
			.spyOn(marketService, "getMarketProduct")
			.mockResolvedValue({ product: { id: "p1" } });
		const app = express();
		app.get("/market", controller.listMarketProducts);
		app.get("/market/:productId", controller.getMarketProduct);
		app.use((err, req, res, next) =>
			res.status(err.statusCode || 500).json({ status: "error", message: err.message })
		);
		const listResponse = await request(app).get("/market?category=fruits");
		expect(listResponse.status).toBe(200);
		expect(listResponse.body.data.products).toHaveLength(1);
		expect(list.mock.calls[0][0].query.category).toBe("fruits");
		const detailResponse = await request(app).get("/market/p1");
		expect(detailResponse.status).toBe(200);
		expect(detailResponse.body.data.product.id).toBe("p1");
		list.mockRestore();
		detail.mockRestore();
	});

	test("D3 clés d'erreur présentes en fr et en", () => {
		for (const key of [
			"market_category_invalid",
			"market_availability_invalid",
			"market_supplier_invalid",
			"market_product_not_found",
			"supply_program_line_duplicate",
			"supply_program_line_below_minimum",
			"supply_program_line_unit_invalid",
			"supply_program_not_active",
		]) {
			expect(fr.validation[key]).toBeDefined();
			expect(en.validation[key]).toBeDefined();
		}
	});

	test("D4 libellés du marché présents et de même structure en fr et en", () => {
		const frMarket = require("../../frontend/src/locales/fr/supply-program.json").market;
		const enMarket = require("../../frontend/src/locales/en/supply-program.json").market;
		const flatten = (value, prefix = "", output = []) => {
			for (const [key, entry] of Object.entries(value || {})) {
				const path = prefix ? `${prefix}.${key}` : key;
				if (entry && typeof entry === "object") flatten(entry, path, output);
				else output.push(path);
			}
			return output.sort();
		};
		expect(frMarket).toBeDefined();
		expect(flatten(frMarket)).toEqual(flatten(enMarket));
	});
});

function accountIdOf() {
	return new mongoose.Types.ObjectId();
}
