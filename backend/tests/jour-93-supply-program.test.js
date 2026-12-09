/**
 * Jour 93 — programme d'approvisionnement : SupplyProgram, SupplyProgramLine
 * et DeliveryOccurrence (modèles et helpers purs).
 *
 * Aucune connexion Mongo : documents en mémoire et validateSync()/validate()
 * seulement (le .env local pointe sur la base de production).
 */
const mongoose = require("mongoose");

const SupplyProgram = require("../models/SupplyProgram");
const SupplyProgramLine = require("../models/SupplyProgramLine");
const DeliveryOccurrence = require("../models/DeliveryOccurrence");
const {
	WEEKDAYS,
	SUPPLY_PROGRAM_RHYTHMS,
	SUPPLY_PROGRAM_STATUSES,
	OCCURRENCE_STATUSES,
	buildOccurrenceKey,
	normalizeOccurrenceDate,
	canonicalWeekdays,
} = require("../utils/supplyProgram");
const { SALE_UNITS } = require("../utils/productSaleUnit");
const fr = require("../locales/fr.json");
const en = require("../locales/en.json");

const oid = () => new mongoose.Types.ObjectId();

const validProgram = (extra = {}) =>
	new SupplyProgram({
		account: oid(),
		name: "Cuisine du jour",
		rhythm: "weekly",
		deliveryDays: ["monday", "thursday"],
		deliveryWindow: { start: "05:00", end: "08:00" },
		deliveryAddress: {
			street: "Rue 10",
			city: "Thiès",
			region: "Thiès",
		},
		...extra,
	});

const validLine = (extra = {}) =>
	new SupplyProgramLine({
		program: oid(),
		product: oid(),
		quantity: 2,
		unit: "kg",
		referencePrice: 1500,
		...extra,
	});

const validOccurrence = (extra = {}) =>
	new DeliveryOccurrence({
		program: oid(),
		date: new Date("2026-12-10T09:00:00Z"),
		...extra,
	});

