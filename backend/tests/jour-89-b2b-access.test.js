const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const express = require("express");
const request = require("supertest");

// La chaîne réelle de /api/v1/orders est montée avec un `protect` simulé qui
// injecte l'utilisateur du header de test : on exerce le contournement
// signalé en revue (route générique, pas seulement /restaurateurs/me/orders).
jest.mock("../controllers/auth/authMiddleware", () => {
	const actual = jest.requireActual("../controllers/auth/authMiddleware");
	return {
		...actual,
		protect: (req, res, next) => {
			const raw = req.headers["x-test-user"];
			req.user = raw ? JSON.parse(raw) : undefined;
			next();
		},
	};
});

jest.mock("../controllers/order", () => {
	const ok = (req, res) => res.status(200).json({ ok: true });
	return new Proxy({}, {
		get: (target, prop) => {
			if (prop === "__esModule") return false;
			if (!target[prop]) target[prop] = ok;
			return target[prop];
		},
	});
});

const orderRoutes = require("../routes/orderRoutes");
const orderService = require("../services/orderService");
const orderStatusService = require("../services/orderStatusService");
const Subscription = require("../models/Subscription");
const User = require("../models/User");
const AppError = require("../utils/appError");
const errorHandler = require("../middleware/errorHandler");
const authMiddleware = require("../controllers/auth/authMiddleware");
const {
	B2B_ACCESS_RANK,
	B2B_MIN_ACCESS,
	hasB2bAccess,
} = require("../utils/b2bAccess");

const routesSource = fs.readFileSync(
	path.join(__dirname, "../routes/restaurateurRoutes.js"),
	"utf8"
);

// Bloc source d'une route, y compris les forms .route().get().patch() sur
// plusieurs lignes : on vérifie le câblage réel, pas une chaîne isolée.
const blockFor = (needle) => {
	const start = routesSource.indexOf(needle);
	if (start < 0) return "";
	const tail = routesSource.slice(start);
	const end = tail.indexOf(";");
	return end < 0 ? tail : tail.slice(0, end + 1);
};

const fakeResponse = () => {
	const res = {
		headersSent: false,
		statusCode: 200,
		body: null,
		status(code) {
			res.statusCode = code;
			return res;
		},
		json(payload) {
			res.body = payload;
			return res;
		},
	};
	return res;
};

const handle = (err, language) => {
	const res = fakeResponse();
	errorHandler(err, { language, originalUrl: "/api/v1/restaurateurs/suppliers/discover" }, res, () => {});
	return res;
};

describe("Jour 89 — A. utilitaire pur b2bAccess", () => {
	test("A1 expose le classement, le seuil medium et le prédicat", () => {
		expect(B2B_ACCESS_RANK).toEqual({ limited: 0, medium: 1, priority: 2 });
		expect(B2B_MIN_ACCESS).toBe("medium");
		expect(typeof hasB2bAccess).toBe("function");
	});

	test("A2 medium et priority passent, limited est refusé", () => {
		expect(hasB2bAccess({ subscriptionFeatures: { b2bAccess: "medium" } })).toBe(true);
		expect(hasB2bAccess({ subscriptionFeatures: { b2bAccess: "priority" } })).toBe(true);
		expect(hasB2bAccess({ subscriptionFeatures: { b2bAccess: "limited" } })).toBe(false);
	});

	test("A3 utilisateur, champ ou valeur inconnue : refus fermé", () => {
		expect(hasB2bAccess(null)).toBe(false);
		expect(hasB2bAccess(undefined)).toBe(false);
		expect(hasB2bAccess({})).toBe(false);
		expect(hasB2bAccess({ subscriptionFeatures: {} })).toBe(false);
		expect(hasB2bAccess({ subscriptionFeatures: { b2bAccess: "gold" } })).toBe(false);
		expect(hasB2bAccess({ subscriptionFeatures: { b2bAccess: "MEDIUM" } })).toBe(false);
	});

	test("A4 seuls les comptes de test restaurateur sont exemptés", () => {
		expect(hasB2bAccess({ isTestAccount: true, userType: "restaurateur", subscriptionFeatures: { b2bAccess: "limited" } })).toBe(true);
		expect(hasB2bAccess({ isTestAccount: true, userType: "restaurateur" })).toBe(true);
		expect(hasB2bAccess({ isTestAccount: true, userType: "consumer", subscriptionFeatures: { b2bAccess: "limited" } })).toBe(false);
		expect(hasB2bAccess({ isTestAccount: false, userType: "restaurateur", subscriptionFeatures: { b2bAccess: "limited" } })).toBe(false);
	});

	test("A5 le prédicat ne mute pas l'utilisateur", () => {
		const user = { isTestAccount: false, subscriptionFeatures: { b2bAccess: "limited" } };
		const snapshot = JSON.stringify(user);
		hasB2bAccess(user);
		expect(JSON.stringify(user)).toBe(snapshot);
	});
});

