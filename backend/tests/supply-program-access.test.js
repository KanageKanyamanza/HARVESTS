/**
 * Accès aux programmes d'approvisionnement (décision du 10/12/2026) :
 * tous les acheteurs sauf les producteurs, offre B2B requise, comptes de test
 * exemptés. Aucune connexion Mongo.
 */
const mongoose = require("mongoose");
const {
	SUPPLY_PROGRAM_ROLES,
	canHaveSupplyPrograms,
	hasSupplyProgramAccess,
} = require("../utils/b2bAccess");
const authMiddleware = require("../controllers/auth/authMiddleware");
const fr = require("../locales/fr.json");
const en = require("../locales/en.json");

const run = (user) => {
	const next = jest.fn();
	authMiddleware.requireSupplyProgramAccess({ user }, {}, next);
	return next.mock.calls[0][0];
};

describe("Programmes — rôles autorisés", () => {
	test("tous les rôles acheteurs sauf le producteur", () => {
		expect([...SUPPLY_PROGRAM_ROLES].sort()).toEqual(
			["consumer", "exporter", "restaurateur", "transformer", "transporter"]
		);
		expect(canHaveSupplyPrograms({ userType: "producer" })).toBe(false);
		expect(canHaveSupplyPrograms({ userType: "admin" })).toBe(false);
		expect(canHaveSupplyPrograms(null)).toBe(false);
	});

	test.each(["restaurateur", "transformer", "consumer", "exporter", "transporter"])(
		"%s avec une offre standard ou premium : accès",
		(userType) => {
			expect(hasSupplyProgramAccess({ userType, subscriptionFeatures: { b2bAccess: "medium" } })).toBe(true);
			expect(hasSupplyProgramAccess({ userType, subscriptionFeatures: { b2bAccess: "priority" } })).toBe(true);
			expect(run({ userType, subscriptionFeatures: { b2bAccess: "medium" } })).toBeUndefined();
		}
	);

	test.each(["restaurateur", "transformer", "consumer", "exporter", "transporter"])(
		"%s en offre gratuite : refus « offre » ; compte de test : accès",
		(userType) => {
			expect(run({ userType, subscriptionFeatures: { b2bAccess: "limited" } })).toMatchObject({
				statusCode: 403,
				message: "auth.b2b_access_required",
			});
			expect(run({ userType, isTestAccount: true })).toBeUndefined();
		}
	);

	test("producteur refusé même avec une offre premium ou en compte de test", () => {
		for (const user of [
			{ userType: "producer", subscriptionFeatures: { b2bAccess: "priority" } },
			{ userType: "producer", isTestAccount: true },
		]) {
			expect(hasSupplyProgramAccess(user)).toBe(false);
			expect(run(user)).toMatchObject({ statusCode: 403, message: "auth.supply_program_role_forbidden" });
		}
	});

	test("non connecté : 401", () => {
		expect(run(undefined)).toMatchObject({ statusCode: 401 });
	});

	test("le routeur des programmes utilise ce garde-fou", () => {
		const router = require("../routes/supplyProgramRoutes");
		const names = router.stack.filter((layer) => !layer.route).map((layer) => layer.handle);
		expect(names).toContain(authMiddleware.requireSupplyProgramAccess);
	});

	test("message bilingue du refus de rôle", () => {
		expect(fr.auth.supply_program_role_forbidden).toEqual(expect.any(String));
		expect(en.auth.supply_program_role_forbidden).toEqual(expect.any(String));
		expect(mongoose.connection.readyState).toBe(0);
	});
});
