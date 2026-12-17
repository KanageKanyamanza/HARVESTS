/**
 * Jour 98 — paniers composés par producteurs / admins (modèle, service, routes).
 *
 * Aucune connexion Mongo : le `.env` local pointe sur la base de production.
 * Les modèles sont simulés et injectés dans le service, les gardes Express
 * sont simulés pour monter les routeurs, exactement comme aux Jours 93 et 97.
 */

// Gardes simulés : les routeurs s'importent sans JWT, mais le filtre de rôle
// des acheteurs reste réel (b2bAccess) pour tester le refus du producteur.
jest.mock("../controllers/auth/authMiddleware", () => ({
	isLoggedIn: (req, res, next) => next(),
	protect: (req, res, next) => next(),
	requireB2bAccess: (req, res, next) => next(),
	requireVerification: (req, res, next) => next(),
	restrictTo: () => (req, res, next) => next(),
	requireSupplyProgramAccess: (req, res, next) => {
		const { canHaveSupplyPrograms } = require("../utils/b2bAccess");
		if (!req.user) {
			const error = new Error("auth.not_logged_in");
			error.statusCode = 401;
			return next(error);
		}
		if (!canHaveSupplyPrograms(req.user)) {
			const error = new Error("auth.supply_program_role_forbidden");
			error.statusCode = 403;
			return next(error);
		}
		next();
	},
}));

const mongoose = require("mongoose");
const Basket = require("../models/Basket");
const SupplyProgram = require("../models/SupplyProgram");
const basketService = require("../services/supply/basketService");
const {
	BASKET_STATUSES,
	BASKET_CREATOR_KINDS,
} = require("../utils/basket");
const { SALE_UNITS } = require("../utils/productSaleUnit");
const fr = require("../locales/fr.json");
const en = require("../locales/en.json");

const oid = () => new mongoose.Types.ObjectId();
const producerId = oid();
const adminId = oid();
const producer = { kind: "producer", id: producerId };
const admin = { kind: "admin", id: adminId };