describe("Jour 89 — B. middleware requireB2bAccess", () => {
	const guard = authMiddleware.requireB2bAccess;

	test("B1 sans utilisateur : 401 not_logged_in", () => {
		const next = jest.fn();
		guard({}, { status: jest.fn(), json: jest.fn() }, next);
		expect(next).toHaveBeenCalledTimes(1);
		expect(next.mock.calls[0][0]).toBeInstanceOf(AppError);
		expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 401, message: "auth.not_logged_in" });
	});

	test("B2 plan gratuit : 403 b2b_access_required", () => {
		const next = jest.fn();
		const req = { user: { subscriptionFeatures: { b2bAccess: "limited" } } };
		guard(req, { status: jest.fn(), json: jest.fn() }, next);
		expect(next).toHaveBeenCalledTimes(1);
		expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 403, message: "auth.b2b_access_required" });
	});

	test("B3 medium et priority appellent next sans erreur", () => {
		for (const b2bAccess of ["medium", "priority"]) {
			const next = jest.fn();
			guard({ user: { subscriptionFeatures: { b2bAccess } } }, {}, next);
			expect(next).toHaveBeenCalledTimes(1);
			expect(next).toHaveBeenCalledWith();
		}
	});

	test("B4 compte de test restaurateur exempté", () => {
		const next = jest.fn();
		guard({ user: { isTestAccount: true, userType: "restaurateur", subscriptionFeatures: { b2bAccess: "limited" } } }, {}, next);
		expect(next).toHaveBeenCalledWith();
	});

	test("B5 le middleware n'écrit jamais directement dans la réponse", () => {
		const res = { status: jest.fn(), json: jest.fn() };
		guard({ user: { subscriptionFeatures: { b2bAccess: "limited" } } }, res, jest.fn());
		expect(res.status).not.toHaveBeenCalled();
		expect(res.json).not.toHaveBeenCalled();
	});
});

describe("Jour 89 — C. message bilingue", () => {
	test("C1 la clé existe en français et en anglais", () => {
		const fr = require("../locales/fr.json");
		const en = require("../locales/en.json");
		expect(typeof fr.auth.b2b_access_required).toBe("string");
		expect(fr.auth.b2b_access_required.length).toBeGreaterThan(10);
		expect(typeof en.auth.b2b_access_required).toBe("string");
		expect(en.auth.b2b_access_required.length).toBeGreaterThan(10);
	});

	test("C2 l'erreur est traduite dans la langue de la requête", () => {
		const error = new AppError("auth.b2b_access_required", 403);
		const fr = handle(error, "fr");
		const en = handle(error, "en");
		expect(fr.statusCode).toBe(403);
		expect(fr.body.message).toBe(require("../locales/fr.json").auth.b2b_access_required);
		expect(en.body.message).toBe(require("../locales/en.json").auth.b2b_access_required);
		expect(fr.body.message).not.toBe(en.body.message);
	});
});

