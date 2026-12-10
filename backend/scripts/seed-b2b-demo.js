/**
 * Données de démonstration de l'offre professionnelle (Jours 90 à 96) sur les
 * comptes de développement, pour voir les écrans dans le navigateur :
 *
 *  - produits des vendeurs de test (producteur.test@, transformateur.test@) :
 *    unité de vente, minimum de commande et provenance (Jour 90) — seulement
 *    les champs encore vides, jamais une valeur saisie par le vendeur ;
 *  - saisonnalité (Jours 91-92) : un produit « pleine saison », un produit
 *    « fin de saison » avec un substitut proposé ;
 *  - programme d'approvisionnement de restaurateur.test@ (Jours 93-96) créé
 *    par le vrai service (vérifications serveur comprises), ses livraisons
 *    des 14 prochains jours et une livraison passée pour l'historique.
 *
 * Garde-fous : chaque compte touché doit avoir `isTestAccount: true`, sinon
 * le script s'arrête. Seuls les produits de ces vendeurs de test sont
 * modifiés. Idempotent : relancé, il ne duplique rien.
 *
 * SÉCURITÉ : se connecte à la base de backend/.env (Atlas PRODUCTION ici).
 * Lecture seule par défaut.
 *
 * Usage :
 *   node scripts/seed-b2b-demo.js             (lecture seule : état et plan)
 *   node scripts/seed-b2b-demo.js --execute   (écrit les données de démo)
 *   node scripts/seed-b2b-demo.js --remove    (retire programme, livraisons
 *                                              et saisonnalités de démo ; les
 *                                              champs produit restent)
 */
const path = require("path");
const mongoose = require("mongoose");
require("dotenv").config({ path: path.join(__dirname, "../.env") });

const User = require("../models/User");
const Product = require("../models/Product");
const Seasonality = require("../models/Seasonality");
const SupplyProgram = require("../models/SupplyProgram");
const SupplyProgramLine = require("../models/SupplyProgramLine");
const DeliveryOccurrence = require("../models/DeliveryOccurrence");
const programService = require("../services/supply/programService");
const { SALE_UNITS, getSaleUnitInfo } = require("../utils/productSaleUnit");
const { startOfUTCDay, addDays } = require("../utils/supplyProgram");

const VENDOR_EMAILS = ["producteur.test@harvests.dev", "transformateur.test@harvests.dev"];
const BUYER_EMAIL = "restaurateur.test@harvests.dev";
const PROGRAM_NAME = "DÉMO — Essentiels de la semaine";
const DEMO_LINES = 3;

const args = process.argv.slice(2);
const EXECUTE = args.includes("--execute");
const REMOVE = args.includes("--remove");

const label = (product) => {
	const name = product?.name;
	if (!name) return String(product?._id);
	return typeof name === "string" ? name : name.fr || name.en || String(product._id);
};

async function loadAccounts() {
	const vendors = await User.find({ email: { $in: VENDOR_EMAILS } })
		.select("email userType isTestAccount")
		.lean();
	const buyer = await User.findOne({ email: BUYER_EMAIL })
		.select("email userType isTestAccount")
		.lean();
	for (const account of [...vendors, buyer].filter(Boolean)) {
		if (account.isTestAccount !== true) {
			throw new Error(`${account.email} n'est pas un compte de test : arrêt.`);
		}
	}
	if (!buyer) throw new Error(`${BUYER_EMAIL} introuvable (scripts/create-dev-accounts.js).`);
	if (vendors.length === 0) throw new Error("Aucun vendeur de test trouvé.");
	return { vendors, buyer };
}

async function loadProducts(vendors) {
	const ids = vendors.map((vendor) => vendor._id);
	return Product.find({
		$or: [{ producer: { $in: ids } }, { transformer: { $in: ids } }],
		status: "approved",
		isActive: true,
		isPublic: { $ne: false },
	})
		.sort({ createdAt: 1 })
		.select("name price unit saleUnit minimumOrderQuantity provenance producer transformer category")
		.lean();
}

/** Champs B2B à compléter (uniquement ceux qui sont vides). */
function b2bPatch(product, index) {
	const patch = {};
	if (!product.saleUnit) {
		const { unit } = getSaleUnitInfo(product);
		patch.saleUnit = SALE_UNITS.includes(unit) ? unit : "pièce";
	}
	// Produits de test : minimum de 2 pour rendre la règle visible (1 = défaut).
	if (index < 2 && !(product.minimumOrderQuantity > 1)) {
		patch.minimumOrderQuantity = 2;
	}
	if (!product.provenance?.zone && !product.provenance?.locality) {
		patch["provenance.zone"] = "Niayes";
		patch["provenance.locality"] = "Thiès";
		patch["provenance.distanceKm"] = 70;
	}
	return patch;
}

function seasonalityPlan(products, catalogue, month) {
	if (products.length < 3) return [];
	const [peak, ending] = products;
	// Substitut crédible : même catégorie, sinon un produit au nom proche
	// (« Mangues » → « Jus de mangue »), sinon le 3e produit.
	const others = catalogue.filter((p) => String(p._id) !== String(ending._id));
	const root = label(ending).toLowerCase().slice(0, 5);
	const substitute =
		others.find((p) => p.category && String(p.category) === String(ending.category)) ||
		others.find((p) => label(p).toLowerCase().includes(root)) ||
		products[2];
	const around = [month - 1, month, month + 1].map((m) => ((m + 11) % 12) + 1);
	return [
		{
			product: peak._id,
			status: "peak",
			availabilityMonths: around,
			substitutions: [],
		},
		{
			product: ending._id,
			status: "end_of_season",
			availabilityMonths: [((month + 9) % 12) + 1, ((month + 10) % 12) + 1, month],
			substitutions: [
				{
					product: substitute._id,
					priceDifference: Math.round(Number(substitute.price || 0) - Number(ending.price || 0)),
				},
			],
		},
	];
}

