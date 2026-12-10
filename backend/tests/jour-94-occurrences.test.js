/**
 * Jour 94 — génération des occurrences, gel au cut-off de 18 h, rappel à 16 h
 * et worker planifié (verrou + journal).
 *
 * Aucune connexion Mongo : helpers purs, documents en mémoire et jest.spyOn
 * sur les méthodes de modèles (le .env local pointe sur la production).
 */
const mongoose = require("mongoose");

const {
	CUT_OFF_HOUR,
	REMINDER_HOUR,
	DEFAULT_HORIZON_DAYS,
	MAX_GENERATION_DAYS,
	startOfUTCDay,
	addDays,
	toDateKey,
	occurrenceDatesBetween,
	cutoffTimeForDate,
	reminderTimeForDate,
	isCutoffReached,
	isReminderDue,
	buildOccurrenceKey,
	canonicalWeekdays,
} = require("../utils/supplyProgram");
const DeliveryOccurrence = require("../models/DeliveryOccurrence");
const SupplyProgram = require("../models/SupplyProgram");
const SupplyWorkerLock = require("../models/SupplyWorkerLock");
const SupplyWorkerRun = require("../models/SupplyWorkerRun");
const Notification = require("../models/Notification");
const {
	generateOccurrences,
	freezeDueOccurrences,
	sendDueReminders,
	createDeliveryReminder,
} = require("../services/supply/occurrenceService");
const {
	SUPPLY_WORKER_CRON,
	LOCK_KEY,
	runSupplyOccurrenceJob,
	startSupplyWorker,
} = require("../services/supply/supplyWorkerService");
const { CATALOG } = require("../utils/notificationI18n");
const fr = require("../locales/fr.json");
const en = require("../locales/en.json");

const oid = () => new mongoose.Types.ObjectId();
const at = (value) => new Date(value);
const dateKeys = (dates) => dates.map(toDateKey);

const programFixture = (extra = {}) => ({
	_id: oid(),
	name: "Cuisine du jour",
	rhythm: "weekly",
	deliveryDays: ["monday", "thursday", "friday", "saturday", "sunday"],
	createdAt: at("2026-12-07T10:00:00Z"),
	...extra,
});

const modelsFor = ({ programs = [], lines = [], occurrences = [], bulkWrite } = {}) => ({
	SupplyProgram: { find: jest.fn().mockResolvedValue(programs) },
	SupplyProgramLine: { find: jest.fn().mockResolvedValue(lines) },
	DeliveryOccurrence: {
		bulkWrite: jest.fn().mockImplementation((ops) => Promise.resolve(
			bulkWrite || { upsertedCount: ops.length, matchedCount: 0 }
		)),
		find: jest.fn().mockResolvedValue(occurrences),
		updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
	},
});