describe("Jour 89 — D. câblage des routes (contrat statique)", () => {
	test("D1 l'annuaire fournisseurs enchaîne isLoggedIn puis le garde de groupe", () => {
		expect(routesSource).toMatch(
			/router\.use\('\/?suppliers',\s*authMiddleware\.isLoggedIn\);\s*\n\s*router\.use\('\/?suppliers',\s*authMiddleware\.requireB2bAccess\);/
		);
	});

	test("D2 les routes B2B portent le garde (les 3 routes /suppliers sont couvertes par D1)", () => {
		const b2bRoutes = [
			"'/me/procurement-needs'",
			"'/me/procurement-needs/:needId'",
			"'/me/preferred-suppliers'",
			"'/me/preferred-suppliers/:supplierId'",
			"router.post('/me/orders'",
			"router.route('/me/orders/:orderId')",
			"'/me/contracts'",
			"'/me/contracts/:contractId'",
			"'/me/purchase-analytics'",
			"'/me/supplier-performance'",
			"'/me/procurement-forecasts'",
			"router.post('/me/procurement-forecasts'",
			"'/me/menu-planning'",
			"router.post('/me/menu-planning'",
			"router.route('/me/menu-planning/:planId')",
			"'/me/additional-services'",
			"router.patch('/me/additional-services'",
			"'/me/stock-alerts'",
			"router.post('/me/stock-alerts'",
			"router.route('/me/stock-alerts/:alertId')",
			"'/me/payment-preferences'",
			"'/me/delivery-preferences'",
		];
		for (const route of b2bRoutes) {
			expect(blockFor(route)).toContain("b2bGuard");
		}
	});

	test("D3 les routes historiques ne portent pas le garde", () => {
		const legacyRoutes = [
			"'/me/profile'",
			"'/me/dishes'",
			"'/me/products'",
			"'/me/stats'",
			"'/me/sales-analytics'",
			"'/me/revenue-analytics'",
			"'/me/restaurant-info'",
			"'/me/operating-hours'",
			"'/me/certifications'",
			"'/me/kitchen-equipment'",
			"'/me/storage-capacity'",
			"'/me/reviews'",
			"'/me/documents'",
			"'/me/notifications'",
		];
		for (const route of legacyRoutes) {
			expect(blockFor(route)).not.toContain("b2bGuard");
		}
	});

	test("D4 aucun mini-compte ni établissement sélectionné côté routes", () => {
		expect(routesSource).not.toMatch(/membership/i);
		expect(routesSource).not.toMatch(/x-establishment-id/i);
	});
});

describe("Jour 89 — E. non-régression", () => {
	test("E1 aucune connexion Mongo ouverte par le garde", () => {
		const before = mongoose.connection.readyState;
		hasB2bAccess({ subscriptionFeatures: { b2bAccess: "medium" } });
		expect(mongoose.connection.readyState).toBe(before);
	});
});

// Revue : la route générique /api/v1/orders permettait de créer une commande
// d'approvisionnement sans passer par /restaurateurs/me/orders.
const buildOrderApp = () => {
	const app = express();
	app.use(express.json());
	// La vraie chaîne app.js injecte req.t via i18nResponse ; ici on fournit le
	// minimum pour que requireVerification puisse traduire ses propres clés.
	app.use((req, res, next) => {
		req.t = (key) => key;
		req.language = "fr";
		next();
	});
	app.use("/api/v1/orders", orderRoutes);
	app.use((err, req, res, next) => errorHandler(err, req, res, next));
	return app;
};

const asUser = (user) => ({ "x-test-user": JSON.stringify(user) });
const limitedRestaurateur = {
	_id: new mongoose.Types.ObjectId().toString(),
	userType: "restaurateur",
	isEmailVerified: true,
	isTestAccount: false,
	subscriptionFeatures: { b2bAccess: "limited" },
};
const standardRestaurateur = {
	...limitedRestaurateur,
	subscriptionFeatures: { b2bAccess: "medium" },
};
const limitedConsumer = {
	...limitedRestaurateur,
	userType: "consumer",
};

describe("Jour 89 — F. route générique /api/v1/orders (contournement)", () => {
	test("F1 un restaurateur gratuit est refusé sur POST /orders", async () => {
		const response = await request(buildOrderApp())
			.post("/api/v1/orders")
			.set(asUser(limitedRestaurateur))
			.send({ items: [] });
		expect(response.status).toBe(403);
		expect(response.body.message).toBe(require("../locales/fr.json").auth.b2b_access_required);
	});

	test("F2 un consommateur gratuit garde l'accès à POST /orders", async () => {
		const response = await request(buildOrderApp())
			.post("/api/v1/orders")
			.set(asUser(limitedConsumer))
			.send({ items: [] });
		expect(response.status).toBe(200);
	});

	test("F3 un restaurateur standard passe sur POST /orders", async () => {
		const response = await request(buildOrderApp())
			.post("/api/v1/orders")
			.set(asUser(standardRestaurateur))
			.send({ items: [] });
		expect(response.status).toBe(200);
	});
});

