/**
 * Jour 87 — dettes bloquantes avant le bloc B2B.
 *
 * Aucune connexion Mongo : documents en mémoire, validateSync() et spies sur
 * mongoose.model (le .env local pointe sur la base de production).
 */
const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");

const ROOT = path.resolve(__dirname, "../..");
const Order = require("../models/Order");
const Transporter = require("../models/Transporter");

const oid = () => new mongoose.Types.ObjectId();

const makeOrder = (extra = {}) =>
	new Order({
		buyer: oid(),
		orderNumber: "J87TEST",
		subtotal: 10000,
		total: 0,
		payment: { method: "cash", amount: 0, currency: "XAF" },
		...extra,
	});

const runPreSave = (doc) =>
	new Promise((resolve, reject) => {
		Order.schema.s.hooks.execPre("save", doc, (err) =>
			err ? reject(err) : resolve()
		);
	});

describe("Jour 87 — A. Order.deliveryFee déclaré dans le schéma", () => {
	test("A1 le chemin existe, avec défaut 0 et plancher à 0", () => {
		const pathDef = Order.schema.path("deliveryFee");
		expect(pathDef).toBeDefined();
		expect(pathDef.instance).toBe("Number");
		expect(pathDef.defaultValue).toBe(0);
		expect(makeOrder().deliveryFee).toBe(0);
	});

	test("A2 la valeur est conservée par Mongoose (mode strict)", () => {
		expect(makeOrder({ deliveryFee: 1500 }).toObject().deliveryFee).toBe(1500);
	});

	test("A3 le hook pre-save calcule un total numérique avec les frais", async () => {
		const order = makeOrder({
			subtotal: 10000,
			deliveryFee: 1500,
			taxes: 360,
			discount: 500,
			couponDiscount: 500,
		});
		await runPreSave(order);
		expect(order.deliveryFee).toBe(1500);
		expect(order.total).toBe(10860);
	});

	test("A4 sans frais, le total reste cohérent", async () => {
		const order = makeOrder({ subtotal: 10000 });
		await runPreSave(order);
		expect(order.total).toBe(10000);
	});

	test("A5 un deliveryFee négatif est rejeté à la validation", () => {
		const order = makeOrder({ deliveryFee: -1, total: 9999 });
		expect(order.validateSync()).toBeDefined();
		expect(order.validateSync().errors.deliveryFee).toBeDefined();
	});

	test("A6 aucune connexion Mongo ouverte", () => {
		makeOrder();
		expect(mongoose.connection.readyState).toBe(0);
	});
});

