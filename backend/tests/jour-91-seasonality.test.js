/**
 * Jour 91 — calendrier saisonnier : Seasonality (mois de disponibilité,
 * état de saison) et table des substitutions (produit proposé, écart de prix).
 *
 * Aucune connexion Mongo : documents en mémoire et validateSync() seulement
 * (le .env local pointe sur la base de production).
 */
const mongoose = require("mongoose");

const Seasonality = require("../models/Seasonality");
const fr = require("../locales/fr.json");
const en = require("../locales/en.json");

const oid = () => new mongoose.Types.ObjectId();

const validSeasonality = (extra = {}) =>
	new Seasonality({
		product: oid(),
		availabilityMonths: [3, 4, 5],
		status: "peak",
		...extra,
	});

describe("Jour 91 — A. modèle Seasonality", () => {
	test("A1 un seul calendrier par produit, référencé et obligatoire", () => {
		const path = Seasonality.schema.path("product");
		expect(path).toBeDefined();
		expect(path.instance).toBe("ObjectId");
		expect(path.options.ref).toBe("Product");
		expect(path.isRequired).toBe(true);
		expect(path.options.unique).toBe(true);

		const indexes = Seasonality.schema.indexes().map(([fields]) => fields);
		expect(indexes).toEqual(expect.arrayContaining([expect.objectContaining({ product: 1 })]));
	});

	test("A2 produits absents : la validation échoue avec la clé i18n", () => {
		const errors = new Seasonality({}).validateSync().errors;
		expect(errors.product).toBeDefined();
		expect(errors.product.message).toBe("validation.seasonality_product_required");
	});

	test("A3 les mois sont des entiers de 1 à 12", () => {
		expect(validSeasonality().validateSync()).toBeUndefined();

		for (const invalid of [0, 13, -1, 2.5]) {
			const errors = validSeasonality({ availabilityMonths: [invalid] }).validateSync().errors;
			expect(errors.availabilityMonths).toBeDefined();
			expect(errors.availabilityMonths.message).toBe(
				"validation.availability_months_invalid"
			);
			expect(errors["availabilityMonths.0"].message).toBe(
				"validation.availability_month_invalid"
			);
		}
	});

	test("A4 les mois sont triés et dédoublonnés avant validation", () => {
		const seasonality = validSeasonality({ availabilityMonths: [11, 3, 3, 1] });
		expect(seasonality.validateSync()).toBeUndefined();
		expect(seasonality.availabilityMonths).toEqual([1, 3, 11]);
	});

	test("A5 un calendrier vide reste valide (hors saison, toute l'année)", () => {
		const seasonality = validSeasonality({
			availabilityMonths: [],
			status: "out_of_season",
		});
		expect(seasonality.validateSync()).toBeUndefined();
		expect(seasonality.availabilityMonths).toEqual([]);
	});

	test("A6 états de saison : enum complète et hors saison par défaut", () => {
		const status = Seasonality.schema.path("status");
		expect(status.enumValues).toEqual([
			"peak",
			"year_round",
			"end_of_season",
			"out_of_season",
		]);
		expect(new Seasonality().status).toBe("out_of_season");

		const errors = validSeasonality({ status: "in_season" }).validateSync().errors;
		expect(errors.status).toBeDefined();
		expect(errors.status.message).toBe("validation.seasonality_status_invalid");
	});

	test("A7 isAvailableInMonth respecte les mois et « toute l'année »", () => {
		const peak = validSeasonality({ availabilityMonths: [3, 4], status: "peak" });
		expect(peak.isAvailableInMonth(3)).toBe(true);
		expect(peak.isAvailableInMonth(4)).toBe(true);
		expect(peak.isAvailableInMonth(12)).toBe(false);

		const yearRound = validSeasonality({ availabilityMonths: [], status: "year_round" });
		expect(yearRound.isAvailableInMonth(1)).toBe(true);
		expect(yearRound.isAvailableInMonth(12)).toBe(true);
		// Un mois hors 1-12 n'est jamais « disponible », même toute l'année.
		expect(yearRound.isAvailableInMonth(0)).toBe(false);
		expect(yearRound.isAvailableInMonth(13)).toBe(false);
		expect(yearRound.isAvailableInMonth("x")).toBe(false);
	});

	test("A8 horodatage actif", () => {
		expect(Seasonality.schema.options.timestamps).toBe(true);
	});

	test("A9 availabilityMonths null est normalisé en tableau vide", () => {
		const seasonality = validSeasonality({ availabilityMonths: null });
		expect(seasonality.validateSync()).toBeUndefined();
		expect(seasonality.availabilityMonths).toEqual([]);
	});
});

