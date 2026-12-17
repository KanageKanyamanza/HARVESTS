/**
 * Jour 99 — écrans de composition des paniers (producteur / admin).
 *
 * Aucune connexion Mongo : le `.env` local pointe sur la base de production.
 * Comme au Jour 98, les modèles sont simulés puis injectés dans le service ;
 * on ne touche ni aux scripts, ni aux routes, ni à la base réelle.
 */
const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const basketService = require("../services/supply/basketService");
const fr = require("../locales/fr.json");
const en = require("../locales/en.json");

const oid = () => new mongoose.Types.ObjectId();
const producerId = oid();
const adminId = oid();
const producer = { kind: "producer", id: producerId };
const admin = { kind: "admin", id: adminId };

const basketFixture = (extra = {}) => ({
	_id: oid(),
	name: "Panier légumes",
	description: "Légumes de saison",
	creator: { kind: "producer", producer: producerId },
	lines: [{ product: oid(), quantity: 2, unit: "kg", referencePrice: 1500 }],
	price: 5000,
	rhythms: ["weekly"],
	status: "draft",
	version: 1,
	...extra,
});

const productFixture = (extra = {}) => ({
	_id: oid(),
	name: "Tomates",
	price: 1500,
	saleUnit: "kg",
	conversionFactor: 1,
	minimumOrderQuantity: 2,
	status: "approved",
	isActive: true,
	isPublic: true,
	producer: producerId,
	...extra,
});

const valueAt = (doc, keyPath) =>
	String(keyPath)
		.split(".")
		.reduce((value, key) => (value == null ? undefined : value[key]), doc);

const matches = (doc, filter = {}) =>
	Object.entries(filter).every(([keyPath, expected]) => {
		const actual = valueAt(doc, keyPath);
		if (
			expected &&
			typeof expected === "object" &&
			!(expected instanceof mongoose.Types.ObjectId)
		) {
			if (expected.$in) {
				return expected.$in.some((id) => String(id) === String(actual));
			}
			if ("$ne" in expected) return String(actual) !== String(expected.$ne);
		}
		return String(actual) === String(expected);
	});

/**
 * Modèles injectés. `programs`/`seasonalities` ne sont ajoutés que s'ils sont
 * fournis explicitement : les tests du Jour 98 n'injectent que Basket/Product.
 * Le faux `Seasonality.find(...).populate(cfg).lean()` applique le `match` du
 * populate aux substituts, exactement comme le vrai modèle Mongoose.
 */
function modelsFor({ baskets = [], products = [], programs, seasonalities } = {}) {
	const models = {
		Basket: {
			find: jest.fn(async (filter) => baskets.filter((basket) => matches(basket, filter))),
			findOne: jest.fn(async (filter) => baskets.find((basket) => matches(basket, filter)) || null),
		},
		Product: {
			find: jest.fn(async (filter) => products.filter((product) => matches(product, filter))),
		},
	};

	if (programs !== undefined) {
		models.SupplyProgram = {
			countDocuments: jest.fn(async (filter) =>
				programs.filter((program) => matches(program, filter)).length
			),
		};
	}

	if (seasonalities !== undefined) {
		let docs = [];
		const chain = {
			select: jest.fn(() => chain),
			populate: jest.fn((cfg) => {
				docs = docs.map((doc) => ({
					...doc,
					substitutions: (doc.substitutions || []).map((substitution) => {
						if (!substitution || !substitution.product) {
							return { ...substitution, product: null };
						}
						const id = substitution.product._id || substitution.product;
						const product = products.find(
							(candidate) => String(candidate._id) === String(id)
						);
						return {
							...substitution,
							product:
								product && matches(product, cfg?.match || {}) ? product : null,
						};
					}),
				}));
				return chain;
			}),
			lean: jest.fn(async () => docs.map((doc) => ({ ...doc }))),
		};
		chain.find = jest.fn((filter) => {
			docs = seasonalities.filter((doc) => matches(doc, filter));
			return chain;
		});
		models.Seasonality = chain;
	}

	return models;
}

