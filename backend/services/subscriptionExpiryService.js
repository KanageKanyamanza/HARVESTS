/**
 * Jour 89 (audit) — expiration effective des abonnements.
 *
 * `Subscription.expireOverdue` retirait déjà l'accès B2B, mais n'était appelé
 * qu'à l'ouverture des écrans admin des abonnements : un plan standard échu
 * conservait `b2bAccess: "medium"` tant qu'aucun administrateur ne consultait
 * la liste. Ce job planifié rend l'expiration réelle sans intervention.
 *
 * Idempotent (`expireOverdue` ne touche que les abonnements encore actifs) et
 * désactivable par `SUBSCRIPTION_EXPIRY_JOB_DISABLED=true` pour les
 * déploiements multi-instances où un seul worker doit s'en charger.
 */

const cron = require("node-cron");
const Subscription = require("../models/Subscription");

// Toutes les heures à h:05 (heure du serveur). Un passage quotidien laissait
// jusqu'à 24 h d'accès après l'heure exacte de fin ; la requête est triviale
// (index sur `endDate`) et le job est idempotent.
const SUBSCRIPTION_EXPIRY_CRON = "5 * * * *";

async function runSubscriptionExpiry(now = new Date()) {
	return Subscription.expireOverdue(now);
}

function startSubscriptionExpiryService() {
	if (process.env.SUBSCRIPTION_EXPIRY_JOB_DISABLED === "true") {
		console.log(
			"ℹ️ Job d'expiration des abonnements désactivé (SUBSCRIPTION_EXPIRY_JOB_DISABLED)",
		);
		return null;
	}

	const task = cron.schedule(SUBSCRIPTION_EXPIRY_CRON, async () => {
		try {
			const result = await runSubscriptionExpiry();
			if (result?.modifiedCount) {
				console.log(
					`✅ [Abonnements] ${result.modifiedCount} abonnement(s) expiré(s), accès B2B révoqué.`,
				);
			}
		} catch (error) {
			console.error(
				"⚠️ [Abonnements] Échec de l'expiration planifiée:",
				error.message,
			);
		}
	});

	// Rattrapage après un redémarrage : sans lui, un abonnement échu pendant
	// l'arrêt du serveur garderait l'accès jusqu'au prochain h:05.
	runSubscriptionExpiry().catch((error) => {
		console.error(
			"⚠️ [Abonnements] Échec du rattrapage d'expiration au démarrage:",
			error.message,
		);
	});

	console.log(
		"🗓️ Job d'expiration des abonnements démarré (toutes les heures, h:05).",
	);
	return task;
}

module.exports = {
	SUBSCRIPTION_EXPIRY_CRON,
	runSubscriptionExpiry,
	startSubscriptionExpiryService,
};