describe("Jour 87 — B. Transporter.updatePerformanceStats", () => {
	const makeTransporterContext = () => ({
		_id: oid(),
		saves: 0,
		performanceStats: { damageClaims: 3, fuelEfficiency: 4.5 },
		async save() {
			this.saves += 1;
		},
	});

	const invoke = (ctx) =>
		Transporter.prototype.updatePerformanceStats.call(ctx);

	test("B1 la source est Order, jamais le modèle inexistant Delivery", async () => {
		const aggregate = jest.fn().mockResolvedValue([]);
		const model = jest
			.spyOn(mongoose, "model")
			.mockImplementation((name) => {
				if (name === "Order") return { aggregate };
				throw new Error(`Modèle inattendu : ${name}`);
			});
		try {
			await invoke(makeTransporterContext());
			expect(model).toHaveBeenCalledWith("Order");
			expect(aggregate).toHaveBeenCalledTimes(1);
		} finally {
			model.mockRestore();
		}
	});

	test("B2 l'agrégat filtre les livraisons du transporteur au statut delivered", async () => {
		let pipeline;
		const aggregate = jest.fn((p) => {
			pipeline = p;
			return Promise.resolve([]);
		});
		const model = jest
			.spyOn(mongoose, "model")
			.mockReturnValue({ aggregate });
		try {
			await invoke(makeTransporterContext());
		} finally {
			model.mockRestore();
		}
		expect(JSON.stringify(pipeline)).toContain("delivery.transporter");
		expect(JSON.stringify(pipeline)).toContain("delivered");
		expect(JSON.stringify(pipeline)).toContain("estimatedDeliveryDate");
		expect(JSON.stringify(pipeline)).toContain("actualDeliveryDate");
	});

	test("B3 met à jour les seuls champs réels de performanceStats", async () => {
		const ctx = makeTransporterContext();
		const aggregate = jest.fn().mockResolvedValue([
			{
				_id: null,
				totalDeliveries: 8,
				onTimeDeliveries: 6,
			},
		]);
		const model = jest
			.spyOn(mongoose, "model")
			.mockReturnValue({ aggregate });
		try {
			await invoke(ctx);
		} finally {
			model.mockRestore();
		}
		expect(ctx.performanceStats).toEqual({
			damageClaims: 3,
			fuelEfficiency: 4.5,
			totalDeliveries: 8,
			onTimeDeliveryRate: 75,
		});
		expect(ctx.saves).toBe(1);
	});

	test("B4 sans aucune livraison, pas de division par zéro", async () => {
		const ctx = makeTransporterContext();
		const model = jest
			.spyOn(mongoose, "model")
			.mockReturnValue({ aggregate: jest.fn().mockResolvedValue([]) });
		try {
			await invoke(ctx);
		} finally {
			model.mockRestore();
		}
		expect(ctx.performanceStats.totalDeliveries).toBe(0);
		expect(ctx.performanceStats.onTimeDeliveryRate).toBe(0);
		expect(ctx.performanceStats.damageClaims).toBe(3);
		expect(ctx.performanceStats.fuelEfficiency).toBe(4.5);
	});

	test("B5 aucune connexion Mongo ouverte", () => {
		expect(mongoose.connection.readyState).toBe(0);
	});
});

describe("Jour 87 — C. service d'abonnements consommateur fantôme retiré", () => {
	test("C1 le service n'existe plus", () => {
		expect(
			fs.existsSync(
				path.join(ROOT, "backend/services/consumer/consumerSubscriptionService.js")
			)
		).toBe(false);
	});

	test("C2 les routes et exports associés n'existent plus", () => {
		const routes = fs.readFileSync(
			path.join(ROOT, "backend/routes/consumerRoutes.js"),
			"utf8"
		);
		const index = fs.readFileSync(
			path.join(ROOT, "backend/controllers/consumer/index.js"),
			"utf8"
		);
		expect(routes).not.toContain("/me/subscriptions");
		expect(index).not.toContain("consumerSubscriptionController");
		expect(index).not.toContain("pauseSubscription");
	});

	test("C3 le service frontend mort est retiré", () => {
		const service = fs.readFileSync(
			path.join(ROOT, "frontend/src/services/consumerService.js"),
			"utf8"
		);
		expect(service).not.toContain("/consumers/me/subscriptions");
	});
});

describe("Jour 87 — D. documentation des gros fichiers frontend", () => {
	const file = path.join(ROOT, "docs/FRONTEND_LARGE_FILES.md");
	const content = fs.readFileSync(file, "utf8");

	test("D1 plus aucune référence aux fichiers supprimés", () => {
		expect(content).not.toContain("AddOrder.jsx");
		expect(content).not.toContain("SuppliersList.jsx");
	});

	test("D2 chaque ligne du tableau pointe un fichier existant au bon nombre de lignes", () => {
		const rows = [...content.matchAll(/^\| \*\*(\d+)\*\* \| `([^`]+)`/gm)];
		expect(rows.length).toBeGreaterThan(0);
		for (const [, lines, rel] of rows) {
			const target = path.join(ROOT, "frontend", rel);
			expect(fs.existsSync(target)).toBe(true);
			const count = fs.readFileSync(target, "utf8").split(/\r?\n/).length - 1;
			expect(count).toBe(Number(lines));
		}
	});
});