describe("Jour 94 — A. helpers de dates", () => {
	test("A1 constantes d'horaire et d'horizon exposées", () => {
		expect(CUT_OFF_HOUR).toBe(18);
		expect(REMINDER_HOUR).toBe(16);
		expect(DEFAULT_HORIZON_DAYS).toBe(14);
		expect(MAX_GENERATION_DAYS).toBe(366);
	});

	test("A2 minuit UTC, clé de date et increments sans derive DST", () => {
		const now = at("2026-12-10T18:05:37Z");
		expect(toDateKey(startOfUTCDay(now))).toBe("2026-12-10");
		expect(startOfUTCDay(now).toISOString()).toBe("2026-12-10T00:00:00.000Z");
		expect(addDays(now, 1).toISOString()).toBe("2026-12-11T18:05:37.000Z");
		expect(toDateKey(at("2026-02-28T23:30:00Z"))).toBe("2026-02-28");
		expect(addDays(at("2026-03-28T00:00:00Z"), 1).toISOString()).toBe(
			"2026-03-29T00:00:00.000Z"
		);
	});

	test("A3 daily : tous les jours, bornes incluses", () => {
		const dates = occurrenceDatesBetween(
			programFixture({ rhythm: "daily" }),
			at("2026-12-10T09:12:00Z"),
			at("2026-12-13T23:00:00Z")
		);
		expect(dateKeys(dates)).toEqual([
			"2026-12-10",
			"2026-12-11",
			"2026-12-12",
			"2026-12-13",
		]);
		expect(dates.every((d) => d.getUTCHours() === 0)).toBe(true);
	});

	test("A4 weekly : seulement les jours déclarés", () => {
		const dates = occurrenceDatesBetween(
			programFixture({ rhythm: "weekly", deliveryDays: ["monday", "friday"] }),
			at("2026-12-07T12:00:00Z"),
			at("2026-12-13T12:00:00Z")
		);
		expect(dateKeys(dates)).toEqual(["2026-12-07", "2026-12-11"]);
	});

	test("A5 biweekly : une semaine sur deux, ancrée sur createdAt", () => {
		const dates = occurrenceDatesBetween(
			programFixture({
				rhythm: "biweekly",
				deliveryDays: ["monday", "thursday"],
				createdAt: at("2026-12-07T10:00:00Z"),
			}),
			at("2026-12-07T10:00:00Z"),
			at("2026-12-22T10:00:00Z")
		);
		expect(dateKeys(dates)).toEqual([
			"2026-12-07",
			"2026-12-10",
			"2026-12-21",
		]);
	});

	test("A5 bis biweekly : repli sur l'horodatage de l'ObjectId", () => {
		const id = mongoose.Types.ObjectId.createFromTime(
			Math.floor(at("2026-12-07T00:00:00Z").getTime() / 1000)
		);
		const dates = occurrenceDatesBetween(
			{ rhythm: "biweekly", deliveryDays: canonicalWeekdays(["monday"]), _id: id },
			at("2026-12-07T00:00:00Z"),
			at("2026-12-21T00:00:00Z")
		);
		expect(dateKeys(dates)).toEqual(["2026-12-07", "2026-12-21"]);
	});

	test("A6 monthly : même jour chaque mois ; rythme inconnu ou jour invalide → vide", () => {
		expect(dateKeys(occurrenceDatesBetween(
			{ rhythm: "monthly", monthlyDay: 28 },
			at("2026-12-20T00:00:00Z"),
			at("2027-02-05T00:00:00Z")
		))).toEqual(["2026-12-28", "2027-01-28"]);
		expect(occurrenceDatesBetween(
			{ rhythm: "monthly", monthlyDay: 31 },
			at("2026-12-01T00:00:00Z"),
			at("2026-12-31T00:00:00Z")
		)).toEqual([]);
		expect(occurrenceDatesBetween(
			{ rhythm: "trimestrial" },
			at("2026-12-01T00:00:00Z"),
			at("2026-12-31T00:00:00Z")
		)).toEqual([]);
	});

	test("A7 cut-off 18 h et rappel 16 h la veille", () => {
		const delivery = at("2026-12-11T00:00:00Z");
		expect(cutoffTimeForDate(delivery).toISOString()).toBe("2026-12-10T18:00:00.000Z");
		expect(reminderTimeForDate(delivery).toISOString()).toBe("2026-12-10T16:00:00.000Z");
	});

	test("A8 bornes du gel et du rappel (avant / exact / rattrapage / jour J)", () => {
		const delivery = at("2026-12-11T00:00:00Z");
		expect(isCutoffReached(delivery, at("2026-12-10T17:59:59Z"))).toBe(false);
		expect(isCutoffReached(delivery, at("2026-12-10T18:00:00Z"))).toBe(true);
		expect(isCutoffReached(delivery, at("2026-12-10T21:00:00Z"))).toBe(true);
		expect(isCutoffReached(delivery, at("2026-12-11T00:00:00Z"))).toBe(false);
		expect(isReminderDue(delivery, at("2026-12-10T15:59:59Z"))).toBe(false);
		expect(isReminderDue(delivery, at("2026-12-10T16:00:00Z"))).toBe(true);
		expect(isReminderDue(delivery, at("2026-12-10T18:05:00Z"))).toBe(true);
		expect(isReminderDue(delivery, at("2026-12-11T09:00:00Z"))).toBe(false);
	});
});