describe("Jour 93 — A. modèle SupplyProgram", () => {
	test("A1 compte professionnel requis, référencé et indexé", () => {
		const path = SupplyProgram.schema.path("account");
		expect(path).toBeDefined();
		expect(path.instance).toBe("ObjectId");
		expect(path.options.ref).toBe("User");
		expect(path.isRequired).toBe(true);

		const errors = new SupplyProgram({}).validateSync().errors;
		expect(errors.account.message).toBe("validation.supply_program_account_required");

		const indexes = SupplyProgram.schema.indexes().map(([fields]) => fields);
		expect(indexes).toEqual(
			expect.arrayContaining([expect.objectContaining({ account: 1 })])
		);
	});

	test("A2 nom requis, nettoyé et borné à 120 caractères", () => {
		expect(validProgram().validateSync()).toBeUndefined();

		const missing = validProgram({ name: undefined }).validateSync().errors;
		expect(missing.name.message).toBe("validation.supply_program_name_required");

		const blank = validProgram({ name: "   " }).validateSync().errors;
		expect(blank.name).toBeDefined();

		const tooLong = validProgram({ name: "a".repeat(121) }).validateSync().errors;
		expect(tooLong.name.message).toBe("validation.supply_program_name_maxlength");

		const trimmed = validProgram({ name: "  Cuisine  " });
		expect(trimmed.name).toBe("Cuisine");
	});

	test("A3 rythmes connus, weekly par défaut, valeur inconnue refusée", () => {
		expect(SUPPLY_PROGRAM_RHYTHMS).toEqual([
			"daily",
			"weekly",
			"biweekly",
			"monthly",
		]);
		expect(SupplyProgram.schema.path("rhythm").enumValues).toEqual(
			SUPPLY_PROGRAM_RHYTHMS
		);
		expect(new SupplyProgram({}).rhythm).toBe("weekly");

		const errors = validProgram({ rhythm: "hourly" }).validateSync().errors;
		expect(errors.rhythm.message).toBe("validation.supply_program_rhythm_invalid");
	});

	test("A4 jours triés et dédoublonnés, au moins un jour pour weekly/biweekly", () => {
		expect(WEEKDAYS).toEqual([
			"monday",
			"tuesday",
			"wednesday",
			"thursday",
			"friday",
			"saturday",
			"sunday",
		]);

		const program = validProgram({
			deliveryDays: ["friday", "monday", "friday", "MONDAY"],
		});
		expect(program.validateSync()).toBeUndefined();
		expect(program.deliveryDays).toEqual(["monday", "friday"]);

		const empty = validProgram({ deliveryDays: [] }).validateSync().errors;
		expect(empty.deliveryDays.message).toBe(
			"validation.supply_program_days_required"
		);

		const biweeklyEmpty = validProgram({
			rhythm: "biweekly",
			deliveryDays: [],
		}).validateSync().errors;
		expect(biweeklyEmpty.deliveryDays.message).toBe(
			"validation.supply_program_days_required"
		);

		const daily = validProgram({ rhythm: "daily", deliveryDays: [] });
		expect(daily.validateSync()).toBeUndefined();

		const invalid = validProgram({ deliveryDays: ["lundi"] }).validateSync().errors;
		expect(invalid["deliveryDays.0"].message).toBe(
			"validation.supply_program_days_invalid"
		);
	});

	test("A5 monthly exige un jour du mois entre 1 et 28", () => {
		const missing = validProgram({
			rhythm: "monthly",
			deliveryDays: [],
		}).validateSync().errors;
		expect(missing.monthlyDay.message).toBe(
			"validation.supply_program_monthly_day_invalid"
		);

		for (const invalid of [0, 31, 30, 2.5, -1, "abc"]) {
			const errors = validProgram({
				rhythm: "monthly",
				monthlyDay: invalid,
			}).validateSync().errors;
			expect(errors.monthlyDay.message).toBe(
				"validation.supply_program_monthly_day_invalid"
			);
		}

		expect(
			validProgram({ rhythm: "monthly", monthlyDay: 15 }).validateSync()
		).toBeUndefined();
		// Ignoré pour les autres rythmes.
		expect(
			validProgram({ rhythm: "weekly", monthlyDay: 40 }).validateSync()
		).toBeUndefined();
	});

	test("A6 créneau requis, au format HH:MM et fin après début", () => {
		const empty = validProgram({ deliveryWindow: {} }).validateSync().errors;
		const windowKeys = Object.keys(empty).filter((key) =>
			key.startsWith("deliveryWindow")
		);
		expect(windowKeys.length).toBeGreaterThan(0);
		expect(
			windowKeys.every((key) =>
				empty[key].message.startsWith("validation.supply_program_window")
			)
		).toBe(true);

		const badFormat = validProgram({
			deliveryWindow: { start: "8:00", end: "11:00" },
		}).validateSync().errors;
		expect(badFormat["deliveryWindow.start"].message).toBe(
			"validation.supply_program_window_invalid"
		);

		const reversed = validProgram({
			deliveryWindow: { start: "09:00", end: "08:00" },
		}).validateSync().errors;
		expect(reversed.deliveryWindow.message).toBe(
			"validation.supply_program_window_order_invalid"
		);

		const same = validProgram({
			deliveryWindow: { start: "08:00", end: "08:00" },
		}).validateSync().errors;
		expect(same.deliveryWindow.message).toBe(
			"validation.supply_program_window_order_invalid"
		);
	});

	test("A7 adresse de livraison : adresse, rue, ville et région requises", () => {
		const missing = new SupplyProgram({ account: oid(), name: "X" })
			.validateSync().errors;
		expect(missing.deliveryAddress.message).toBe(
			"validation.supply_program_address_required"
		);

		const empty = validProgram({ deliveryAddress: {} }).validateSync().errors;
		expect(empty["deliveryAddress.street"].message).toBe(
			"validation.street_required"
		);
		expect(empty["deliveryAddress.city"].message).toBe(
			"validation.city_required"
		);
		expect(empty["deliveryAddress.region"].message).toBe(
			"validation.region_required"
		);

		const program = validProgram();
		expect(program.validateSync()).toBeUndefined();
		expect(program.deliveryAddress.country).toBe("Sénégal");
	});

	test("A8 statuts active/paused/cancelled, active par défaut", () => {
		expect(SupplyProgram.schema.path("status").enumValues).toEqual(
			SUPPLY_PROGRAM_STATUSES
		);
		expect(SUPPLY_PROGRAM_STATUSES).toEqual(["active", "paused", "cancelled"]);
		expect(new SupplyProgram({}).status).toBe("active");

		const errors = validProgram({ status: "archived" }).validateSync().errors;
		expect(errors.status.message).toBe("validation.supply_program_status_invalid");
	});
});

