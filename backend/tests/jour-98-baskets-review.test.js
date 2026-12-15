const mongoose = require("mongoose");
const svc = require("../services/supply/basketService");

const id = () => new mongoose.Types.ObjectId();
const producerA = id();
const producerB = id();
const pA = { _id: id(), producer: producerA, price: 500, unit: "kg", saleUnit: "kg", minimumOrderQuantity: 1 };
const pB = { _id: id(), producer: producerB, price: 300, unit: "kg", saleUnit: "kg", minimumOrderQuantity: 1 };

function models(basket) {
	const calls = { update: [], create: [] };
	return {
		calls,
		Product: { find: jest.fn(async (q) => [pA, pB].filter((p) => (q._id?.$in || []).map(String).includes(String(p._id)))) },
		Basket: {
			findOne: jest.fn(async (filter) => {
				if (!basket) return null;
				if (filter["creator.producer"] && String(filter["creator.producer"]) !== String(basket.creator.producer)) return null;
				if (filter["creator.kind"] && filter["creator.kind"] !== basket.creator.kind) return null;
				return basket;
			}),
			findOneAndUpdate: jest.fn(async (filter, update) => { calls.update.push({ filter, update }); return { ...basket, ...update.$set }; }),
			create: jest.fn(async (data) => { calls.create.push(data); return data; }),
			find: jest.fn(async () => []),
		},
	};
}

const published = (over = {}) => ({
	_id: id(), name: "Panier", price: 5000, rhythms: ["weekly"], status: "published", version: 2,
	creator: { kind: "producer", producer: producerA },
	lines: [{ product: pA._id, quantity: 2, unit: "kg", referencePrice: 500 }],
	...over,
});

test("H1 un panier publié ne peut pas passer à un prix nul", async () => {
	const m = models(published());
	await expect(svc.updateBasket({ actor: { kind: "producer", id: producerA }, basketId: published()._id, payload: { price: 0 }, models: m }))
		.rejects.toMatchObject({ statusCode: 400 });
});

test("H2 un panier publié ne peut pas être vidé de ses lignes", async () => {
	const b = published();
	const m = models(b);
	await expect(svc.updateBasket({ actor: { kind: "producer", id: producerA }, basketId: b._id, payload: { lines: [] }, models: m }))
		.rejects.toMatchObject({ statusCode: 400 });
});

test("H3 photo en javascript: refusée", async () => {
	const m = models(null);
	await expect(svc.createBasket({ actor: { kind: "producer", id: producerA }, payload: { name: "X", photo: "javascript:alert(1)", lines: [] }, models: m }))
		.rejects.toMatchObject({ statusCode: 400 });
});

test("H4 l'écriture est conditionnée au statut et à la version lus (pas d'écrasement concurrent)", async () => {
	const b = published();
	const m = models(b);
	await svc.updateBasket({ actor: { kind: "producer", id: producerA }, basketId: b._id, payload: { description: "nouvelle" }, models: m });
	expect(m.calls.update[0].filter).toMatchObject({ status: "published", version: 2 });
});

test("H5 un producteur ne lit pas un panier admin", async () => {
	const b = published({ creator: { kind: "admin", admin: id() } });
	const m = models(b);
	await expect(svc.getBasket({ actor: { kind: "producer", id: producerA }, basketId: b._id, models: m }))
		.rejects.toMatchObject({ statusCode: 404 });
});

test("H6 admin compose avec deux producteurs ; creator/status du payload ignorés", async () => {
	const m = models(null);
	const admin = id();
	await svc.createBasket({ actor: { kind: "admin", id: admin }, payload: { name: "Mix", price: 1, status: "published", creator: { kind: "producer", producer: producerB }, lines: [{ product: pA._id, quantity: 1 }, { product: pB._id, quantity: 1, referencePrice: 1 }] }, models: m });
	const data = m.calls.create[0];
	expect(data.status).toBe("draft");
	expect(data.creator).toEqual({ kind: "admin", admin });
	expect(data.lines[1].referencePrice).toBe(300);
});