describe("Jour 94 — B. modèles et notification", () => {
	test("B1 reminderSentAt par défaut nul ; freeze() ne l'efface pas", () => {
		const occ = new DeliveryOccurrence({
			program: oid(),
			date: at("2026-12-11T12:00:00Z"),
		});
		expect(occ.validateSync()).toBeUndefined();
		expect(occ.reminderSentAt).toBeNull();
		occ.reminderSentAt = at("2026-12-10T16:05:00Z");
		occ.freeze([], at("2026-12-10T18:05:00Z"));
		expect(occ.reminderSentAt.toISOString()).toBe("2026-12-10T16:05:00.000Z");
	});

	test("B2 verrou : clé unique, acquisition et libération par jeton", async () => {
		expect(SupplyWorkerLock.schema.path("key").options.unique).toBe(true);
		const findOneAndUpdate = jest
			.spyOn(SupplyWorkerLock, "findOneAndUpdate")
			.mockImplementation((filter, update) =>
				Promise.resolve({ key: filter.key, ...update.$set })
			);
		const lock = await SupplyWorkerLock.acquire("w", { ttlMs: 60000 });
		expect(lock.token).toEqual(expect.any(String));
		expect(lock.lockedUntil.getTime()).toBeGreaterThan(Date.now());
		expect(findOneAndUpdate.mock.calls[0][0]).toMatchObject({
			key: "w",
			$or: expect.arrayContaining([{ lockedUntil: { $lte: expect.any(Date) } }]),
		});
		// Deux conteneurs partagent souvent le PID 1 : le propriétaire par
		// défaut ne peut pas être le PID (revue Jour 94).
		expect(findOneAndUpdate.mock.calls[0][1].$set.owner).not.toBe(String(process.pid));

		// Même propriétaire, jeton différent : ce n'est pas notre verrou.
		findOneAndUpdate.mockResolvedValueOnce({
			key: "w",
			owner: findOneAndUpdate.mock.calls[0][1].$set.owner,
			token: "jeton-d-un-autre-cycle",
			lockedUntil: at("2999-01-01T00:00:00Z"),
		});
		expect(await SupplyWorkerLock.acquire("w", { ttlMs: 60000 })).toBeNull();

		findOneAndUpdate.mockResolvedValueOnce({
			key: "w",
			owner: "autre",
			token: "autre-jeton",
			lockedUntil: at("2999-01-01T00:00:00Z"),
		});
		expect(await SupplyWorkerLock.acquire("w", { ttlMs: 60000 })).toBeNull();

		const deleteOne = jest
			.spyOn(SupplyWorkerLock, "deleteOne")
			.mockResolvedValue({ deletedCount: 1 });
		await SupplyWorkerLock.release("w", lock.token);
		expect(deleteOne).toHaveBeenCalledWith({ key: "w", token: lock.token });
		findOneAndUpdate.mockRestore();
		deleteOne.mockRestore();
	});

	test("B3 journal : états, horodatages et compteurs", () => {
		const run = new SupplyWorkerRun({});
		expect(run.validateSync()).toBeUndefined();
		expect(run.status).toBe("running");
		expect(run.startedAt).toBeInstanceOf(Date);
		expect(run.counts.generated).toBe(0);
		expect(run.counts.frozen).toBe(0);
		expect(run.counts.reminded).toBe(0);
		expect(() => new SupplyWorkerRun({ status: "inconnu" }).validateSync()).not.toThrow();
		expect(new SupplyWorkerRun({ status: "inconnu" }).validateSync().errors.status).toBeDefined();
	});

	test("B4 type de rappel accepté et catalogue bilingue", () => {
		expect(Notification.schema.path("type").enumValues).toContain("supply_delivery_reminder");
		expect(CATALOG.supply_delivery_reminder).toBeDefined();
		const vars = (text) => (text.match(/\{\{\s*\w+\s*\}\}/g) || []).map((v) => v.replace(/\W/g, "")).sort();
		const frText = fr.notification.texts.supply_delivery_reminder;
		const enText = en.notification.texts.supply_delivery_reminder;
		expect(frText).toBeDefined();
		expect(enText).toBeDefined();
		expect(vars(frText.message)).toEqual(vars(enText.message));
		expect(vars(frText.message)).toEqual(["date", "programName"]);
		// Variante « après 18 h » : mêmes variables, même parité.
		const frozenFr = fr.notification.texts.supply_delivery_reminder_frozen;
		const frozenEn = en.notification.texts.supply_delivery_reminder_frozen;
		expect(frozenFr).toBeDefined();
		expect(vars(frozenFr.message)).toEqual(vars(frozenEn.message));
		expect(vars(frozenFr.message)).toEqual(["date", "programName"]);
	});
});

