/**
 * Jour 90 — Produit B2B : unité de vente normalisée, facteur de conversion,
 * minimum de commande réactivé et provenance structurée.
 *
 * Aucune connexion Mongo : validateSync(), objets en mémoire et service
 * `processOrderItems` avec `Product.findById` simulé (le .env local pointe
 * sur la base de production).
 */
const mongoose = require("mongoose");

// Les tests ne touchent jamais Mongo : neutraliser la limite d'abonnement.
jest.mock("../utils/subscriptionLimits", () => ({
	assertProductLimit: jest.fn().mockResolvedValue(),
	checkWeeklyOrderLimit: jest.fn().mockResolvedValue(),
}));

const Product = require("../models/Product");
const AppError = require("../utils/appError");
const {
	SALE_UNITS,
	getSaleUnitInfo,
	weightKgForQuantity,
	checkMinimumOrderQuantity,
} = require("../utils/productSaleUnit");
const { processOrderItems } = require("../services/orderService");
const fr = require("../locales/fr.json");
const en = require("../locales/en.json");

const oid = () => new mongoose.Types.ObjectId();

const validProduct = (extra = {}) =>
	new Product({
		name: { fr: "Tomates", en: "Tomatoes" },
		description: { fr: "Tomates fraîches", en: "Fresh tomatoes" },
		category: "vegetables",
		userType: "producer",
		producer: oid(),
		price: 500,
		inventory: { quantity: 20 },
		...extra,
	});

const plainProduct = (extra = {}) => ({
	_id: oid(),
	isActive: true,
	status: "approved",
	hasVariants: false,
	price: 500,
	inventory: { quantity: 100 },
	producer: { _id: oid(), city: "Dakar", region: "Dakar" },
	name: "Tomates",
	description: "Tomates fraîches",
	images: [],
	...extra,
});

// Query Mongoose simulée : `.populate()` chaînable, `await` résoluble.
const productQuery = (product) => {
	const query = {
		populate: jest.fn(() => query),
		then: (resolve, reject) => Promise.resolve(product).then(resolve, reject),
	};
	return query;
};

describe("Jour 90 — A. schéma Product", () => {
	test("A1 saleUnit : enum normalisé et facultatif", () => {
		expect(Product.schema.path("saleUnit").enumValues).toEqual(SALE_UNITS);
		expect(Product.schema.path("saleUnit").isRequired).toBeFalsy();
		expect(validProduct().validateSync()).toBeUndefined();
	});

	test("A2 conversionFactor : strictement positif et fini", () => {
		expect(validProduct({ saleUnit: "botte", conversionFactor: 0.5 }).validateSync()).toBeUndefined();
		const errors = validProduct({ conversionFactor: 0 }).validateSync().errors;
		expect(errors.conversionFactor.message).toBe("validation.conversion_factor_invalid");
		const infinite = validProduct({ conversionFactor: Infinity }).validateSync().errors;
		expect(infinite.conversionFactor.message).toBe("validation.conversion_factor_invalid");
	});

	test("A3 minimumOrderQuantity réactivé : ≥ 0, défaut 0", () => {
		expect(validProduct().minimumOrderQuantity).toBe(0);
		expect(validProduct({ minimumOrderQuantity: 12 }).validateSync()).toBeUndefined();
		const errors = validProduct({ minimumOrderQuantity: -1 }).validateSync().errors;
		expect(errors.minimumOrderQuantity.message).toBe("validation.min_order_quantity_negative");
	});

	test("A4 provenance structurée : zone/localité trimées, distance ≥ 0", () => {
		const product = validProduct({
			provenance: { zone: "  Thiès ", locality: "  Mbour ", distanceKm: 70 },
		});
		expect(product.validateSync()).toBeUndefined();
		expect(product.provenance.zone).toBe("Thiès");
		expect(product.provenance.locality).toBe("Mbour");
		expect(product.provenance.distanceKm).toBe(70);
	});

	test("A5 provenance : champs trop longs ou distance négative refusés", () => {
		const errors = validProduct({
			provenance: { zone: "z".repeat(121), locality: "l".repeat(121), distanceKm: -2 },
		}).validateSync().errors;
		expect(errors["provenance.zone"].message).toBe("validation.provenance_zone_invalid");
		expect(errors["provenance.locality"].message).toBe("validation.provenance_locality_invalid");
		expect(errors["provenance.distanceKm"].message).toBe("validation.provenance_distance_negative");
	});

	test("A7 minimum infini refusé (pas de désactivation silencieuse)", () => {
		const errors = validProduct({ minimumOrderQuantity: Infinity }).validateSync().errors;
		expect(errors.minimumOrderQuantity.message).toBe("validation.min_order_quantity_invalid");
	});

	test("A6 produits historiques (unit libre, pas de saleUnit) toujours valides", () => {
		expect(validProduct({ unit: "sac", minimumOrderQuantity: 0 }).validateSync()).toBeUndefined();
		expect(validProduct({ provenance: undefined }).validateSync()).toBeUndefined();
	});
});

