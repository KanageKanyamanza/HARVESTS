/**
 * Jour 88 — socle multi-établissements : Organization et Establishment.
 *
 * Aucune connexion Mongo : documents en mémoire et validateSync() seulement
 * (le .env local pointe sur la base de production).
 */
const mongoose = require("mongoose");

const Organization = require("../models/Organization");
const Establishment = require("../models/Establishment");
const Order = require("../models/Order");
const fr = require("../locales/fr.json");
const en = require("../locales/en.json");

const oid = () => new mongoose.Types.ObjectId();

const validOrganization = (extra = {}) =>
	new Organization({
		owner: oid(),
		businessName: "Traiteur Dakar SARL",
		...extra,
	});

const validEstablishment = (extra = {}) =>
	new Establishment({
		organization: oid(),
		user: oid(),
		name: "Restaurant Plateau",
		deliveryZone: "Dakar Plateau",
		address: {
			street: "12 avenue de la République",
			city: "Dakar",
			region: "Dakar",
		},
		...extra,
	});

describe("Jour 88 — A. modèle Organization", () => {
	test("A1 owner référence User et est obligatoire", () => {
		const path = Organization.schema.path("owner");
		expect(path).toBeDefined();
		expect(path.instance).toBe("ObjectId");
		expect(path.options.ref).toBe("User");
		expect(path.isRequired).toBe(true);
	});

	test("A2 businessName obligatoire, ninéa facultatif", () => {
		expect(Organization.schema.path("businessName").isRequired).toBe(true);
		expect(Organization.schema.path("ninea").isRequired).toBeFalsy();
		expect(validOrganization().validateSync()).toBeUndefined();
	});

	test("A3 conditions de paiement : enum hérité des préférences restaurateur", () => {
		const path = Organization.schema.path("paymentTerms");
		expect(path.enumValues).toEqual(["immediate", "net-7", "net-15", "net-30"]);
		expect(validOrganization().paymentTerms).toBe("immediate");
	});

	test("A4 plafond de crédit ≥ 0", () => {
		expect(validOrganization().creditLimit).toBe(0);
		const errors = validOrganization({ creditLimit: -1 }).validateSync().errors;
		expect(errors.creditLimit).toBeDefined();
		expect(errors.creditLimit.message).toBe("validation.credit_limit_negative");
	});

	test("A5 organisation vide : titulaire et raison sociale requis", () => {
		const errors = new Organization({}).validateSync().errors;
		expect(errors.owner).toBeDefined();
		expect(errors.owner.message).toBe("validation.user_required");
		expect(errors.businessName).toBeDefined();
		expect(errors.businessName.message).toBe("validation.business_name_required");
	});

	test("A6 ninéa est trimé et horodatage actif", () => {
		const org = validOrganization({ ninea: "  123456789  " });
		expect(org.ninea).toBe("123456789");
		expect(Organization.schema.options.timestamps).toBe(true);
	});

	test("A7 index sur le titulaire", () => {
		const indexes = Organization.schema.indexes().map(([fields]) => fields);
		expect(indexes).toEqual(expect.arrayContaining([expect.objectContaining({ owner: 1 })]));
	});
});

describe("Jour 88 — B. modèle Establishment", () => {
	test("B1 organization et user référencent les bons modèles", () => {
		const organization = Establishment.schema.path("organization");
		const user = Establishment.schema.path("user");
		expect(organization.options.ref).toBe("Organization");
		expect(organization.isRequired).toBe(true);
		expect(user.options.ref).toBe("User");
		expect(user.isRequired).toBe(true);
	});

	test("B2 nom, type d'activité et zone de livraison", () => {
		const type = Establishment.schema.path("businessType");
		expect(type.enumValues).toEqual([
			"restaurant",
			"hotel",
			"cafe",
			"bar",
			"catering",
			"other",
		]);
		expect(validEstablishment().businessType).toBe("restaurant");
		const errors = validEstablishment({ name: undefined, deliveryZone: undefined }).validateSync().errors;
		expect(errors.name.message).toBe("validation.name_required");
		expect(errors.deliveryZone.message).toBe("validation.delivery_zone_required");
	});

	test("B3 l'adresse impose rue, ville et région", () => {
		const errors = validEstablishment({
			address: { city: "Dakar", region: "Dakar" },
		}).validateSync().errors;
		expect(errors["address.street"].message).toBe("validation.street_required");
		expect(validEstablishment().address.country).toBe("Senegal");
	});

	test("B4 contacts : email valide et isPrimary par défaut", () => {
		const establishment = validEstablishment({
			contacts: [
				{
					label: "Directeur",
					name: "Awa Diop",
					email: "awa@example.com",
					phone: "+221700000001",
				},
			],
		});
		expect(establishment.validateSync()).toBeUndefined();
		expect(establishment.contacts[0].isPrimary).toBe(false);

		const invalid = validEstablishment({
			contacts: [{ label: "Directeur", name: "Awa", email: "pas-un-email" }],
		});
		expect(invalid.validateSync().errors["contacts.0.email"].message).toBe(
			"validation.email_invalid"
		);
	});

	test("B5 facturation séparée désactivée par défaut", () => {
		expect(validEstablishment().separateInvoicing).toBe(false);
		expect(validEstablishment({ separateInvoicing: true }).separateInvoicing).toBe(true);
	});

	test("B6 horodatage et index sur l'organisation", () => {
		expect(Establishment.schema.options.timestamps).toBe(true);
		const indexes = Establishment.schema.indexes().map(([fields]) => fields);
		expect(indexes).toEqual(expect.arrayContaining([expect.objectContaining({ organization: 1 })]));
	});
});

describe("Jour 88 — C. périmètre des commandes", () => {
	test("C1 Order.establishment est un ref facultatif vers Establishment", () => {
		const path = Order.schema.path("establishment");
		expect(path).toBeDefined();
		expect(path.options.ref).toBe("Establishment");
		expect(path.isRequired).toBeFalsy();
	});

	test("C2 une commande existante sans établissement garde son total", async () => {
		const order = new Order({
			buyer: oid(),
			orderNumber: "J88TEST",
			subtotal: 10000,
			deliveryFee: 1500,
			total: 0,
			payment: { method: "cash", amount: 11500, currency: "XAF" },
		});
		expect(order.validateSync()).toBeUndefined();
		expect(order.establishment).toBeUndefined();

		await new Promise((resolve, reject) => {
			Order.schema.s.hooks.execPre("save", order, (err) =>
				err ? reject(err) : resolve()
			);
		});
		expect(order.total).toBe(11500);
	});
});

describe("Jour 88 — D. i18n des validateurs", () => {
	test("D1 les clés ajoutées existent en français et en anglais", () => {
		for (const key of [
			"organization_required",
			"name_required",
			"business_name_required",
			"delivery_zone_required",
			"address_required",
			"credit_limit_negative",
		]) {
			expect(typeof fr.validation[key]).toBe("string");
			expect(typeof en.validation[key]).toBe("string");
		}
		expect(Object.keys(fr.validation).sort()).toEqual(Object.keys(en.validation).sort());
	});

	test("D2 aucune connexion Mongo ouverte", () => {
		expect(mongoose.connection.readyState).toBe(0);
	});
});
