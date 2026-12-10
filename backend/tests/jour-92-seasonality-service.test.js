/**
 * Jour 92 — service de saisonnalité : résumé public, attache aux listes,
 * autorisation vendeur/admin et enregistrement (upsert).
 *
 * Aucune connexion Mongo : validateSync / jest.spyOn, jamais mongoose.connect.
 */
const mongoose = require("mongoose");
const Seasonality = require("../models/Seasonality");
const Product = require("../models/Product");
const AppError = require("../utils/appError");
const service = require("../services/product/seasonalityService");

const oid = () => new mongoose.Types.ObjectId();

describe("Jour 92 — A. résumé public", () => {
	test("A1 sans document : null", () => {
		expect(service.summarize(null)).toBeNull();
	});

	test("A2 pleine saison : mois en cours compté, pas de substitution", () => {
		const summary = service.summarize(
			{ status: "peak", availabilityMonths: [3, 4], substitutions: [] },
			4
		);
		expect(summary.availableNow).toBe(true);
		expect(summary.proposeSubstitution).toBe(false);
	});

	test("A3 toute l'année : disponible même sans liste de mois", () => {
		const summary = service.summarize(
			{ status: "year_round", availabilityMonths: [], substitutions: [] },
			1
		);
		expect(summary.availableNow).toBe(true);
	});

	test("A4 fin de saison avec substitution : alerte activée", () => {
		const substitute = oid();
		const summary = service.summarize(
			{
				status: "end_of_season",
				availabilityMonths: [5],
				substitutions: [{ product: substitute, priceDifference: 250 }],
			},
			5
		);
		expect(summary.availableNow).toBe(true);
		expect(summary.proposeSubstitution).toBe(true);
		expect(summary.substitutions[0].priceDifference).toBe(250);
	});

	test("A5 hors saison sans substitution : pas d'alerte", () => {
		const summary = service.summarize(
			{ status: "out_of_season", availabilityMonths: [], substitutions: [] },
			7
		);
		expect(summary.availableNow).toBe(false);
		expect(summary.proposeSubstitution).toBe(false);
	});

	test("A6 mois courant par défaut", () => {
		expect(service.currentMonth(new Date("2026-12-08T10:00:00Z"))).toBe(12);
	});
});

describe("Jour 92 — B. attache aux listes", () => {
	test("B1 attache le résumé du bon produit et null aux autres", async () => {
		const productA = oid();
		const productB = oid();
		const doc = {
			product: productA,
			status: "peak",
			availabilityMonths: [12],
			substitutions: [],
		};
		let projection = null;
		const spy = jest.spyOn(Seasonality, "find").mockReturnValue({
			select: (value) => {
				projection = value;
				return {
					populate: () => ({
						// Simule une projection inclusive Mongo : sans `product`,
						// le document ne porte pas sa clé d'association.
						lean: async () => (value.product ? [doc] : []),
					}),
				};
			},
		});

		const products = [
			{ _id: productA, name: "A" },
			{ _id: productB, name: "B" },
		];
		const result = await service.attachToProducts(products);
		spy.mockRestore();

		expect(projection.product).toBe(1);
		expect(result[0].seasonality.status).toBe("peak");
		expect(result[0].seasonality.availableNow).toBe(true);
		expect(result[1].seasonality).toBeNull();
	});

	test("B2 liste vide : renvoyée telle quelle, aucune requête", async () => {
		const spy = jest.spyOn(Seasonality, "find");
		const result = await service.attachToProducts([]);
		expect(result).toEqual([]);
		expect(spy).not.toHaveBeenCalled();
		spy.mockRestore();
	});
});