describe("Jour 90 — B. utilitaire pur productSaleUnit", () => {
	test("B1 SALE_UNITS est la liste exacte et gelée", () => {
		expect(SALE_UNITS).toEqual(["kg", "botte", "cagette", "pièce"]);
		expect(Object.isFrozen(SALE_UNITS)).toBe(true);
	});

	test("B2 saleUnit prioritaire, repli sur l'unité historique normalisée", () => {
		expect(getSaleUnitInfo({ saleUnit: "cagette", unit: "sac" }).unit).toBe("cagette");
		expect(getSaleUnitInfo({ unit: "bunch" }).unit).toBe("botte");
		expect(getSaleUnitInfo({ unit: "box" }).unit).toBe("cagette");
		expect(getSaleUnitInfo({ unit: "pièces" }).unit).toBe("pièce");
		expect(getSaleUnitInfo({ unit: "unit" }).unit).toBe("unité");
		expect(getSaleUnitInfo({ unit: "sac" }).unit).toBe("sac");
		expect(getSaleUnitInfo({}).unit).toBe("unité");
	});

	test("B3 facteur effectif : déclaré > 0 sinon 1", () => {
		expect(getSaleUnitInfo({ conversionFactor: 10 }).conversionFactorKg).toBe(10);
		expect(getSaleUnitInfo({ conversionFactor: 0 }).conversionFactorKg).toBe(1);
		expect(getSaleUnitInfo({ conversionFactor: Infinity }).conversionFactorKg).toBe(1);
		expect(getSaleUnitInfo({}).conversionFactorKg).toBe(1);
		expect(getSaleUnitInfo({ saleUnit: "kg" }).hasSaleUnit).toBe(true);
		expect(getSaleUnitInfo({ unit: "kg" }).hasSaleUnit).toBe(false);
	});

	test("B4 poids en kg d'une quantité, arrondi à 3 décimales", () => {
		expect(weightKgForQuantity({ saleUnit: "cagette", conversionFactor: 10 }, 1)).toBe(10);
		expect(weightKgForQuantity({ saleUnit: "botte", conversionFactor: 0.5 }, 2)).toBe(1);
		expect(weightKgForQuantity({ conversionFactor: 0.3333 }, 3)).toBe(1);
		expect(weightKgForQuantity({}, 0)).toBe(0);
		expect(() => weightKgForQuantity({}, -1)).toThrow();
		expect(() => weightKgForQuantity({}, "deux")).toThrow();
	});

	test("B5 validation du minimum : 0 = pas de contrainte", () => {
		expect(checkMinimumOrderQuantity({ minimumOrderQuantity: 0 }, 1).ok).toBe(true);
		expect(checkMinimumOrderQuantity({}, 1).ok).toBe(true);
	});

	test("B6 minimum non respecté : détails exploitables pour l'API", () => {
		const result = checkMinimumOrderQuantity(
			{ saleUnit: "botte", minimumOrderQuantity: 5 },
			3,
		);
		expect(result).toEqual({
			ok: false,
			minimum: 5,
			quantity: 3,
			unit: "botte",
		});
		expect(checkMinimumOrderQuantity({ minimumOrderQuantity: 5, unit: "bunch" }, 5).ok).toBe(true);
	});

	test("B7 quantité non numérique : échec sans exception", () => {
		const result = checkMinimumOrderQuantity({ minimumOrderQuantity: 2 }, "abc");
		expect(result.ok).toBe(false);
		expect(result.quantity).toBe("abc");
	});
});