async function remove(buyer, products) {
	const programs = await SupplyProgram.find({ account: buyer._id, name: PROGRAM_NAME }).select("_id").lean();
	const ids = programs.map((program) => program._id);
	console.log(`Programmes de démo : ${ids.length}`);
	if (EXECUTE || REMOVE) {
		const occ = await DeliveryOccurrence.deleteMany({ program: { $in: ids } });
		const lines = await SupplyProgramLine.deleteMany({ program: { $in: ids } });
		const progs = await SupplyProgram.deleteMany({ _id: { $in: ids } });
		const seasons = await Seasonality.deleteMany({ product: { $in: products.map((p) => p._id) } });
		console.log(
			`Supprimé : ${progs.deletedCount} programme(s), ${lines.deletedCount} ligne(s), ` +
				`${occ.deletedCount} livraison(s), ${seasons.deletedCount} saisonnalité(s).`
		);
	}
}

async function seed(buyer, products, now) {
	const demo = products.slice(0, DEMO_LINES);

	console.log("\n1. Produits des vendeurs de test (champs vides seulement)");
	for (const [index, product] of demo.entries()) {
		const patch = b2bPatch(product, index);
		console.log(`  - ${label(product)} : ${Object.keys(patch).length ? JSON.stringify(patch) : "déjà complet"}`);
		if (EXECUTE && Object.keys(patch).length) {
			await Product.updateOne({ _id: product._id }, { $set: patch }, { runValidators: true });
		}
	}

	console.log("\n2. Saisonnalité");
	for (const entry of seasonalityPlan(demo, products, now.getUTCMonth() + 1)) {
		const exists = await Seasonality.exists({ product: entry.product });
		const name = label(products.find((p) => String(p._id) === String(entry.product)));
		const sub = entry.substitutions[0]
			? ` (substitut : ${label(products.find((p) => String(p._id) === String(entry.substitutions[0].product)))})`
			: "";
		console.log(`  - ${name} : ${exists ? "déjà renseignée (inchangée)" : entry.status + sub}`);
		if (EXECUTE && !exists) await Seasonality.create(entry);
	}

	console.log("\n3. Programme d'approvisionnement de " + BUYER_EMAIL);
	const existing = await SupplyProgram.findOne({ account: buyer._id, name: PROGRAM_NAME }).lean();
	if (existing) {
		console.log(`  - « ${PROGRAM_NAME} » existe déjà (${existing._id}) : inchangé.`);
		return;
	}
	console.log(`  - création de « ${PROGRAM_NAME} » (lundi et jeudi, 05:00-08:00) avec ${demo.length} produit(s)`);
	if (!EXECUTE) return;

	// Produits relus après le complément B2B (unité, minimum).
	const fresh = await Product.find({ _id: { $in: demo.map((p) => p._id) } })
		.select("minimumOrderQuantity")
		.lean();
	const minimum = new Map(fresh.map((p) => [String(p._id), Number(p.minimumOrderQuantity) || 0]));
	const created = await programService.createProgram({
		accountId: buyer._id,
		payload: {
			name: PROGRAM_NAME,
			rhythm: "weekly",
			deliveryDays: ["monday", "thursday"],
			deliveryWindow: { start: "05:00", end: "08:00" },
			deliveryAddress: {
				street: "Avenue Cheikh Anta Diop",
				city: "Dakar",
				region: "Dakar",
				instructions: "Données de démonstration",
			},
			lines: demo.map((product) => ({
				product: product._id,
				quantity: Math.max(3, minimum.get(String(product._id)) || 0),
			})),
		},
		now,
	});
	console.log(`  - programme ${created.id} créé, ${created.generated} livraison(s) générée(s).`);

	// Une livraison passée, pour que l'historique ne soit pas vide.
	// Dernier lundi ou jeudi écoulé (jours de livraison du programme).
	let past = addDays(startOfUTCDay(now), -1);
	while (![1, 4].includes(past.getUTCDay())) past = addDays(past, -1);
	await DeliveryOccurrence.create({
		program: created.id,
		date: past,
		status: "delivered",
		frozenAt: addDays(past, -1),
		lines: created.lines.map((line) => ({
			product: line.product,
			quantity: line.quantity,
			unit: line.unit,
			referencePrice: line.referencePrice,
		})),
	});
	console.log(`  - livraison passée du ${past.toISOString().slice(0, 10)} ajoutée à l'historique.`);
}

async function main() {
	const uri = process.env.DATABASE_URL || process.env.DATABASE_PROD || process.env.DATABASE_LOCAL;
	if (!uri) throw new Error("Aucune variable DATABASE_URL / DATABASE_PROD / DATABASE_LOCAL dans .env");
	console.log(EXECUTE ? "Mode ÉCRITURE" : REMOVE ? "Mode SUPPRESSION" : "Mode LECTURE SEULE (--execute pour écrire)");
	await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000, family: 4 });
	try {
		const { vendors, buyer } = await loadAccounts();
		const products = await loadProducts(vendors);
		console.log(`Vendeurs de test : ${vendors.map((v) => v.email).join(", ")} — ${products.length} produit(s) en vente.`);
		if (products.length === 0) throw new Error("Aucun produit approuvé chez les vendeurs de test.");
		if (REMOVE) await remove(buyer, products);
		else await seed(buyer, products, new Date());
	} finally {
		await mongoose.disconnect();
	}
}

main().catch(async (error) => {
	console.error("❌", error.message);
	await mongoose.disconnect().catch(() => {});
	process.exit(1);
});
