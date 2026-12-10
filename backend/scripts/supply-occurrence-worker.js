// Jour 94 — un cycle du worker d'approvisionnement, en dehors du serveur.
// Usage au cron système (ou tâche hébergée) :
//
//     node scripts/supply-occurrence-worker.js
//
// Exemple cron (toutes les 15 min) :
//     */15 * * * * cd /chemin/backend && node scripts/supply-occurrence-worker.js >> /var/log/harvests-supply.log 2>&1
//
// Le verrou Mongo (`SupplyWorkerLock`) empêche deux cycles — cron système et
// cron embarqué de server.js — de se chevaucher. Chaque cycle est journalisé
// dans `SupplyWorkerRun`. Aucune exécution ici sans accord : la `.env` locale
// pointe sur la base de production.
require("dotenv").config();

const mongoose = require("mongoose");

// Même résolution de base de données que server.js / poll-afribapay-payins.js.
let DB;
if (process.env.DATABASE) {
	DB = process.env.DATABASE.replace("<PASSWORD>", process.env.DATABASE_PASSWORD);
} else if (process.env.DATABASE_URL) {
	DB = process.env.DATABASE_URL;
} else if (process.env.DATABASE_PROD) {
	DB = process.env.DATABASE_PROD;
} else if (process.env.DATABASE_LOCAL) {
	DB = process.env.DATABASE_LOCAL;
} else {
	DB = "mongodb://localhost:27017/harvests";
}

const { runSupplyOccurrenceJob } = require("../services/supply/supplyWorkerService");

const main = async () => {
	await mongoose.connect(DB, {
		useNewUrlParser: true,
		useUnifiedTopology: true,
		serverSelectionTimeoutMS: 5000,
	});
	console.log("✅ Connexion MongoDB — cycle d'approvisionnement...");
	try {
		const result = await runSupplyOccurrenceJob();
		console.log("📦 Résultat du cycle :", JSON.stringify(result));
		if (result.status === "failed") process.exitCode = 1;
	} finally {
		await mongoose.connection.close();
		console.log("🔒 Connexion MongoDB fermée.");
	}
};

main()
	.then(() => process.exit(process.exitCode || 0))
	.catch((error) => {
		console.error("❌ Échec du cycle d'approvisionnement:", error.message);
		process.exit(1);
	});