describe("Jour 92 — C. autorisation et enregistrement", () => {
	const productWithOwner = (ownerId) => ({
		_id: oid(),
		producer: ownerId,
		transformer: undefined,
		restaurateur: undefined,
	});

	test("C1 le vendeur propriétaire peut éditer", async () => {
		const ownerId = oid();
		const product = productWithOwner(ownerId);
		const spy = jest.spyOn(Product, "findById").mockReturnValue({
			select: async () => product,
		});
		await expect(
			service.assertCanEdit(product._id, { id: String(ownerId), userType: "producer" })
		).resolves.toBe(product);
		spy.mockRestore();
	});

	test("C2 un autre vendeur est refusé (403)", async () => {
		const product = productWithOwner(oid());
		const spy = jest.spyOn(Product, "findById").mockReturnValue({
			select: async () => product,
		});
		await expect(
			service.assertCanEdit(product._id, { id: String(oid()), userType: "producer" })
		).rejects.toMatchObject({ statusCode: 403, message: "product.forbidden" });
		spy.mockRestore();
	});

	test("C3 l'admin peut éditer et un produit inconnu renvoie 404", async () => {
		const product = productWithOwner(oid());
		const spy = jest.spyOn(Product, "findById").mockReturnValue({
			select: async () => product,
		});
		await expect(
			service.assertCanEdit(product._id, { role: "admin" })
		).resolves.toBe(product);
		spy.mockRestore();

		const missing = jest.spyOn(Product, "findById").mockReturnValue({
			select: async () => null,
		});
		await expect(service.assertCanEdit(oid(), { role: "admin" })).rejects.toMatchObject({
			statusCode: 404,
			message: "product.not_found",
		});
		missing.mockRestore();
	});

	test("C4 upsert : enregistre le statut, les mois et les substitutions", async () => {
		const ownerId = oid();
		const productId = oid();
		const productSpy = jest.spyOn(Product, "findById").mockReturnValue({
			select: async () => productWithOwner(ownerId),
		});
		const upsertSpy = jest.spyOn(Seasonality, "findOneAndUpdate").mockReturnValue({
			populate: () => ({
				lean: async () => ({
					product: productId,
					status: "end_of_season",
					availabilityMonths: [11, 12],
					substitutions: [{ product: oid(), priceDifference: 100 }],
				}),
			}),
		});
		// Audit 10/12 : le substitut doit être en vente sur le marché.
		const countSpy = jest.spyOn(Product, "countDocuments").mockResolvedValue(1);

		const result = await service.upsertSeasonality(
			productId,
			{
				status: "end_of_season",
				availabilityMonths: [12, 11],
				substitutions: [{ product: oid(), priceDifference: 100 }],
			},
			{ id: String(ownerId), userType: "producer" }
		);

		expect(upsertSpy).toHaveBeenCalledWith(
			{ product: productId },
			expect.objectContaining({
				$set: expect.objectContaining({ status: "end_of_season", availabilityMonths: [12, 11] }),
				$setOnInsert: { product: productId },
			}),
			expect.objectContaining({ upsert: true, runValidators: true })
		);
		expect(result.status).toBe("end_of_season");
		expect(result.proposeSubstitution).toBe(true);
		productSpy.mockRestore();
		upsertSpy.mockRestore();
		countSpy.mockRestore();
	});

	test("C6 l'API refuse le produit comme substitution de lui-même", async () => {
		const ownerId = oid();
		const productId = oid();
		const productSpy = jest.spyOn(Product, "findById").mockReturnValue({
			select: async () => productWithOwner(ownerId),
		});
		const upsertSpy = jest.spyOn(Seasonality, "findOneAndUpdate");

		await expect(
			service.upsertSeasonality(
				productId,
				{
					status: "peak",
					availabilityMonths: [1],
					substitutions: [{ product: productId, priceDifference: 0 }],
				},
				{ id: String(ownerId), userType: "producer" }
			)
		).rejects.toMatchObject({
			statusCode: 400,
			message: "validation.substitution_self_invalid",
		});
		expect(upsertSpy).not.toHaveBeenCalled();
		productSpy.mockRestore();
		upsertSpy.mockRestore();
	});

	test("C5 aucune connexion Mongo ouverte", () => {
		expect(mongoose.connection.readyState).toBe(0);
	});
});