const basketDoc = (extra = {}) =>
	new Basket({
		name: "Panier légumes",
		creator: { kind: "producer", producer: oid() },
		lines: [{ product: oid(), quantity: 2, unit: "kg", referencePrice: 1500 }],
		price: 5000,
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

const valueAt = (doc, path) =>
	String(path)
		.split(".")
		.reduce((value, key) => (value == null ? undefined : value[key]), doc);

const matches = (doc, filter = {}) =>
	Object.entries(filter).every(([path, expected]) => {
		const actual = valueAt(doc, path);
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

function modelsFor({ baskets = [], products = [], created, updated } = {}) {
	return {
		Basket: {
			find: jest.fn(async (filter) => baskets.filter((b) => matches(b, filter))),
			findOne: jest.fn(async (filter) => baskets.find((b) => matches(b, filter)) || null),
			findOneAndUpdate: jest.fn(async (filter, update) => {
				const index = baskets.findIndex((b) => matches(b, filter));
				if (index === -1) return null;
				baskets[index] = { ...baskets[index], ...(update.$set || {}) };
				return baskets[index];
			}),
			create: jest.fn(async (data) => created || { _id: oid(), ...data }),
		},
		Product: {
			find: jest.fn(async (filter) =>
				products.filter((p) => matches(p, filter))
			),
		},
	};
}

const errorOf = async (promise) => {
	try {
		await promise;
	} catch (error) {
		return error;
	}
	throw new Error("Une erreur était attendue");
};

describe("Jour 98 — A. modèle Basket", () => {
	test("A1 nom requis, nettoyé et borné", () => {
		expect(basketDoc().validateSync()).toBeUndefined();
		const errors = basketDoc({ name: undefined }).validateSync().errors;
		expect(errors.name.message).toBe("validation.basket_name_required");
		const blank = basketDoc({ name: "   " }).validateSync().errors;
		expect(blank.name).toBeDefined();
		const long = basketDoc({ name: "a".repeat(121) }).validateSync().errors;
		expect(long.name.message).toBe("validation.basket_name_maxlength");
		expect(basketDoc({ name: "  Panier  " }).name).toBe("Panier");
	});

	test("A2 créateur : kind, producteur ou admin requis selon le kind", () => {
		expect(Basket.schema.path("creator").isRequired).toBe(true);
		const kind = basketDoc({ creator: { kind: "autre", producer: oid() } })
			.validateSync().errors;
		expect(kind["creator.kind"].message).toBe(
			"validation.basket_creator_kind_invalid"
		);
		const missingProducer = basketDoc({ creator: { kind: "producer" } })
			.validateSync().errors;
		expect(missingProducer["creator.producer"].message).toBe(
			"validation.basket_creator_producer_required"
		);
		const missingAdmin = basketDoc({ creator: { kind: "admin" } })
			.validateSync().errors;
		expect(missingAdmin["creator.admin"].message).toBe(
			"validation.basket_creator_admin_required"
		);
		expect(
			basketDoc({ creator: { kind: "admin", admin: oid() } }).validateSync()
		).toBeUndefined();
		expect(Basket.schema.path("creator").schema.path("producer").options.ref).toBe(
			"User"
		);
		expect(Basket.schema.path("creator").schema.path("admin").options.ref).toBe(
			"Admin"
		);
	});

	test("A3 lignes : quantité positive, unité connue, prix ≥ 0", () => {
		for (const quantity of [0, -1, Number.NaN, Infinity]) {
			const errors = basketDoc({
				lines: [{ product: oid(), quantity, unit: "kg", referencePrice: 1500 }],
			}).validateSync().errors;
			expect(errors["lines.0.quantity"].message).toBe(
				"validation.basket_line_quantity_invalid"
			);
		}
		const unit = basketDoc({
			lines: [{ product: oid(), quantity: 1, unit: "caisse", referencePrice: 10 }],
		}).validateSync().errors;
		expect(unit["lines.0.unit"].message).toBe("validation.basket_line_unit_invalid");
		const price = basketDoc({
			lines: [{ product: oid(), quantity: 1, unit: "kg", referencePrice: -1 }],
		}).validateSync().errors;
		expect(price["lines.0.referencePrice"].message).toBe(
			"validation.basket_line_price_invalid"
		);
		expect(Basket.schema.path("lines").schema.path("unit").enumValues).toEqual(
			SALE_UNITS
		);
	});

	test("A4 un produit ne figure qu'une fois dans un panier", () => {
		const product = oid();
		const errors = basketDoc({
			lines: [
				{ product, quantity: 1, unit: "kg", referencePrice: 10 },
				{ product, quantity: 2, unit: "kg", referencePrice: 10 },
			],
		}).validateSync().errors;
		expect(errors.lines.message).toBe("validation.basket_line_duplicate");
	});

	test("A5 rythmes, statut, prix, version et index", () => {
		const rhythm = basketDoc({ rhythms: ["hourly"] }).validateSync().errors;
		expect(rhythm["rhythms.0"].message).toBe("validation.basket_rhythms_invalid");
		const empty = basketDoc({ rhythms: [] }).validateSync().errors;
		expect(empty.rhythms.message).toBe("validation.basket_rhythms_required");
		const status = basketDoc({ status: "lost" }).validateSync().errors;
		expect(status.status.message).toBe("validation.basket_status_invalid");
		const price = basketDoc({ price: -1 }).validateSync().errors;
		expect(price.price.message).toBe("validation.basket_price_invalid");
		const version = basketDoc({ version: 0 }).validateSync().errors;
		expect(version.version.message).toBe("validation.basket_version_invalid");

		const fresh = new Basket({
			name: "Panier",
			creator: { kind: "admin", admin: oid() },
		});
		expect(fresh.rhythms).toEqual(["weekly"]);
		expect(fresh.status).toBe("draft");
		expect(fresh.version).toBe(1);
		expect(fresh.price).toBe(0);
		expect(fresh.validateSync()).toBeUndefined();

		const indexes = Basket.schema.indexes().map(([fields]) => fields);
		expect(indexes).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ status: 1 }),
				expect.objectContaining({ "creator.producer": 1, status: 1 }),
			])
		);
		expect(BASKET_STATUSES).toEqual(["draft", "published", "hidden", "archived"]);
		expect([...BASKET_CREATOR_KINDS].sort()).toEqual(["admin", "producer"]);
	});

	test("A6 SupplyProgram accepte un panier et refuse basketQuantity: 0", () => {
		const base = {
			account: oid(),
			name: "Abonnement",
			deliveryDays: ["monday"],
			deliveryWindow: { start: "05:00", end: "08:00" },
			deliveryAddress: { street: "Rue 10", city: "Thiès", region: "Thiès" },
		};
		const basket = oid();
		const program = new SupplyProgram({
			...base,
			basket,
			basketVersion: 2,
			basketQuantity: 3,
		});
		expect(program.validateSync()).toBeUndefined();
		expect(String(program.basket)).toBe(String(basket));
		expect(program.basketVersion).toBe(2);
		expect(program.basketQuantity).toBe(3);
		expect(new SupplyProgram(base).basketQuantity).toBe(1);
		const errors = new SupplyProgram({ ...base, basketQuantity: 0 }).validateSync().errors;
		expect(errors.basketQuantity.message).toBe(
			"validation.supply_program_basket_quantity_invalid"
		);
	});

	test("A7 photo : URL http(s) ou chemin relatif, jamais javascript:/data:", () => {
		for (const photo of [
			"https://cdn.example.com/panier.jpg",
			"http://example.com/images/panier.webp",
			"/images/panier.jpg",
			undefined,
			"",
		]) {
			expect(basketDoc({ photo }).validateSync()).toBeUndefined();
		}
		for (const photo of [
			"javascript:alert(1)",
			"data:image/png;base64,AAAA",
			"images/panier.jpg",
			"ftp://example.com/x.jpg",
		]) {
			const errors = basketDoc({ photo }).validateSync().errors;
			expect(errors.photo.message).toBe("validation.basket_photo_invalid");
		}
	});
});