describe("Jour 99 — paniers : vues producteur / admin", () => {
	describe("A. abonnés et saisonnalité dans la vue propriétaire", () => {
		test("A1 subscriberCount ne compte que les programmes active du panier", async () => {
			const basket = basketFixture({ status: "published" });
			const other = basketFixture({ status: "published" });
			const programs = [
				{ basket: basket._id, status: "active" },
				{ basket: basket._id, status: "paused" },
				{ basket: basket._id, status: "cancelled" },
				{ basket: other._id, status: "active" },
			];
			const models = modelsFor({
				baskets: [basket, other],
				programs,
				seasonalities: [],
			});

			const view = await basketService.getBasket({
				actor: producer,
				basketId: basket._id,
				models,
			});

			expect(view.subscriberCount).toBe(1);
			expect(models.SupplyProgram.countDocuments).toHaveBeenCalledWith({
				basket: basket._id,
				status: "active",
			});
		});

		test("A2 modèles SupplyProgram/Seasonality absents : 0 abonné, saisonnalité nulle", async () => {
			const basket = basketFixture();
			const models = modelsFor({ baskets: [basket] });
			expect(models).not.toHaveProperty("SupplyProgram");
			expect(models).not.toHaveProperty("Seasonality");

			const detail = await basketService.getBasket({
				actor: producer,
				basketId: basket._id,
				models,
			});
			const list = await basketService.listOwnBaskets({ actor: producer, models });

			expect(detail.subscriberCount).toBe(0);
			expect(list).toHaveLength(1);
			expect(list[0].subscriberCount).toBe(0);
			for (const line of [...detail.lines, ...list[0].lines]) {
				expect(line.seasonality).toBeNull();
			}
		});

		test("A3 produit hors saison : substitut public avec nom, prix et écart", async () => {
			const productId = oid();
			const substituteId = oid();
			const product = productFixture({ _id: productId });
			const substitute = productFixture({
				_id: substituteId,
				name: { fr: "Jus", en: "Juice" },
				price: 1200,
				saleUnit: "l",
				unit: "l",
			});
			const basket = basketFixture({
				lines: [{ product: productId, quantity: 2, unit: "kg", referencePrice: 1500 }],
			});
			const seasonality = {
				product: productId,
				status: "out_of_season",
				availabilityMonths: [],
				substitutions: [{ product: substituteId, priceDifference: 250 }],
			};
			const models = modelsFor({
				baskets: [basket],
				products: [product, substitute],
				programs: [],
				seasonalities: [seasonality],
			});

			const view = await basketService.getBasket({
				actor: producer,
				basketId: basket._id,
				models,
			});
			const seasonalityView = view.lines[0].seasonality;

			expect(seasonalityView.status).toBe("out_of_season");
			expect(seasonalityView.availableNow).toBe(false);
			expect(seasonalityView.proposeSubstitution).toBe(true);
			expect(seasonalityView.substitutions).toEqual([
				{ product: String(substituteId), name: "Jus", price: 1200, priceDifference: 250 },
			]);
			const filters = models.Seasonality.find.mock.calls.map(([filter]) => filter);
			expect(
				filters.some(
					(filter) =>
						Array.isArray(filter?.product?.$in) &&
						filter.product.$in.map(String).includes(String(productId))
				)
			).toBe(true);
			expect(models.Seasonality.populate).toHaveBeenCalledWith(
				expect.objectContaining({
					path: "substitutions.product",
					match: { status: "approved", isActive: true, isPublic: { $ne: false } },
				})
			);
		});

		test("A4 substitut masqué par le match du populate : aucune substitution proposée", async () => {
			const productId = oid();
			const substituteId = oid();
			const product = productFixture({ _id: productId });
			const hidden = productFixture({
				_id: substituteId,
				name: { fr: "Jus privé", en: "Private juice" },
				price: 1200,
				isPublic: false,
			});
			const basket = basketFixture({
				lines: [{ product: productId, quantity: 2, unit: "kg", referencePrice: 1500 }],
			});
			const seasonality = {
				product: productId,
				status: "out_of_season",
				availabilityMonths: [],
				substitutions: [{ product: substituteId, priceDifference: 250 }],
			};
			const models = modelsFor({
				baskets: [basket],
				products: [product, hidden],
				programs: [],
				seasonalities: [seasonality],
			});

			const view = await basketService.getBasket({
				actor: producer,
				basketId: basket._id,
				models,
			});
			const seasonalityView = view.lines[0].seasonality;

			expect(seasonalityView.status).toBe("out_of_season");
			expect(seasonalityView.proposeSubstitution).toBe(false);
			expect(seasonalityView.substitutions).toEqual([]);
			expect(JSON.stringify(view)).not.toContain("Jus privé");
		});

		test("A5 produit sans saisonnalité : null, sans toucher à la ligne voisine", async () => {
			const withSeason = oid();
			const withoutSeason = oid();
			const productA = productFixture({ _id: withSeason });
			const productB = productFixture({ _id: withoutSeason, name: "Courgettes" });
			const basket = basketFixture({
				lines: [
					{ product: withSeason, quantity: 2, unit: "kg", referencePrice: 1500 },
					{ product: withoutSeason, quantity: 1, unit: "kg", referencePrice: 900 },
				],
			});
			const seasonality = {
				product: withSeason,
				status: "end_of_season",
				availabilityMonths: [],
				substitutions: [],
			};
			const models = modelsFor({
				baskets: [basket],
				products: [productA, productB],
				programs: [],
				seasonalities: [seasonality],
			});

			const view = await basketService.getBasket({
				actor: producer,
				basketId: basket._id,
				models,
			});

			expect(view.lines).toHaveLength(2);
			expect(view.lines[0].seasonality).not.toBeNull();
			expect(view.lines[0].seasonality.status).toBe("end_of_season");
			expect(view.lines[1].seasonality).toBeNull();
		});
	});

	describe("B. non-régression acheteur et construction partagée", () => {
		test("A6 la vue acheteur n'expose ni abonnés ni avertissement saisonnier", async () => {
			const productId = oid();
			const product = productFixture({ _id: productId });
			const basket = basketFixture({
				status: "published",
				name: "Panier légumes",
				lines: [{ product: productId, quantity: 2, unit: "kg", referencePrice: 1500 }],
			});
			const models = modelsFor({
				baskets: [basket, basketFixture({ status: "draft" })],
				products: [product],
				programs: [{ basket: basket._id, status: "active" }],
				seasonalities: [
					{
						product: productId,
						status: "out_of_season",
						availabilityMonths: [],
						substitutions: [],
					},
				],
			});

			const list = await basketService.listPublishedBaskets({ models });
			const detail = await basketService.getPublishedBasket({
				basketId: basket._id,
				models,
			});

			expect(list).toHaveLength(1);
			for (const view of [list[0], detail]) {
				expect(view).not.toHaveProperty("subscriberCount");
				expect(view).not.toHaveProperty("creator");
				expect(view).not.toHaveProperty("status");
				expect(view.lines[0]).not.toHaveProperty("seasonality");
				expect(view.name).toBe("Panier légumes");
				expect(view.referenceTotal).toBe(3000);
				expect(view.totalWeight).toBe(2);
				expect(view.lines[0].name).toBe("Tomates");
			}
		});

		test("A8 buildView partagée : vue acheteur d'un côté, ownerView de l'autre", async () => {
			const productId = oid();
			const product = productFixture({ _id: productId });
			const basket = basketFixture({
				status: "published",
				lines: [{ product: productId, quantity: 2, unit: "kg", referencePrice: 1500 }],
			});
			const models = modelsFor({
				baskets: [basket],
				products: [product],
				programs: [{ basket: basket._id, status: "active" }],
				seasonalities: [
					{
						product: productId,
						status: "year_round",
						availabilityMonths: [],
						substitutions: [],
					},
				],
			});

			const buyerView = await basketService.buildView(basket, models);
			const owner = await basketService.buildView(basket, models, { owner: true });
			const published = await basketService.getPublishedBasket({
				basketId: basket._id,
				models,
			});
			const detailed = await basketService.getBasket({
				actor: producer,
				basketId: basket._id,
				models,
			});

			// 17/12 : la fiche acheteur ajoute `seller` (vendeur affiché) à buildView.
			const { seller, ...publishedView } = published;
			expect(seller).toEqual(expect.objectContaining({ kind: "producer" }));
			expect(buyerView).toEqual(publishedView);
			expect(owner).toEqual(detailed);
			expect(owner.referenceTotal).toBe(buyerView.referenceTotal);
			expect(owner.totalWeight).toBe(buyerView.totalWeight);
			expect(buyerView).not.toHaveProperty("subscriberCount");
			expect(owner.subscriberCount).toBe(1);
		});
	});

	describe("C. listes, détail et i18n", () => {
		test("A7 listOwnBaskets et getBasket renvoient des ownerViews (admin voit tout)", async () => {
			const mineA = basketFixture({ status: "published" });
			const mineB = basketFixture({ status: "draft" });
			const theirs = basketFixture({
				creator: { kind: "producer", producer: oid() },
				status: "published",
			});
			const products = [mineA, mineB, theirs].map((basket) =>
				productFixture({ _id: basket.lines[0].product })
			);
			const models = modelsFor({
				baskets: [mineA, mineB, theirs],
				products,
				programs: [{ basket: mineA._id, status: "active" }],
				seasonalities: [],
			});

			const own = await basketService.listOwnBaskets({ actor: producer, models });
			expect(models.Basket.find).toHaveBeenCalledWith({
				"creator.kind": "producer",
				"creator.producer": producerId,
			});
			// Le plan annonçait « longueur 1 » pour 2 paniers du producteur :
			// on conserve les 2 paniers du périmètre (l'admin en voit 3).
			expect(own).toHaveLength(2);
			for (const view of own) {
				expect(view).toHaveProperty("status");
				expect(view).toHaveProperty("creator");
				expect(view).toHaveProperty("subscriberCount");
				expect(view.lines[0]).toHaveProperty("seasonality");
			}

			const detail = await basketService.getBasket({
				actor: producer,
				basketId: mineA._id,
				models,
			});
			expect(detail.status).toBe("published");
			expect(detail.creator).toEqual(mineA.creator);
			expect(detail.subscriberCount).toBe(1);
			expect(detail.lines[0]).toHaveProperty("seasonality");

			const all = await basketService.listOwnBaskets({ actor: admin, models });
			expect(models.Basket.find).toHaveBeenCalledWith({});
			expect(all).toHaveLength(3);
			for (const view of all) {
				expect(view).toHaveProperty("subscriberCount");
				expect(view.lines[0]).toHaveProperty("seasonality");
			}
		});

		test("A9 parité i18n des clés basket utilisées par le service", () => {
			const source = fs.readFileSync(
				path.join(__dirname, "../services/supply/basketService.js"),
				"utf8"
			);
			const usedKeys = [
				...new Set(source.match(/validation\.[a-z0-9_]+/g) || []),
			]
				.map((key) => key.slice("validation.".length))
				.filter((key) => key.includes("basket"));
			expect(usedKeys.length).toBeGreaterThan(0);
			for (const key of usedKeys) {
				expect(fr.validation[key]).toEqual(expect.any(String));
				expect(en.validation[key]).toEqual(expect.any(String));
				expect(fr.validation[key].trim().length).toBeGreaterThan(0);
				expect(en.validation[key].trim().length).toBeGreaterThan(0);
			}
			expect(Object.keys(fr.validation).sort()).toEqual(
				Object.keys(en.validation).sort()
			);
			expect(mongoose.connection.readyState).toBe(0);
		});
	});
});