describe("Jour 93 — B. modèle SupplyProgramLine", () => {
	test("B1 programme et produit requis, référencés et indexés", () => {
		const line = validLine();
		expect(line.validateSync()).toBeUndefined();

		expect(SupplyProgramLine.schema.path("program").options.ref).toBe(
			"SupplyProgram"
		);
		expect(SupplyProgramLine.schema.path("product").options.ref).toBe("Product");

		const errors = new SupplyProgramLine({}).validateSync().errors;
		expect(errors.program.message).toBe(
			"validation.supply_program_line_program_required"
		);
		expect(errors.product.message).toBe(
			"validation.supply_program_line_product_required"
		);

		const indexes = SupplyProgramLine.schema.indexes().map(([fields]) => fields);
		expect(indexes).toEqual(
			expect.arrayContaining([expect.objectContaining({ program: 1, product: 1 })])
		);
	});

	test("B2 quantité strictement positive et finie", () => {
		for (const invalid of [0, -1, Number.NaN, Infinity]) {
			const errors = validLine({ quantity: invalid }).validateSync().errors;
			expect(errors.quantity.message).toBe(
				"validation.supply_program_line_quantity_invalid"
			);
		}

		const decimal = validLine({ quantity: 1.5 });
		expect(decimal.validateSync()).toBeUndefined();
	});

	test("B3 unité limitée au vocabulaire de vente normalisé", () => {
		expect(SupplyProgramLine.schema.path("unit").enumValues).toEqual(SALE_UNITS);

		for (const unit of SALE_UNITS) {
			expect(validLine({ unit }).validateSync()).toBeUndefined();
		}

		const errors = validLine({ unit: "caisse" }).validateSync().errors;
		expect(errors.unit.message).toBe("validation.supply_program_line_unit_invalid");
	});

	test("B4 prix de référence requis, fini et positif ou nul", () => {
		const missing = validLine({ referencePrice: undefined }).validateSync().errors;
		expect(missing.referencePrice.message).toBe(
			"validation.supply_program_line_price_required"
		);

		const negative = validLine({ referencePrice: -1 }).validateSync().errors;
		expect(negative.referencePrice.message).toBe("validation.price_negative");

		for (const invalid of [Infinity, "abc"]) {
			const errors = validLine({ referencePrice: invalid }).validateSync().errors;
			expect(errors.referencePrice.message).toBe(
				"validation.supply_program_line_price_invalid"
			);
		}

		expect(validLine({ referencePrice: 0 }).validateSync()).toBeUndefined();
	});

	test("B5 une seule ligne par produit dans un programme", () => {
		const uniqueIndex = SupplyProgramLine.schema
			.indexes()
			.find(([fields]) => fields.program === 1 && fields.product === 1);
		expect(uniqueIndex).toBeDefined();
		expect(uniqueIndex[1].unique).toBe(true);
	});
});