describe("Jour 94 — C. génération", () => {
	const now = at("2026-12-10T09:00:00Z");

	test("C1/C2 upsert par clé d'idempotence, sans écraser l'existant", async () => {
		const active = programFixture();
		const paused = programFixture({ status: "paused" });
		const noLines = programFixture();
		const models = modelsFor({
			programs: [active, paused, noLines],
			lines: [
				{ program: active._id, product: oid(), quantity: 2, unit: "kg", referencePrice: 1500 },
			],
			bulkWrite: { upsertedCount: 2, matchedCount: 1 },
		});

		const result = await generateOccurrences({ now, horizonDays: 3, models });

		expect(models.SupplyProgram.find).toHaveBeenCalledWith({ status: "active" });
		expect(models.SupplyProgramLine.find).toHaveBeenCalledWith({
			program: { $in: expect.arrayContaining([active._id]) },
		});
		const ops = models.DeliveryOccurrence.bulkWrite.mock.calls[0][0];
		expect(ops).toHaveLength(3);
		expect(ops.map((op) => op.updateOne.filter.idempotencyKey)).toEqual([
			`${active._id}:2026-12-11`,
			`${active._id}:2026-12-12`,
			`${active._id}:2026-12-13`,
		]);
		for (const op of ops) {
			expect(op.updateOne.update).toEqual({
				$setOnInsert: {
					program: active._id,
					date: expect.any(Date),
					status: "scheduled",
					lines: [],
					reminderSentAt: null,
				},
			});
			expect(op.updateOne.upsert).toBe(true);
		}
		expect(result).toMatchObject({ attempted: 3, inserted: 2, skipped: 1 });
	});

	test("C3 collision concurrente comptée en skipped, sans exception", async () => {
		const active = programFixture();
		const models = modelsFor({
			programs: [active],
			lines: [{ program: active._id, product: oid(), quantity: 1, unit: "kg", referencePrice: 100 }],
		});
		models.DeliveryOccurrence.bulkWrite.mockRejectedValue({
			code: 11000,
			writeErrors: [{ code: 11000 }],
		});
		const result = await generateOccurrences({ now, horizonDays: 1, models });
		expect(result).toMatchObject({ attempted: 1, inserted: 0, skipped: 1 });
	});

	test("C4 sans programme éligible : aucun bulkWrite", async () => {
		const models = modelsFor({ programs: [], lines: [] });
		const result = await generateOccurrences({ now, models });
		expect(models.DeliveryOccurrence.bulkWrite).not.toHaveBeenCalled();
		expect(result).toMatchObject({ attempted: 0, inserted: 0, skipped: 0 });
		expect(models.SupplyProgramLine.find).not.toHaveBeenCalled();
	});
});

