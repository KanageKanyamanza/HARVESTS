/**
 * Jour 94 — verrou d'idempotence du worker d'approvisionnement.
 *
 * Le cron embarqué (server.js) et un cron système appelant le script peuvent
 * se chevaucher : un seul cycle doit tourner à la fois. Le verrou repose sur
 * une clé unique en base (pas sur une variable mémoire, partagée entre
 * instances) et porte un jeton : `release` ne libère que le propriétaire.
 */
const crypto = require("crypto");
const mongoose = require("mongoose");

const DEFAULT_LOCK_TTL_MS = 10 * 60 * 1000;

// Un PID ne suffit pas : deux conteneurs tournent souvent avec le même PID 1.
// Un identifiant aléatoire par processus, complété par le jeton de chaque
// acquisition, garantit qu'un verrou actif n'est jamais considéré comme
// « le sien » par une autre instance.
const PROCESS_OWNER = crypto.randomUUID();

const supplyWorkerLockSchema = new mongoose.Schema(
	{
		key: {
			type: String,
			required: [true, "validation.supply_worker_key_required"],
			unique: true,
		},
		owner: {
			type: String,
			required: [true, "validation.supply_worker_owner_required"],
		},
		// Jeton tiré à chaque acquisition : un ancien cycle ne peut pas
		// libérer le verrou d'un cycle plus récent.
		token: {
			type: String,
			required: [true, "validation.supply_worker_token_required"],
		},
		lockedUntil: {
			type: Date,
			required: [true, "validation.supply_worker_lock_until_required"],
		},
	},
	{ timestamps: true }
);

/**
 * Tente de prendre le verrou. Un verrou expiré est repris ; une concurrence
 * sur l'upsert (E11000) se traduit par `null` : l'autre cycle l'a emporté.
 * @returns {Promise<{token: string, lockedUntil: Date}|null>}
 */
supplyWorkerLockSchema.statics.acquire = async function (
	key,
	{ owner = PROCESS_OWNER, ttlMs = DEFAULT_LOCK_TTL_MS } = {}
) {
	if (!key) throw new TypeError("lock key is required");
	const now = new Date();
	const token = crypto.randomUUID();
	const lockedUntil = new Date(now.getTime() + Math.max(1, ttlMs));
	try {
		const lock = await this.findOneAndUpdate(
			{
				key,
				$or: [
					{ lockedUntil: { $lte: now } },
					{ owner: String(owner) },
				],
			},
			{ $set: { owner: String(owner), token, lockedUntil } },
			{ upsert: true, new: true, setDefaultsOnInsert: true }
		);
		// Une upsert concurrente peut renvoyer le document de l'autre cycle :
		// seul notre jeton prouve que le verrou est bien à nous.
		return lock && lock.token === token ? { token, lockedUntil } : null;
	} catch (error) {
		if (error?.code === 11000) return null;
		throw error;
	}
};

/** Libère uniquement le verrou détenu avec ce jeton. */
supplyWorkerLockSchema.statics.release = function (key, token) {
	if (!key || !token) return Promise.resolve({ deletedCount: 0 });
	return this.deleteOne({ key, token });
};

const SupplyWorkerLock = mongoose.model(
	"SupplyWorkerLock",
	supplyWorkerLockSchema
);

module.exports = SupplyWorkerLock;
module.exports.DEFAULT_LOCK_TTL_MS = DEFAULT_LOCK_TTL_MS;