describe("Jour 93 — C. modèle DeliveryOccurrence", () => {
	test("C1 programme et date requis", () => {
		const errors = new DeliveryOccurrence({}).validateSync().errors;
		expect(errors.program.message).toBe(
			"validation.delivery_occurrence_program_required"
		);
		expect(errors.date.message).toBe(
			"validation.delivery_occurrence_date_required"
		);
		expect(DeliveryOccurrence.schema.path("program").options.ref).toBe(
			"SupplyProgram"
		);
	});

	test("C2 date normalisée à minuit UTC", () => {
		const occurrence = validOccurrence({
			date: new Date("2026-12-10T23:45:00Z"),
		});
		expect(occurrence.date.toISOString()).toBe("2026-12-10T00:00:00.000Z");

		const shifted = validOccurrence({
			date: new Date("2026-12-11T00:30:00+02:00"),
		});
		expect(shifted.date.toISOString()).toBe("2026-12-10T00:00:00.000Z");

		const invalid = validOccurrence({ date: "pas une date" }).validateSync().errors;
		expect(invalid.date.message).toBe(
			"validation.delivery_occurrence_date_required"
		);
	});

	test("C3 clé d'idempotence programme + date, requise et unique", () => {
		const program = oid();
		const occurrence = validOccurrence({
			program,
			date: new Date("2026-12-10T18:00:00Z"),
		});
		expect(occurrence.validateSync()).toBeUndefined();
		expect(occurrence.idempotencyKey).toBe(`${program}:2026-12-10`);

		const keyPath = DeliveryOccurrence.schema.path("idempotencyKey");
		expect(keyPath.isRequired).toBe(true);
		expect(keyPath.options.unique).toBe(true);

		const uniqueIndex = DeliveryOccurrence.schema
			.indexes()
			.find(([fields]) => fields.program === 1 && fields.date === 1);
		expect(uniqueIndex).toBeDefined();
		expect(uniqueIndex[1].unique).toBe(true);
	});

	test("C3b la clé suit une date ou un programme modifiés", async () => {
		const program = oid();
		const occurrence = validOccurrence({
			program,
			date: new Date("2026-12-10T09:00:00Z"),
		});
		occurrence.date = new Date("2026-12-12T09:00:00Z");
		await occurrence.validate();
		expect(occurrence.idempotencyKey).toBe(`${program}:2026-12-12`);

		const otherProgram = oid();
		occurrence.program = otherProgram;
		await occurrence.validate();
		expect(occurrence.idempotencyKey).toBe(`${otherProgram}:2026-12-12`);
	});

	test("C4 statuts d'occurrence, scheduled par défaut", () => {
		expect(DeliveryOccurrence.schema.path("status").enumValues).toEqual(
			OCCURRENCE_STATUSES
		);
		expect(OCCURRENCE_STATUSES).toEqual([
			"scheduled",
			"frozen",
			"delivered",
			"skipped",
			"cancelled",
		]);
		expect(new DeliveryOccurrence({}).status).toBe("scheduled");

		const errors = validOccurrence({ status: "lost" }).validateSync().errors;
		expect(errors.status.message).toBe(
			"validation.delivery_occurrence_status_invalid"
		);
	});

	test("C5 contenu figé : tableau vide par défaut, entrées validées", () => {
		const occurrence = validOccurrence();
		expect(occurrence.lines).toEqual([]);

		const invalid = validOccurrence({
			lines: [{ quantity: 0, unit: "caisse", referencePrice: -5 }],
		}).validateSync().errors;
		expect(invalid["lines.0.product"].message).toBe(
			"validation.supply_program_line_product_required"
		);
		expect(invalid["lines.0.quantity"].message).toBe(
			"validation.supply_program_line_quantity_invalid"
		);
		expect(invalid["lines.0.unit"].message).toBe(
			"validation.supply_program_line_unit_invalid"
		);
		expect(invalid["lines.0.referencePrice"].message).toBe(
			"validation.price_negative"
		);

		const nullLine = validOccurrence({ lines: [null] }).validateSync().errors;
		expect(nullLine.lines.message).toBe(
			"validation.supply_program_line_product_required"
		);

		const missingUnit = validOccurrence({
			lines: [{ product: oid(), quantity: 1, referencePrice: 100 }],
		}).validateSync().errors;
		expect(missingUnit["lines.0.unit"].message).toBe(
			"validation.supply_program_line_unit_invalid"
		);
	});

	test("C6 freeze copie le contenu, horodate et verrouille", () => {
		const occurrence = validOccurrence();
		expect(occurrence.canBeModified()).toBe(true);

		const at = new Date("2026-12-09T18:00:00Z");
		const lines = [
			{ product: oid(), quantity: 2, unit: "kg", referencePrice: 1500 },
		];
		occurrence.freeze(lines, at);

		expect(occurrence.lines).toHaveLength(1);
		expect(String(occurrence.lines[0].product)).toBe(String(lines[0].product));
		expect(occurrence.lines[0].quantity).toBe(2);
		expect(occurrence.lines[0].unit).toBe("kg");
		expect(occurrence.lines[0].referencePrice).toBe(1500);
		expect(occurrence.frozenAt).toEqual(at);
		expect(occurrence.status).toBe("frozen");
		expect(occurrence.canBeModified()).toBe(false);
		expect(occurrence.validateSync()).toBeUndefined();

		// Le tableau source est copié, pas référencé.
		lines[0].quantity = 99;
		expect(occurrence.lines[0].quantity).toBe(2);
	});

	test("C6b une occurrence annulée ou livrée n'est jamais regelée", () => {
		for (const status of ["cancelled", "delivered", "skipped", "frozen"]) {
			const occurrence = validOccurrence({ status });
			occurrence.freeze(
				[{ product: oid(), quantity: 1, unit: "kg", referencePrice: 100 }],
				new Date("2026-12-09T18:00:00Z")
			);
			expect(occurrence.lines).toEqual([]);
			expect(occurrence.frozenAt).toBeNull();
			expect(occurrence.status).toBe(status);
		}
	});

	test("C7 clé pure : stable, par programme et refus d'entrée invalide", () => {
		const program = oid();
		const morning = buildOccurrenceKey(program, new Date("2026-12-10T05:00:00Z"));
		const evening = buildOccurrenceKey(program, new Date("2026-12-10T21:30:00Z"));
		expect(morning).toBe(`${program}:2026-12-10`);
		expect(evening).toBe(morning);

		const other = buildOccurrenceKey(oid(), new Date("2026-12-10T05:00:00Z"));
		expect(other).not.toBe(morning);

		expect(() => buildOccurrenceKey(null, new Date())).toThrow(TypeError);
		expect(() => buildOccurrenceKey(program, "pas une date")).toThrow(TypeError);
		expect(normalizeOccurrenceDate("pas une date")).toBeNull();
		// Une date impossible n'est pas déplacée en silence au mois suivant.
		expect(normalizeOccurrenceDate("2026-02-31")).toBeNull();
		expect(() => buildOccurrenceKey(program, "2026-02-31")).toThrow(TypeError);
		expect(canonicalWeekdays(["sunday", "monday", "sunday"])).toEqual([
			"monday",
			"sunday",
		]);
	});
});