describe("Jour 89 — G. services de commande (pas de contournement par statut/annulation)", () => {
	const b2bError = { statusCode: 403, message: "auth.b2b_access_required" };

	test("G1 createOrder refuse un restaurateur gratuit avant tout accès base", async () => {
		await expect(orderService.createOrder({ items: [] }, limitedRestaurateur))
			.rejects.toMatchObject(b2bError);
	});

	test("G2 updateOrderStatus refuse le buyer restaurateur gratuit", async () => {
		const order = {
			_id: new mongoose.Types.ObjectId(),
			buyer: new mongoose.Types.ObjectId(limitedRestaurateur._id),
			items: [],
			delivery: {},
			status: "pending",
		};
		const user = { ...limitedRestaurateur, _id: order.buyer };
		await expect(orderStatusService.updateOrderStatus(order, "cancelled", user))
			.rejects.toMatchObject(b2bError);
	});

	test("G3 cancelOrder refuse le buyer restaurateur gratuit", async () => {
		const order = {
			_id: new mongoose.Types.ObjectId(),
			buyer: new mongoose.Types.ObjectId(limitedRestaurateur._id),
			items: [],
			delivery: {},
			status: "pending",
		};
		await expect(orderService.cancelOrder(order, order.buyer, "test", limitedRestaurateur))
			.rejects.toMatchObject(b2bError);
	});

	test("G4 un restaurateur standard passe createOrder (contrôle positif)", async () => {
		await expect(orderService.createOrder({ items: [] }, standardRestaurateur))
			.rejects.not.toMatchObject(b2bError);
	});
});

describe("Jour 89 — H. abonnement résilié/expiré", () => {
	const oid = new mongoose.Types.ObjectId();

	test("H1 la synchronsation remet b2bAccess à limited hors plan actif", async () => {
		const spy = jest.spyOn(User, "findByIdAndUpdate").mockResolvedValue({});
		try {
			await Subscription.syncUserFeatures({ status: "cancelled", user: oid, constructor: Subscription });
			expect(spy).toHaveBeenCalledWith(oid, {
				$set: { "subscriptionFeatures.b2bAccess": "limited" },
			});
		} finally {
			spy.mockRestore();
		}
	});

	test("H2 un plan standard actif garde medium", async () => {
		const spy = jest.spyOn(User, "findByIdAndUpdate").mockResolvedValue({});
		try {
			await Subscription.syncUserFeatures({ status: "active", planId: "standard", user: oid, constructor: Subscription });
			expect(spy).toHaveBeenCalledWith(oid, expect.objectContaining({
				$set: expect.objectContaining({ "subscriptionFeatures.b2bAccess": "medium" }),
			}));
		} finally {
			spy.mockRestore();
		}
	});

	test("H3 expiration en masse (updateMany) retire aussi l'accès B2B", async () => {
		const userIds = [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()];
		const findSpy = jest.spyOn(Subscription, "find").mockReturnValue({
			select: jest.fn().mockResolvedValue(userIds.map((user) => ({ user }))),
		});
		const subSpy = jest.spyOn(Subscription, "updateMany").mockResolvedValue({ modifiedCount: 2 });
		const userSpy = jest.spyOn(User, "updateMany").mockResolvedValue({ modifiedCount: 2 });
		try {
			const result = await Subscription.expireOverdue(new Date("2026-12-02T00:00:00Z"));
			expect(findSpy).toHaveBeenCalledWith(expect.objectContaining({ status: "active" }));
			expect(subSpy).toHaveBeenCalledWith(
				expect.objectContaining({ status: "active" }),
				{ $set: { status: "expired" } }
			);
			expect(userSpy).toHaveBeenCalledWith(
				{ _id: { $in: userIds } },
				{ $set: { "subscriptionFeatures.b2bAccess": "limited" } }
			);
			expect(result.modifiedCount).toBe(2);
		} finally {
			findSpy.mockRestore();
			subSpy.mockRestore();
			userSpy.mockRestore();
		}
	});
});