describe("Jour 94 — D. gel au cut-off", () => {
	const lines = [{ product: oid(), quantity: 2, unit: "kg", referencePrice: 1500 }];

	test("D1 gèle les occurrences dues avec une copie des lignes", async () => {
		const now = at("2026-12-10T18:05:00Z");
		const occ = new DeliveryOccurrence({
			program: oid(),
			date: at("2026-12-11T12:00:00Z"),
		});
		const save = jest.spyOn(occ, "save").mockResolvedValue(occ);
		const models = modelsFor({ occurrences: [occ] });
		models.SupplyProgramLine.find.mockResolvedValue(lines);

		const result = await freezeDueOccurrences({ now, models });

		expect(models.DeliveryOccurrence.find).toHaveBeenCalledWith({
			status: "scheduled",
			date: { $gt: now, $lte: addDays(now, 1) },
		});
		expect(result).toMatchObject({ due: 1, frozen: 1, failed: 0 });
		expect(occ.status).toBe("frozen");
		expect(occ.frozenAt.toISOString()).toBe(now.toISOString());
		expect(occ.lines).toHaveLength(1);
		expect(occ.lines[0].referencePrice).toBe(1500);
		expect(save).toHaveBeenCalledTimes(1);
	});

	test("D2 avant 18 h ou déjà figée : rien n'est gelé", async () => {
		const before = new DeliveryOccurrence({ program: oid(), date: at("2026-12-11T00:00:00Z") });
		const already = new DeliveryOccurrence({
			program: oid(), date: at("2026-12-11T00:00:00Z"), status: "frozen",
		});
		const saveBefore = jest.spyOn(before, "save");
		const saveAlready = jest.spyOn(already, "save");
		const models = modelsFor({ occurrences: [before] });
		expect(await freezeDueOccurrences({ now: at("2026-12-10T17:00:00Z"), models }))
			.toMatchObject({ due: 0, frozen: 0 });
		expect(models.SupplyProgramLine.find).not.toHaveBeenCalled();

		const models2 = modelsFor({ occurrences: [already] });
		expect(await freezeDueOccurrences({ now: at("2026-12-10T18:05:00Z"), models: models2 }))
			.toMatchObject({ due: 0, frozen: 0 });
		expect(saveBefore).not.toHaveBeenCalled();
		expect(saveAlready).not.toHaveBeenCalled();
	});

	test("D3 un échec de sauvegarde n'empêche pas les autres", async () => {
		const now = at("2026-12-10T18:05:00Z");
		const first = new DeliveryOccurrence({ program: oid(), date: at("2026-12-11T00:00:00Z") });
		const second = new DeliveryOccurrence({ program: oid(), date: at("2026-12-11T00:00:00Z") });
		jest.spyOn(first, "save").mockRejectedValue(new Error("write failed"));
		const saveSecond = jest.spyOn(second, "save").mockResolvedValue(second);
		const models = modelsFor({ occurrences: [first, second] });
		models.SupplyProgramLine.find.mockResolvedValue(lines);
		const result = await freezeDueOccurrences({ now, models });
		expect(result).toMatchObject({ due: 2, frozen: 1, failed: 1 });
		expect(saveSecond).toHaveBeenCalledTimes(1);
	});
});