describe("Jour 98 — B. service des paniers", () => {
	test("B1 producteur : un produit d'un autre producteur est refusé (403)", async () => {
		const mine = productFixture();
		const other = productFixture({ producer: oid() });
		const models = modelsFor({ products: [mine, other] });
		const error = await errorOf(
			basketService.createBasket({
				actor: producer,
				payload: { name: "Panier", lines: [{ product: other._id, quantity: 2 }] },
				models,
			})
		);
		expect(error).toMatchObject({
			statusCode: 403,
			message: "validation.basket_product_not_owned",
		});
		expect(models.Basket.create).not.toHaveBeenCalled();
	});

	test("B2 admin : deux producteurs peuvent être mélangés", async () => {
		const p1 = productFixture();
		const p2 = productFixture({ producer: oid(), name: "Carottes" });
		const models = modelsFor({ products: [p1, p2] });
		const basket = await basketService.createBasket({
			actor: admin,
			payload: {
				name: "Panier mixte",
				lines: [
					{ product: p1._id, quantity: 2 },
					{ product: p2._id, quantity: 3 },
				],
			},
			models,
		});
		expect(basket.lines).toHaveLength(2);
		expect(models.Basket.create).toHaveBeenCalledTimes(1);
	});

	test("B3 produit non approuvé ou sous le minimum refusé", async () => {
		const rejected = productFixture({ status: "pending-review" });
		const low = productFixture({ minimumOrderQuantity: 5 });
		const models = modelsFor({ products: [rejected, low] });
		const unavailable = await errorOf(
			basketService.createBasket({
				actor: admin,
				payload: { name: "Panier", lines: [{ product: rejected._id, quantity: 2 }] },
				models,
			})
		);
		expect(unavailable).toMatchObject({
			statusCode: 400,
			message: "validation.basket_product_unavailable",
		});
		const below = await errorOf(
			basketService.createBasket({
				actor: admin,
				payload: { name: "Panier", lines: [{ product: low._id, quantity: 2 }] },
				models,
			})
		);
		expect(below).toMatchObject({
			statusCode: 400,
			message: "validation.basket_line_below_minimum",
		});
	});

	test("B4 prix, unité et quantité sont lus sur le produit, pas sur le client", async () => {
		const p = productFixture({ price: 2500, saleUnit: "botte" });
		const models = modelsFor({ products: [p] });
		const basket = await basketService.createBasket({
			actor: producer,
			payload: {
				name: "Panier",
				lines: [
					{
						product: p._id,
						quantity: 4,
						unit: "cagette",
						referencePrice: 1,
					},
				],
			},
			models,
		});
		expect(basket.lines[0]).toMatchObject({
			quantity: 4,
			unit: "botte",
			referencePrice: 2500,
		});
	});

	test("B5 statut, version et créateur du payload sont ignorés", async () => {
		const p = productFixture();
		const models = modelsFor({ products: [p] });
		const basket = await basketService.createBasket({
			actor: producer,
			payload: {
				name: "Panier",
				lines: [{ product: p._id, quantity: 2 }],
				status: "published",
				version: 42,
				creator: { kind: "admin", admin: adminId },
			},
			models,
		});
		expect(basket.status).toBe("draft");
		expect(basket.version).toBe(1);
		expect(basket.creator).toEqual({ kind: "producer", producer: producerId });
	});

	test("B6 publication refusée sans nom, sans ligne ou avec prix nul", async () => {
		const id = oid();
		const cases = [
			basketFixture({ _id: id, lines: [] }),
			basketFixture({ _id: id, price: 0 }),
			basketFixture({ _id: id, name: "" }),
		];
		for (const basket of cases) {
			const models = modelsFor({ baskets: [basket] });
			const failure = await errorOf(
				basketService.setBasketStatus({
					actor: producer,
					basketId: id,
					status: "published",
					models,
				})
			);
			expect(failure).toMatchObject({
				statusCode: 400,
				message: "validation.basket_not_publishable",
			});
			expect(models.Basket.findOneAndUpdate).not.toHaveBeenCalled();
		}
	});

	test("B7 transitions valides, invalides et archivage définitif", async () => {
		const id = oid();
		const cases = [
			["draft", "published", 200],
			["published", "hidden", 200],
			["hidden", "published", 200],
			["published", "archived", 200],
			["archived", "published", 409],
			["draft", "hidden", 400],
			["published", "published", 400],
		];
		for (const [from, to, statusCode] of cases) {
			const models = modelsFor({ baskets: [basketFixture({ _id: id, status: from })] });
			if (statusCode === 200) {
				const updated = await basketService.setBasketStatus({
					actor: producer,
					basketId: id,
					status: to,
					models,
				});
				expect(updated.status).toBe(to);
			} else {
				const failure = await errorOf(
					basketService.setBasketStatus({
						actor: producer,
						basketId: id,
						status: to,
						models,
					})
				);
				expect(failure.statusCode).toBe(statusCode);
				expect(failure.message).toBe(
					statusCode === 409
						? "validation.basket_archived"
						: "validation.basket_status_invalid"
				);
			}
		}
	});

	test("B8 panier archivé : modification refusée (409)", async () => {
		const id = oid();
		const models = modelsFor({
			baskets: [basketFixture({ _id: id, status: "archived" })],
		});
		const error = await errorOf(
			basketService.updateBasket({
				actor: producer,
				basketId: id,
				payload: { description: "Nouveau" },
				models,
			})
		);
		expect(error).toMatchObject({
			statusCode: 409,
			message: "validation.basket_archived",
		});
	});

	test("B9 version incrémentée seulement si lignes/prix changent hors brouillon", async () => {
		const product = productFixture();
		const id = oid();
		const scenarios = [
			["published", { lines: [{ product: product._id, quantity: 3 }] }, 2],
			["published", { price: 6000 }, 2],
			["draft", { price: 6000 }, 1],
			["published", { description: "Autre description" }, 1],
		];
		for (const [status, payload, expected] of scenarios) {
			const models = modelsFor({
				baskets: [basketFixture({ _id: id, status })],
				products: [product],
			});
			const updated = await basketService.updateBasket({
				actor: admin,
				basketId: id,
				payload,
				models,
			});
			expect(updated.version).toBe(expected);
		}
	});

	test("B10 producteur : panier d'un autre ou panier admin introuvable (404)", async () => {
		const otherBasket = basketFixture({ creator: { kind: "producer", producer: oid() } });
		const adminBasket = basketFixture({ creator: { kind: "admin", admin: adminId } });
		for (const basket of [otherBasket, adminBasket]) {
			const models = modelsFor({ baskets: [basket] });
			const read = await errorOf(
				basketService.getBasket({ actor: producer, basketId: basket._id, models })
			);
			expect(read).toMatchObject({
				statusCode: 404,
				message: "validation.basket_not_found",
			});
			const edit = await errorOf(
				basketService.updateBasket({
					actor: producer,
					basketId: basket._id,
					payload: { name: "X" },
					models,
				})
			);
			expect(edit.statusCode).toBe(404);
			expect(models.Basket.findOneAndUpdate).not.toHaveBeenCalled();
		}
		// Un admin voit tout.
		const models = modelsFor({ baskets: [otherBasket, adminBasket] });
		await expect(
			basketService.getBasket({ actor: admin, basketId: otherBasket._id, models })
		).resolves.toMatchObject({ _id: otherBasket._id });
	});

	test("B11 identifiant invalide → 404 sans lecture", async () => {
		const models = modelsFor();
		const error = await errorOf(
			basketService.getBasket({ actor: producer, basketId: "pas-un-id", models })
		);
		expect(error).toMatchObject({
			statusCode: 404,
			message: "validation.basket_not_found",
		});
		expect(models.Basket.findOne).not.toHaveBeenCalled();
	});

	test("B12 liste producteur filtrée par créateur ; admin voit tout", async () => {
		const mine = basketFixture();
		const theirs = basketFixture({ creator: { kind: "producer", producer: oid() } });
		const adminBasket = basketFixture({ creator: { kind: "admin", admin: adminId } });
		const models = modelsFor({ baskets: [mine, theirs, adminBasket] });
		const own = await basketService.listOwnBaskets({ actor: producer, models });
		expect(own).toHaveLength(1);
		expect(models.Basket.find).toHaveBeenCalledWith({
			"creator.kind": "producer",
			"creator.producer": producerId,
		});
		const all = await basketService.listOwnBaskets({ actor: admin, models });
		expect(all).toHaveLength(3);
	});

	test("B13 duplication : brouillon, version 1, créateur = acteur", async () => {
		const source = basketFixture({ status: "published", version: 4 });
		const models = modelsFor({ baskets: [source] });
		const copy = await basketService.duplicateBasket({
			actor: producer,
			basketId: source._id,
			models,
		});
		expect(copy).toMatchObject({
			status: "draft",
			version: 1,
			creator: { kind: "producer", producer: producerId },
		});
		expect(copy.lines).toHaveLength(1);
		expect(String(copy._id)).not.toBe(String(source._id));
	});

	test("B14 catalogue acheteur : publiés seulement, total indicatif et poids", async () => {
		const product = productFixture({ producer: oid() });
		const published = basketFixture({
			lines: [{ product: product._id, quantity: 2, unit: "kg", referencePrice: 1500 }],
			status: "published",
		});
		const baskets = [
			published,
			basketFixture({ status: "hidden" }),
			basketFixture({ status: "draft" }),
			basketFixture({ status: "archived" }),
		];
		const models = modelsFor({ baskets, products: [product] });
		const list = await basketService.listPublishedBaskets({ models });
		expect(list).toHaveLength(1);
		expect(list[0]).toMatchObject({
			name: published.name,
			price: published.price,
			version: 1,
			referenceTotal: 3000,
			totalWeight: 2,
		});
		expect(list[0].lines[0].name).toBe("Tomates");
		const detail = await basketService.getPublishedBasket({
			basketId: published._id,
			models,
		});
		expect(detail.name).toBe(published.name);
		const hidden = await errorOf(
			basketService.getPublishedBasket({
				basketId: baskets[1]._id,
				models,
			})
		);
		expect(hidden).toMatchObject({
			statusCode: 404,
			message: "validation.basket_not_found",
		});
	});

	test("B15 filtre producteur invalide → 400, valide → filtre appliqué", async () => {
		const models = modelsFor();
		const error = await errorOf(
			basketService.listPublishedBaskets({ filters: { producer: "nope" }, models })
		);
		expect(error).toMatchObject({
			statusCode: 400,
			message: "validation.basket_producer_invalid",
		});
		await basketService.listPublishedBaskets({
			filters: { producer: String(producerId) },
			models,
		});
		expect(models.Basket.find).toHaveBeenCalledWith({
			status: "published",
			"creator.producer": String(producerId),
		});
	});

	test("B16 publié/masqué : modification refusée si prix nul ou lignes vides", async () => {
		const product = productFixture();
		const id = oid();
		for (const status of ["published", "hidden"]) {
			for (const payload of [{ price: 0 }, { lines: [] }]) {
				const models = modelsFor({
					baskets: [basketFixture({ _id: id, status })],
					products: [product],
				});
				const error = await errorOf(
					basketService.updateBasket({ actor: admin, basketId: id, payload, models })
				);
				expect(error).toMatchObject({
					statusCode: 400,
					message: "validation.basket_not_publishable",
				});
				expect(models.Basket.findOneAndUpdate).not.toHaveBeenCalled();
			}
		}
		// Un brouillon reste librement vidable.
		const draft = modelsFor({ baskets: [basketFixture({ _id: id, status: "draft" })] });
		await expect(
			basketService.updateBasket({
				actor: admin,
				basketId: id,
				payload: { price: 0, lines: [] },
				models: draft,
			})
		).resolves.toBeDefined();
	});

	test("B17 écriture conditionnelle : filtre statut/version et conflit 409", async () => {
		const id = oid();
		const basket = basketFixture({ _id: id, status: "published", version: 3 });
		const models = modelsFor({ baskets: [basket] });
		await basketService.updateBasket({
			actor: admin,
			basketId: id,
			payload: { description: "Autre" },
			models,
		});
		expect(models.Basket.findOneAndUpdate).toHaveBeenCalledWith(
			expect.objectContaining({ _id: id, status: "published", version: 3 }),
			expect.any(Object),
			{ new: true }
		);

		const stale = () => {
			const fresh = modelsFor({ baskets: [basket] });
			fresh.Basket.findOneAndUpdate = jest.fn().mockResolvedValue(null);
			return fresh;
		};
		const conflict = await errorOf(
			basketService.updateBasket({
				actor: admin,
				basketId: id,
				payload: { description: "Autre" },
				models: stale(),
			})
		);
		expect(conflict).toMatchObject({
			statusCode: 409,
			message: "validation.basket_conflict",
		});

		const statusModels = modelsFor({ baskets: [basket] });
		await basketService.setBasketStatus({
			actor: admin,
			basketId: id,
			status: "hidden",
			models: statusModels,
		});
		expect(statusModels.Basket.findOneAndUpdate.mock.calls[0][0]).toMatchObject({
			_id: id,
			status: "published",
		});
		const statusConflict = await errorOf(
			basketService.setBasketStatus({
				actor: admin,
				basketId: id,
				status: "hidden",
				models: stale(),
			})
		);
		expect(statusConflict).toMatchObject({
			statusCode: 409,
			message: "validation.basket_conflict",
		});
	});

	test("B18 photo invalide refusée par createBasket et updateBasket", async () => {
		const product = productFixture();
		const creates = modelsFor({ products: [product] });
		const created = await errorOf(
			basketService.createBasket({
				actor: admin,
				payload: {
					name: "Panier",
					photo: "javascript:alert(1)",
					lines: [{ product: product._id, quantity: 2 }],
				},
				models: creates,
			})
		);
		expect(created).toMatchObject({
			statusCode: 400,
			message: "validation.basket_photo_invalid",
		});
		expect(creates.Basket.create).not.toHaveBeenCalled();

		const id = oid();
		const updates = modelsFor({ baskets: [basketFixture({ _id: id })] });
		const updated = await errorOf(
			basketService.updateBasket({
				actor: admin,
				basketId: id,
				payload: { photo: "data:text/html,x" },
				models: updates,
			})
		);
		expect(updated).toMatchObject({
			statusCode: 400,
			message: "validation.basket_photo_invalid",
		});
	});
});