describe("Jour 91 — B. table des substitutions", () => {
	test("B1 le produit proposé est référencé et obligatoire", () => {
		const path = Seasonality.schema.path("substitutions");
		expect(path).toBeDefined();
		const subSchema = path.schema || Seasonality.substitutionSchema;
		const product = subSchema.path("product");
		expect(product.options.ref).toBe("Product");
		expect(product.isRequired).toBe(true);
	});

	test("B2 écart de prix : entier en FCFA, 0 par défaut, négatif accepté", () => {
		const seasonality = validSeasonality({
			substitutions: [{ product: oid() }],
		});
		expect(seasonality.validateSync()).toBeUndefined();
		expect(seasonality.substitutions[0].priceDifference).toBe(0);

		const cheaper = validSeasonality({
			substitutions: [{ product: oid(), priceDifference: -250 }],
		});
		expect(cheaper.validateSync()).toBeUndefined();
		expect(cheaper.substitutions[0].priceDifference).toBe(-250);

		const invalid = validSeasonality({
			substitutions: [{ product: oid(), priceDifference: 12.5 }],
		});
		const errors = invalid.validateSync().errors;
		expect(errors["substitutions.0.priceDifference"]).toBeDefined();
		expect(errors["substitutions.0.priceDifference"].message).toBe(
			"validation.price_difference_invalid"
		);
	});

	test("B3 un produit ne peut pas se substituer à lui-même", () => {
		const product = oid();
		const seasonality = new Seasonality({
			product,
			availabilityMonths: [1],
			status: "peak",
			substitutions: [{ product, priceDifference: 0 }],
		});
		const errors = seasonality.validateSync().errors;
		expect(errors.substitutions).toBeDefined();
		expect(errors.substitutions.message).toBe("validation.substitution_self_invalid");
	});

	test("B4 un même produit de substitution ne peut apparaître deux fois", () => {
		const substitute = oid();
		const seasonality = validSeasonality({
			substitutions: [
				{ product: substitute, priceDifference: 100 },
				{ product: substitute, priceDifference: 200 },
			],
		});
		const errors = seasonality.validateSync().errors;
		expect(errors.substitutions).toBeDefined();
		expect(errors.substitutions.message).toBe("validation.substitution_duplicate");
	});

	test("B6 une ligne nulle ou sans produit est refusée", () => {
		const nullLine = validSeasonality({ substitutions: [null] });
		const nullErrors = nullLine.validateSync().errors;
		expect(nullErrors.substitutions).toBeDefined();
		expect(nullErrors.substitutions.message).toBe(
			"validation.substitution_product_required"
		);

		const emptyLine = validSeasonality({ substitutions: [{}] });
		const emptyErrors = emptyLine.validateSync().errors;
		expect(emptyErrors.substitutions).toBeDefined();
		expect(emptyErrors.substitutions.message).toBe(
			"validation.substitution_product_required"
		);
	});

	test("B5 substitution valide acceptée et index de recherche inversée", () => {
		const seasonality = validSeasonality({
			substitutions: [
				{ product: oid(), priceDifference: 150 },
				{ product: oid(), priceDifference: -100 },
			],
		});
		expect(seasonality.validateSync()).toBeUndefined();
		expect(seasonality.substitutions).toHaveLength(2);

		const indexes = Seasonality.schema.indexes().map(([fields]) => fields);
		expect(indexes).toEqual(
			expect.arrayContaining([expect.objectContaining({ "substitutions.product": 1 })])
		);
	});
});

describe("Jour 91 — C. i18n et isolation", () => {
	test("C1 les clés ajoutées existent en français et en anglais", () => {
		for (const key of [
			"seasonality_product_required",
			"availability_month_invalid",
			"availability_months_invalid",
			"seasonality_status_invalid",
			"substitution_product_required",
			"price_difference_invalid",
			"substitution_self_invalid",
			"substitution_duplicate",
		]) {
			expect(typeof fr.validation[key]).toBe("string");
			expect(typeof en.validation[key]).toBe("string");
		}
		expect(Object.keys(fr.validation).sort()).toEqual(Object.keys(en.validation).sort());
	});

	test("C2 aucune connexion Mongo ouverte", () => {
		expect(mongoose.connection.readyState).toBe(0);
	});
});