describe("Jour 94 — E. rappel à 16 h", () => {
	const now = at("2026-12-10T16:05:00Z");
	const delivery = at("2026-12-11T00:00:00Z");

	test("E1 réclamation atomique puis notification unique", async () => {
		const program = programFixture({ account: oid() });
		const occ = new DeliveryOccurrence({ _id: oid(), program: program._id, date: delivery });
		const models = modelsFor({ occurrences: [occ], programs: [program] });
		const notify = jest.fn().mockResolvedValue({});
		const result = await sendDueReminders({ now, models, notify });

		expect(models.DeliveryOccurrence.find).toHaveBeenCalledWith({
			date: { $gt: now, $lte: addDays(now, 1) },
			status: { $in: ["scheduled", "frozen"] },
			reminderSentAt: null,
		});
		expect(models.DeliveryOccurrence.updateOne).toHaveBeenCalledWith(
			{ _id: occ._id, reminderSentAt: null },
			{ $set: { reminderSentAt: now } }
		);
		expect(notify).toHaveBeenCalledTimes(1);
		expect(notify).toHaveBeenCalledWith({ account: program.account, occurrence: occ, program, now });
		expect(result).toMatchObject({ due: 1, sent: 1, skipped: 0, failed: 0 });
	});

	test("E2 programme introuvable : aucun rappel", async () => {
		const occ = new DeliveryOccurrence({ _id: oid(), program: oid(), date: delivery });
		const models = modelsFor({ occurrences: [occ], programs: [] });
		const notify = jest.fn();
		const result = await sendDueReminders({ now, models, notify });
		expect(result).toMatchObject({ due: 1, skipped: 1 });
		expect(models.DeliveryOccurrence.updateOne).not.toHaveBeenCalled();
		expect(notify).not.toHaveBeenCalled();
	});

	test("E3 échec d'envoi : la réclamation est relâchée", async () => {
		const program = programFixture({ account: oid() });
		const occ = new DeliveryOccurrence({ _id: oid(), program: program._id, date: delivery });
		const models = modelsFor({ occurrences: [occ], programs: [program] });
		const notify = jest.fn().mockRejectedValue(new Error("provider down"));
		const result = await sendDueReminders({ now, models, notify });
		expect(result).toMatchObject({ due: 1, failed: 1 });
		expect(models.DeliveryOccurrence.updateOne).toHaveBeenLastCalledWith(
			{ _id: occ._id },
			{ $set: { reminderSentAt: null } }
		);
	});

	test("E4 concurrence : réclamation perdue, aucun envoi", async () => {
		const program = programFixture({ account: oid() });
		const occ = new DeliveryOccurrence({ _id: oid(), program: program._id, date: delivery });
		const models = modelsFor({ occurrences: [occ], programs: [program] });
		models.DeliveryOccurrence.updateOne.mockResolvedValue({ modifiedCount: 0 });
		const notify = jest.fn();
		const result = await sendDueReminders({ now, models, notify });
		expect(result).toMatchObject({ due: 1, skipped: 1 });
		expect(notify).not.toHaveBeenCalled();
	});

	test("E5 notification par défaut : type, destinataire et date de livraison", async () => {
		const program = programFixture({ account: oid() });
		const occ = new DeliveryOccurrence({ _id: oid(), program: program._id, date: delivery });
		const createNotification = jest
			.spyOn(Notification, "createNotification")
			.mockResolvedValue({});
		const models = modelsFor({ occurrences: [occ], programs: [program] });
		await sendDueReminders({ now, models });
		const payload = createNotification.mock.calls[0][0];
		expect(payload).toMatchObject({
			recipient: program.account,
			recipientModel: "User",
			type: "supply_delivery_reminder",
			category: "order",
		});
		expect(payload.data.deliveryDate).toBe(delivery.toISOString());
		createNotification.mockRestore();
	});

	test("E6 createDeliveryReminder prepare les donnees bilingues", async () => {
		const program = programFixture({ account: oid() });
		const occ = new DeliveryOccurrence({ _id: oid(), program: program._id, date: delivery });
		const createNotification = jest
			.spyOn(Notification, "createNotification")
			.mockResolvedValue({});
		await createDeliveryReminder({ account: program.account, occurrence: occ, program, now });
		const payload = createNotification.mock.calls[0][0];
		expect(payload.data.programName).toBe(program.name);
		expect(payload.data.occurrenceId).toBe(occ._id);
		createNotification.mockRestore();
	});

	test("E7 rattrapage après 18 h : message sans promesse d'ajustement", async () => {
		const program = programFixture({ account: oid() });
		const occ = new DeliveryOccurrence({ _id: oid(), program: program._id, date: delivery });
		const createNotification = jest
			.spyOn(Notification, "createNotification")
			.mockResolvedValue({});
		await createDeliveryReminder({
			account: program.account,
			occurrence: occ,
			program,
			now: at("2026-12-10T18:30:00Z"),
		});
		const payload = createNotification.mock.calls[0][0];
		expect(payload.data.cutoffPassed).toBe(true);
		expect(payload.message).not.toContain("encore l'ajuster");
		expect(payload.message).toContain("figé à 18 h");
		createNotification.mockRestore();
	});
});

