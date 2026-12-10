/**
 * Jour 94 — worker planifié du programme d'approvisionnement.
 *
 * Un cycle = génération des occurrences → gel au cut-off → rappels, encadré
 * par un verrou Mongo (un seul cycle à la fois, même avec plusieurs
 * instances) et un journal d'exécution. Le cron embarqué et le script
 * `backend/scripts/supply-occurrence-worker.js` partagent ce point d'entrée.
 */
const cron = require("node-cron");
const SupplyWorkerLock = require("../../models/SupplyWorkerLock");
const SupplyWorkerRun = require("../../models/SupplyWorkerRun");
const occurrenceService = require("./occurrenceService");

const LOCK_KEY = "supply-occurrence-worker";
const SUPPLY_WORKER_CRON = "*/15 * * * *";

const defaultSteps = () => ({
	generate: occurrenceService.generateOccurrences,
	freeze: occurrenceService.freezeDueOccurrences,
	remind: occurrenceService.sendDueReminders,
});

/** Compteurs plats du journal, agrégés des trois étapes. */
const aggregate = (results) => {
	const counts = {
		generated: 0,
		frozen: 0,
		reminded: 0,
		skipped: 0,
		failed: 0,
	};
	counts.generated = results.generate?.inserted || 0;
	counts.frozen = results.freeze?.frozen || 0;
	counts.reminded = results.remind?.sent || 0;
	counts.skipped =
		(results.generate?.skipped || 0) + (results.remind?.skipped || 0);
	counts.failed =
		(results.freeze?.failed || 0) + (results.remind?.failed || 0);
	return counts;
};

/**
 * Exécute un cycle complet. Toutes les dépendances sont injectables pour les
 * tests (jamais de connexion Mongo). Retourne un résumé sérialisable.
 */
async function runSupplyOccurrenceJob({
	now = new Date(),
	models,
	notify,
	steps = defaultSteps(),
	lockModel = SupplyWorkerLock,
	journalModel = SupplyWorkerRun,
	ttlMs,
} = {}) {
	const lock = await lockModel.acquire(LOCK_KEY, { ttlMs });
	if (!lock) return { skipped: true, reason: "lock_held" };

	const startedAt = now instanceof Date ? now : new Date(now);
	const results = {};
	let run = null;
	let status = "success";
	let error = null;

	try {
		try {
			run = await journalModel.create({
				status: "running",
				startedAt,
				counts: {},
			});
		} catch (journalError) {
			// Un journal indisponible ne doit pas laisser le verrou pris :
			// le cycle continue et sera libéré dans le `finally` ci-dessous.
			console.error(
				"⚠️ [Approvisionnement] Ouverture du journal impossible:",
				journalError?.message || journalError
			);
		}
		results.generate = await steps.generate({ now, models });
		results.freeze = await steps.freeze({ now, models });
		results.remind = await steps.remind({ now, models, notify });
	} catch (caught) {
		status = "failed";
		error = caught?.message || String(caught);
	} finally {
		const finishedAt = new Date();
		const counts = aggregate(results);
		try {
			if (run) {
				run.status = status;
				run.finishedAt = finishedAt;
				run.durationMs = Math.max(0, finishedAt - startedAt);
				run.counts = counts;
				run.error = error;
				await run.save();
			}
		} catch (journalError) {
			console.error(
				"⚠️ [Approvisionnement] Écriture du journal impossible:",
				journalError?.message || journalError
			);
		}
		try {
			await lockModel.release(LOCK_KEY, lock.token);
		} catch (releaseError) {
			console.error(
				"⚠️ [Approvisionnement] Libération du verrou impossible:",
				releaseError?.message || releaseError
			);
		}
	}

	return {
		skipped: false,
		status,
		counts: aggregate(results),
		error,
	};
}

/**
 * Démarre le cron dans le serveur. `SUPPLY_WORKER_DISABLED=true` sur les
 * instances qui ne doivent pas porter le worker (un seul producteur, le
 * verrou protège néanmoins les chevauchements). Rattrapage au démarrage.
 */
function startSupplyWorker() {
	if (process.env.SUPPLY_WORKER_DISABLED === "true") {
		console.log(
			"ℹ️ Worker d'approvisionnement désactivé (SUPPLY_WORKER_DISABLED)"
		);
		return null;
	}

	const task = cron.schedule(SUPPLY_WORKER_CRON, () => {
		runSupplyOccurrenceJob().catch((error) => {
			console.error(
				"⚠️ [Approvisionnement] Échec du cycle planifié:",
				error?.message || error
			);
		});
	});

	// Rattrapage : si le serveur était arrêté à 16 h ou 18 h, le passage suivant
	// envoie le rappel et gèle le contenu avant le jour de livraison.
	runSupplyOccurrenceJob().catch((error) => {
		console.error(
			"⚠️ [Approvisionnement] Échec du rattrapage au démarrage:",
			error?.message || error
		);
	});
	console.log("🗓️ Worker d'approvisionnement démarré (toutes les 15 min).");
	return task;
}

module.exports = {
	LOCK_KEY,
	SUPPLY_WORKER_CRON,
	runSupplyOccurrenceJob,
	startSupplyWorker,
};
