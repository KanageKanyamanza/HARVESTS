const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const cron = require("node-cron");
const express = require("express");
const request = require("supertest");

// Chaîne réelle des routes restaurateur : `protect` est simulé (injection de
// l'utilisateur par en-tête) et les contrôleurs renvoient 200, pour prouver que
// le garde B2B est bien dans la chaîne Express de /me/orders, pas seulement
// dans le source.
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

jest.mock("../controllers/restaurateur", () => {
	const ok = (req, res) => res.status(200).json({ ok: true });
	return new Proxy(
		{},
		{
			get: (target, prop) => {
				if (prop === "__esModule") return false;
				if (!target[prop]) target[prop] = ok;
				return target[prop];
			},
		}
	);
});

const Subscription = require("../models/Subscription");
const User = require("../models/User");
const restaurateurRoutes = require("../routes/restaurateurRoutes");
const subscriptionController = require("../controllers/subscriptionController");
const errorHandler = require("../middleware/errorHandler");
const {
	SUBSCRIPTION_EXPIRY_CRON,
	runSubscriptionExpiry,
	startSubscriptionExpiryService,
} = require("../services/subscriptionExpiryService");

describe("Jour 89 (audit) — expiration effective de l'accès B2B", () => {
	const oid = new mongoose.Types.ObjectId();

	test("I1 un abonnement encore actif mais échu retire l'accès B2B", async () => {
		const spy = jest.spyOn(User, "findByIdAndUpdate").mockResolvedValue({});
		try {
			await Subscription.syncUserFeatures({
				status: "active",
				planId: "standard",
				endDate: new Date("2020-01-01T00:00:00Z"),
				user: oid,
				constructor: Subscription,
			});
			expect(spy).toHaveBeenCalledWith(oid, {
				$set: { "subscriptionFeatures.b2bAccess": "limited" },
			});
		} finally {
			spy.mockRestore();
		}
	});

	test("I2 un abonnement actif non échu conserve le niveau du plan", async () => {
		const spy = jest.spyOn(User, "findByIdAndUpdate").mockResolvedValue({});
		try {
			await Subscription.syncUserFeatures({
				status: "active",
				planId: "standard",
				endDate: new Date(Date.now() + 24 * 60 * 60 * 1000),
				user: oid,
				constructor: Subscription,
			});
			expect(spy).toHaveBeenCalledWith(
				oid,
				expect.objectContaining({
					$set: expect.objectContaining({ "subscriptionFeatures.b2bAccess": "medium" }),
				})
			);
		} finally {
			spy.mockRestore();
		}
	});

	test("I3 runSubscriptionExpiry délègue à Subscription.expireOverdue", async () => {
		const spy = jest
			.spyOn(Subscription, "expireOverdue")
			.mockResolvedValue({ modifiedCount: 1 });
		const now = new Date("2026-12-03T00:05:00Z");
		try {
			await expect(runSubscriptionExpiry(now)).resolves.toEqual({ modifiedCount: 1 });
			expect(spy).toHaveBeenCalledWith(now);
		} finally {
			spy.mockRestore();
		}
	});

	test("I4 le job peut être désactivé par variable d'environnement", () => {
		const scheduleSpy = jest.spyOn(cron, "schedule");
		const previous = process.env.SUBSCRIPTION_EXPIRY_JOB_DISABLED;
		process.env.SUBSCRIPTION_EXPIRY_JOB_DISABLED = "true";
		try {
			expect(startSubscriptionExpiryService()).toBeNull();
			expect(scheduleSpy).not.toHaveBeenCalled();
		} finally {
			if (previous === undefined) {
				delete process.env.SUBSCRIPTION_EXPIRY_JOB_DISABLED;
			} else {
				process.env.SUBSCRIPTION_EXPIRY_JOB_DISABLED = previous;
			}
			scheduleSpy.mockRestore();
		}
	});

	test("I5 le job planifie bien l'expression horaire et s'exécute", async () => {
		const expectedCron = "5 * * * *";
		expect(SUBSCRIPTION_EXPIRY_CRON).toBe(expectedCron);
		expect(cron.validate(expectedCron)).toBe(true);

		const task = { stop: jest.fn() };
		const scheduleSpy = jest.spyOn(cron, "schedule").mockReturnValue(task);
		const expirySpy = jest
			.spyOn(Subscription, "expireOverdue")
			.mockResolvedValue({ modifiedCount: 1 });
		const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
		const previous = process.env.SUBSCRIPTION_EXPIRY_JOB_DISABLED;
		delete process.env.SUBSCRIPTION_EXPIRY_JOB_DISABLED;
		try {
			expect(startSubscriptionExpiryService()).toBe(task);
			expect(scheduleSpy).toHaveBeenCalledWith(
				expectedCron,
				expect.any(Function)
			);

			// Rattrapage au démarrage (fire-and-forget).
			await Promise.resolve();
			expect(expirySpy).toHaveBeenCalledTimes(1);

			// Puis le callback planifié.
			const callback = scheduleSpy.mock.calls[0][1];
			await callback();
			expect(expirySpy).toHaveBeenCalledTimes(2);

			// Une erreur est journalisée, le job reste vivant.
			expirySpy.mockRejectedValueOnce(new Error("base indisponible"));
			await callback();
			expect(errorSpy).toHaveBeenCalled();
		} finally {
			if (previous === undefined) {
				delete process.env.SUBSCRIPTION_EXPIRY_JOB_DISABLED;
			} else {
				process.env.SUBSCRIPTION_EXPIRY_JOB_DISABLED = previous;
			}
			scheduleSpy.mockRestore();
			expirySpy.mockRestore();
			errorSpy.mockRestore();
		}
	});

	test("I6 le serveur démarre le job après la connexion à la base", () => {
		const source = fs.readFileSync(
			path.join(__dirname, "../server.js"),
			"utf8"
		);
		expect(source).toMatch(/require\(["']\.\/services\/subscriptionExpiryService["']\)/);
		expect(source).toMatch(/startSubscriptionExpiryService\(\)/);
	});

	const buildRestaurateurApp = () => {
		const app = express();
		app.use(express.json());
		app.use((req, res, next) => {
			req.t = (key) => key;
			req.language = "fr";
			next();
		});
		app.use("/api/v1/restaurateurs", restaurateurRoutes);
		app.use((err, req, res, next) =>
			errorHandler(err, req, res, next)
		);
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

	test("I7 POST /restaurateurs/me/orders refuse un restaurateur gratuit", async () => {
		const response = await request(buildRestaurateurApp())
			.post("/api/v1/restaurateurs/me/orders")
			.set(asUser(limitedRestaurateur))
			.send({ items: [] });
		expect(response.status).toBe(403);
		expect(response.body.message).toBe(
			require("../locales/fr.json").auth.b2b_access_required
		);
	});

	test("I8 POST /restaurateurs/me/orders laisse passer un plan standard", async () => {
		const response = await request(buildRestaurateurApp())
			.post("/api/v1/restaurateurs/me/orders")
			.set(asUser(standardRestaurateur))
			.send({ items: [] });
		expect(response.status).toBe(200);
	});
});

describe("Jour 89 (audit) — renouvellement d'abonnement", () => {
	const DAY = 24 * 60 * 60 * 1000;
	const subscription = (overrides = {}) =>
		new Subscription({
			billingPeriod: "monthly",
			autoRenew: true,
			status: "active",
			...overrides,
		});

	test("J1 un renouvellement après échéance repart de maintenant, pas du passé", () => {
		const now = Date.now();
		const sub = subscription({
			startDate: new Date(now - 60 * DAY),
			endDate: new Date(now - 30 * DAY),
		});
		const endDate = sub.calculateEndDate();
		expect(endDate.getTime()).toBeGreaterThan(now + 20 * DAY);
	});

	test("J2 un renouvellement anticipé prolonge la fin courante", () => {
		const now = Date.now();
		const currentEnd = new Date(now + 10 * DAY);
		const sub = subscription({
			startDate: new Date(now - 20 * DAY),
			endDate: currentEnd,
		});
		// Le contrôleur passe explicitement la fin courante (prolongation).
		const endDate = sub.calculateEndDate(currentEnd);
		expect(endDate.getTime()).toBeGreaterThan(
			currentEnd.getTime() + 25 * DAY
		);
	});

	test("J4 une activation repart du startDate, pas d'une fin provisoire", () => {
		const now = Date.now();
		const sub = subscription({
			startDate: new Date(now),
			// Fin provisoire posée à la création d'un abonnement en attente.
			endDate: new Date(now + 5 * DAY),
		});
		const endDate = sub.calculateEndDate();
		expect(endDate.getTime()).toBeGreaterThan(now + 25 * DAY);
		expect(endDate.getTime()).toBeLessThan(now + 40 * DAY);
	});

	test("J3 la prochaine facturation ne reste pas dans le passé", () => {
		const now = Date.now();
		const sub = subscription({ startDate: new Date(now - 60 * DAY) });
		const nextBilling = sub.calculateNextBillingDate();
		expect(nextBilling.getTime()).toBeGreaterThan(now + 20 * DAY);
	});

	const renew = async (doc) => {
		doc.save = jest.fn().mockResolvedValue(doc);
		const spy = jest
			.spyOn(Subscription, "findById")
			.mockResolvedValue(doc);
		const res = { success: jest.fn() };
		let nextError;
		try {
			// `catchAsync` ne renvoie pas la promesse interne : on laisse la
			// boucle d'événements terminer le travail avant d'assertir.
			subscriptionController.renewSubscription(
				{ params: { id: String(doc._id) } },
				res,
				(error) => {
					nextError = error;
				}
			);
			await new Promise((resolve) => setImmediate(resolve));
			if (nextError) throw nextError;
			expect(res.success).toHaveBeenCalled();
		} finally {
			spy.mockRestore();
		}
	};

	test("J5 renewSubscription prolonge une période encore en cours", async () => {
		const now = Date.now();
		const currentEnd = new Date(now + 10 * DAY);
		const doc = subscription({
			startDate: new Date(now - 20 * DAY),
			endDate: currentEnd,
		});
		await renew(doc);
		expect(doc.endDate.getTime()).toBeGreaterThan(
			currentEnd.getTime() + 25 * DAY
		);
	});

	test("J6 renewSubscription après échéance repart de maintenant", async () => {
		const now = Date.now();
		const doc = subscription({
			startDate: new Date(now - 60 * DAY),
			endDate: new Date(now - 30 * DAY),
		});
		await renew(doc);
		expect(doc.endDate.getTime()).toBeGreaterThan(now + 20 * DAY);
		expect(doc.endDate.getTime()).toBeLessThan(now + 40 * DAY);
	});
});