describe("Jour 93 — D. clés de validation bilingues", () => {
	const keys = [
		"supply_program_account_required",
		"supply_program_name_required",
		"supply_program_name_maxlength",
		"supply_program_rhythm_invalid",
		"supply_program_days_required",
		"supply_program_days_invalid",
		"supply_program_monthly_day_invalid",
		"supply_program_window_required",
		"supply_program_window_invalid",
		"supply_program_window_order_invalid",
		"supply_program_status_invalid",
		"supply_program_address_required",
		"supply_program_line_program_required",
		"supply_program_line_product_required",
		"supply_program_line_quantity_invalid",
		"supply_program_line_unit_invalid",
		"supply_program_line_price_required",
		"supply_program_line_price_invalid",
		"delivery_occurrence_program_required",
		"delivery_occurrence_date_required",
		"delivery_occurrence_status_invalid",
		"delivery_occurrence_key_required",
	];

	test("D1 chaque clé existe en fr et en", () => {
		for (const key of keys) {
			expect(fr.validation[key]).toEqual(expect.any(String));
			expect(en.validation[key]).toEqual(expect.any(String));
			expect(fr.validation[key].trim().length).toBeGreaterThan(0);
			expect(en.validation[key].trim().length).toBeGreaterThan(0);
		}
	});
});