describe("Jour 98 — C. routes, garde-fou et i18n", () => {
	const express = require("express");
	const request = require("supertest");

	test("C1 le catalogue acheteur porte protect + requireSupplyProgramAccess", () => {
		const router = require("../routes/basketRoutes");
		const guards = router.stack
			.filter((layer) => !layer.route)
			.map((layer) => layer.handle.name);
		expect(guards).toEqual(
			expect.arrayContaining(["protect", "requireSupplyProgramAccess"])
		);
		expect(
			router.stack.filter((layer) => layer.route).map((layer) => layer.route.path)
		).toEqual(["/", "/producers", "/:basketId"]);
	});

	test("C2 le vrai garde-fou refuse le producteur (et l'absence de B2B)", () => {
		const real = jest.requireActual("../controllers/auth/authMiddleware");
		const run = (user) => {
			const next = jest.fn();
			real.requireSupplyProgramAccess({ user }, {}, next);
			return next.mock.calls[0][0];
		};
		expect(run({ userType: "producer" })).toMatchObject({
			statusCode: 403,
			message: "auth.supply_program_role_forbidden",
		});
		expect(run({ userType: "consumer", subscriptionFeatures: { b2bAccess: "limited" } }))
			.toMatchObject({ statusCode: 403, message: "auth.b2b_access_required" });
		expect(run({ userType: "consumer", isTestAccount: true })).toBeUndefined();
	});

	test("C3 HTTP : producteur 403 sur /api/v1/baskets, acheteur 200", async () => {
		const router = require("../routes/basketRoutes");
		const spy = jest
			.spyOn(basketService, "listPublishedBaskets")
			.mockResolvedValue([]);
		const app = express();
		app.use(express.json());
		app.use((req, res, next) => {
			req.user = { _id: oid(), userType: "producer" };
			next();
		});
		app.use("/api/v1/baskets", router);
		app.use((err, req, res, next) =>
			res.status(err.statusCode || 500).json({ status: "error", message: err.message })
		);
		const denied = await request(app).get("/api/v1/baskets");
		expect(denied.status).toBe(403);
		expect(denied.body.message).toBe("auth.supply_program_role_forbidden");

		const buyer = express();
		buyer.use(express.json());
		buyer.use((req, res, next) => {
			req.user = { _id: oid(), userType: "consumer", isTestAccount: true };
			next();
		});
		buyer.use("/api/v1/baskets", router);
		buyer.use((err, req, res, next) =>
			res.status(err.statusCode || 500).json({ status: "error", message: err.message })
		);
		const allowed = await request(buyer).get("/api/v1/baskets");
		expect(allowed.status).toBe(200);
		expect(allowed.body).toMatchObject({ status: "success", results: 0 });
		spy.mockRestore();
	});

	test("C4 routes producteur et admin enregistrées", () => {
		const producerRoutes = require("../routes/producerRoutes");
		const producerPaths = producerRoutes.stack
			.filter((layer) => layer.route)
			.map((layer) => layer.route.path);
		for (const path of [
			"/me/baskets",
			"/me/baskets/:basketId",
			"/me/baskets/:basketId/status",
			"/me/baskets/:basketId/duplicate",
		]) {
			expect(producerPaths).toContain(path);
		}
		const adminRoutes = require("../routes/adminRoutes");
		const adminPaths = adminRoutes.stack
			.filter((layer) => layer.route)
			.map((layer) => layer.route.path);
		for (const path of [
			"/baskets",
			"/baskets/:basketId",
			"/baskets/:basketId/status",
			"/baskets/:basketId/duplicate",
		]) {
			expect(adminPaths).toContain(path);
		}
	});

	test("C5 contrôleur admin : acteur déduit de req.admin", async () => {
		const controller = require("../controllers/supply/basketController");
		const spy = jest
			.spyOn(basketService, "listOwnBaskets")
			.mockResolvedValue([]);
		const app = express();
		app.use((req, res, next) => {
			req.admin = { _id: adminId };
			next();
		});
		app.get("/baskets", controller.adminListBaskets);
		const response = await request(app).get("/baskets");
		expect(response.status).toBe(200);
		expect(spy.mock.calls[0][0].actor).toEqual({ kind: "admin", id: adminId });
		spy.mockRestore();
	});

	test("C6 parité des clés i18n basket", () => {
		const keys = [
			"basket_name_required",
			"basket_name_maxlength",
			"basket_creator_kind_invalid",
			"basket_creator_producer_required",
			"basket_creator_admin_required",
			"basket_line_product_required",
			"basket_line_quantity_invalid",
			"basket_line_unit_invalid",
			"basket_line_duplicate",
			"basket_price_invalid",
			"basket_rhythms_invalid",
			"basket_rhythms_required",
			"basket_status_invalid",
			"basket_version_invalid",
			"basket_product_not_owned",
			"basket_product_unavailable",
			"basket_line_below_minimum",
			"basket_archived",
			"basket_not_publishable",
			"basket_not_found",
			"basket_conflict",
			"basket_photo_invalid",
			"basket_producer_invalid",
			"supply_program_basket_quantity_invalid",
		];
		for (const key of keys) {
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