describe("Jour 90 — C. virtual saleUnitInfo exposée au format JSON", () => {
	test("C1 le détail produit expose unité, facteur, minimum et provenance", () => {
		const json = validProduct({
			saleUnit: "cagette",
			conversionFactor: 10,
			minimumOrderQuantity: 2,
			provenance: { zone: "Thiès", locality: "Mbour", distanceKm: 70 },
		}).toJSON();
		expect(json.saleUnitInfo).toEqual({
			unit: "cagette",
			conversionFactorKg: 10,
			minimumOrderQuantity: 2,
			hasSaleUnit: true,
		});
		expect(json.provenance).toEqual({ zone: "Thiès", locality: "Mbour", distanceKm: 70 });
	});

	test("C2 produit historique : unité dérivée, hasSaleUnit false, facteur 1", () => {
		const json = validProduct({ unit: "bunch", minimumOrderQuantity: 0 }).toJSON();
		expect(json.saleUnitInfo).toEqual({
			unit: "botte",
			conversionFactorKg: 1,
			minimumOrderQuantity: 0,
			hasSaleUnit: false,
		});
	});
});

describe("Jour 90 — D. création de commande", () => {
	afterEach(() => jest.restoreAllMocks());

	test("D1 minimum non respecté : AppError 400 avec détails, aucun article", async () => {
		jest.spyOn(Product, "findById").mockImplementation(() =>
			productQuery(plainProduct({ saleUnit: "botte", minimumOrderQuantity: 5 })),
		);
		let error;
		try {
			await processOrderItems([{ productId: oid().toString(), quantity: 3 }]);
		} catch (caught) {
			error = caught;
		}
		expect(error).toBeInstanceOf(AppError);
		expect(error.message).toBe("order.min_order_quantity");
		expect(error.statusCode).toBe(400);
		expect(error.params.minimum).toBe(5);
		expect(error.params.quantity).toBe(3);
		expect(error.params.unit).toBe("botte");
	});

	test("D2 minimum respecté ou absent : prix et quantité inchangés", async () => {
		const withMinimum = plainProduct({ saleUnit: "botte", minimumOrderQuantity: 2 });
		jest.spyOn(Product, "findById").mockImplementation(() => productQuery(withMinimum));
		const { processedItems } = await processOrderItems([
			{ productId: oid().toString(), quantity: 3 },
		]);
		const [item] = processedItems;
		expect(item.quantity).toBe(3);
		expect(item.unitPrice).toBe(500);
		expect(item.totalPrice).toBe(1500);
		expect(item.productSnapshot.unit).toBe("botte");

		jest.spyOn(Product, "findById").mockImplementation(() => productQuery(plainProduct()));
		const { processedItems: legacyItems } = await processOrderItems([
			{ productId: oid().toString(), quantity: 1 },
		]);
		const [legacy] = legacyItems;
		expect(legacy.totalPrice).toBe(500);
	});

	test("D3 le facteur de conversion devient le poids de l'article", async () => {
		jest.spyOn(Product, "findById").mockImplementation(() =>
			productQuery(plainProduct({ saleUnit: "cagette", conversionFactor: 10 })),
		);
		const { processedItems } = await processOrderItems([
			{ productId: oid().toString(), quantity: 2 },
		]);
		const [item] = processedItems;
		expect(item.weight).toEqual({ value: 10, unit: "kg" });
	});

	test("D4 produit historique sans poids : repli 1 kg (non-régression)", async () => {
		jest.spyOn(Product, "findById").mockImplementation(() => productQuery(plainProduct()));
		const { processedItems } = await processOrderItems([
			{ productId: oid().toString(), quantity: 4 },
		]);
		const [item] = processedItems;
		expect(item.weight).toEqual({ value: 1, unit: "kg" });
	});
});