describe("Jour 94 — F. worker", () => {
	test("F1 verrou déjà détenu : aucun cycle", async () => {
		const acquire = jest.spyOn(SupplyWorkerLock, "acquire").mockResolvedValue(null);
		const steps = { generate: jest.fn(), freeze: jest.fn(), remind: jest.fn() };
		const create = jest.fn();
		const result = await runSupplyOccurrenceJob({
			steps,
			lockModel: { acquire, release: jest.fn() },
			journalModel: { create },
		});
		expect(result).toMatchObject({ skipped: true, reason: "lock_held" });
		expect(steps.generate).not.toHaveBeenCalled();
		expect(create).not.toHaveBeenCalled();
		acquire.mockRestore();
	});

	test("F2 cycle nominal : ordre des étapes, journal et libération", async () => {
		const order = [];
		const steps = {
			generate: jest.fn().mockImplementation(async () => { order.push("generate"); return { inserted: 1 }; }),
			freeze: jest.fn().mockImplementation(async () => { order.push("freeze"); return { frozen: 2 }; }),
			remind: jest.fn().mockImplementation(async () => { order.push("remind"); return { sent: 3 }; }),
		};
		const acquire = jest.spyOn(SupplyWorkerLock, "acquire").mockResolvedValue({ token: "jeton" });
		const release = jest.fn().mockResolvedValue({});
		const runDoc = { status: "running", save: jest.fn().mockResolvedValue({}) };
		const create = jest.fn().mockResolvedValue(runDoc);
		const result = await runSupplyOccurrenceJob({
			now: at("2026-12-10T18:05:00Z"),
			steps,
			lockModel: { acquire, release },
			journalModel: { create },
		});
		expect(order).toEqual(["generate", "freeze", "remind"]);
		expect(result).toMatchObject({ skipped: false, status: "success" });
		expect(result.counts).toEqual({ generated: 1, frozen: 2, reminded: 3, skipped: 0, failed: 0 });
		expect(runDoc.status).toBe("success");
		expect(runDoc.finishedAt).toBeInstanceOf(Date);
		expect(runDoc.counts.generated).toBe(1);
		expect(runDoc.save).toHaveBeenCalledTimes(1);
		expect(release).toHaveBeenCalledWith(LOCK_KEY, "jeton");
		acquire.mockRestore();
	});

	test("F3 étape en échec : journal failed et verrou libéré", async () => {
		const steps = {
			generate: jest.fn().mockRejectedValue(new Error("panne base")),
			freeze: jest.fn(),
			remind: jest.fn(),
		};
		const acquire = jest.spyOn(SupplyWorkerLock, "acquire").mockResolvedValue({ token: "jeton" });
		const release = jest.fn().mockResolvedValue({});
		const runDoc = { status: "running", save: jest.fn().mockResolvedValue({}) };
		const result = await runSupplyOccurrenceJob({
			steps,
			lockModel: { acquire, release },
			journalModel: { create: jest.fn().mockResolvedValue(runDoc) },
		});
		expect(result).toMatchObject({ skipped: false, status: "failed", error: "panne base" });
		expect(runDoc.status).toBe("failed");
		expect(runDoc.error).toBe("panne base");
		expect(steps.freeze).not.toHaveBeenCalled();
		expect(release).toHaveBeenCalledTimes(1);
		acquire.mockRestore();
	});

	test("F5 journal indisponible : cycle exécuté et verrou libéré", async () => {
		const acquire = jest.spyOn(SupplyWorkerLock, "acquire").mockResolvedValue({ token: "jeton" });
		const release = jest.fn().mockResolvedValue({});
		const steps = {
			generate: jest.fn().mockResolvedValue({ inserted: 1 }),
			freeze: jest.fn().mockResolvedValue({ frozen: 0 }),
			remind: jest.fn().mockResolvedValue({ sent: 0 }),
		};
		const result = await runSupplyOccurrenceJob({
			steps,
			lockModel: { acquire, release },
			journalModel: { create: jest.fn().mockRejectedValue(new Error("journal down")) },
		});
		expect(steps.generate).toHaveBeenCalledTimes(1);
		expect(result).toMatchObject({ skipped: false, status: "success" });
		expect(release).toHaveBeenCalledWith(LOCK_KEY, "jeton");
		acquire.mockRestore();
	});

	test("F4 cron 15 min et désactivation par variable d'environnement", () => {
		expect(SUPPLY_WORKER_CRON).toBe("*/15 * * * *");
		const previous = process.env.SUPPLY_WORKER_DISABLED;
		process.env.SUPPLY_WORKER_DISABLED = "true";
		try {
			expect(startSupplyWorker()).toBeNull();
		} finally {
			if (previous === undefined) delete process.env.SUPPLY_WORKER_DISABLED;
			else process.env.SUPPLY_WORKER_DISABLED = previous;
		}
	});
});