describe("Jour 90 — F. services de création/mise à jour", () => {
	afterEach(() => jest.restoreAllMocks());

	const newFields = {
		saleUnit: "cagette",
		conversionFactor: 10,
		minimumOrderQuantity: 2,
		provenance: { zone: "Thiès", locality: "Mbour", distanceKm: 70 },
	};

	test("F1 création producteur (/products) persiste les nouveaux champs", async () => {
		const service = require("../services/product/productProducerService");
		const User = require("../models/User");
		const Producer = require("../models/Producer");
		jest.spyOn(User, "findById").mockImplementation(() => ({ select: async () => null }));
		jest.spyOn(Producer, "findById").mockImplementation(() => ({ select: async () => null }));
		const create = jest.spyOn(Product, "create").mockImplementation(async (data) => data);

		await service.createProduct(oid().toString(), {
			name: "Tomates",
			description: "Tomates fraîches",
			category: "vegetables",
			...newFields,
		});
		expect(create).toHaveBeenCalledWith(expect.objectContaining(newFields));
	});

	test("F2 création producteur (/producers/me/products) persiste les nouveaux champs", async () => {
		const service = require("../services/producer/producerProductService");
		const create = jest.spyOn(Product, "create").mockImplementation(async (data) => data);

		await service.createProduct(oid().toString(), {
			name: "Tomates",
			description: "Tomates fraîches",
			category: "vegetables",
			price: 500,
			stock: 20,
			...newFields,
		});
		expect(create).toHaveBeenCalledWith(expect.objectContaining(newFields));
	});

	test("F3 création transformateur persiste les nouveaux champs", async () => {
		const service = require("../services/transformer/transformerProductService");
		const create = jest.spyOn(Product, "create").mockImplementation(async (data) => data);

		await service.createProduct(oid().toString(), {
			name: "Couscous",
			description: "Couscous de mil",
			category: "cereals",
			price: 500,
			stock: 20,
			...newFields,
		});
		expect(create).toHaveBeenCalledWith(expect.objectContaining(newFields));
	});

	test("F4 whitelist de mise à jour producteur accepte les nouveaux champs", async () => {
		const service = require("../services/product/productProducerService");
		const update = jest.spyOn(Product, "findOneAndUpdate").mockResolvedValue({});

		await service.updateProducerProduct(oid().toString(), oid().toString(), {
			...newFields,
			status: "approved",
		});
		expect(update.mock.calls[0][1]).toEqual(expect.objectContaining(newFields));
		expect(update.mock.calls[0][1].status).toBeUndefined();
	});
});

describe("Jour 90 — E. traductions", () => {
	test("E1 clés de validation et d'erreur de commande présentes en fr et en", () => {
		const validationKeys = [
			"conversion_factor_invalid",
			"min_order_quantity_negative",
			"min_order_quantity_invalid",
			"provenance_zone_invalid",
			"provenance_locality_invalid",
			"provenance_distance_negative",
		];
		for (const key of validationKeys) {
			expect(fr.validation[key]).toEqual(expect.any(String));
			expect(en.validation[key]).toEqual(expect.any(String));
		}
		expect(fr.order.min_order_quantity).toContain("{{minimum}}");
		expect(en.order.min_order_quantity).toContain("{{minimum}}");
	});
});
