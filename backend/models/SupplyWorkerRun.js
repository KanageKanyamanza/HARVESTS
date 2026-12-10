/**
 * Jour 94 — journal d'exécution du worker d'approvisionnement.
 *
 * Une entrée par cycle : créée en `running` avant le travail, fermée en
 * `success` ou `failed` avec les compteurs et la durée. Même un cycle tué
 * laisse une trace `running` qui signale un rattrapage à faire.
 */
const mongoose = require("mongoose");

const WORKER_RUN_STATUSES = Object.freeze(["running", "success", "failed"]);

const workerCountsSchema = new mongoose.Schema(
	{
		generated: { type: Number, default: 0 },
		frozen: { type: Number, default: 0 },
		reminded: { type: Number, default: 0 },
		skipped: { type: Number, default: 0 },
		failed: { type: Number, default: 0 },
	},
	{ _id: false }
);

const supplyWorkerRunSchema = new mongoose.Schema(
	{
		status: {
			type: String,
			enum: {
				values: WORKER_RUN_STATUSES,
				message: "validation.supply_worker_status_invalid",
			},
			default: "running",
		},
		startedAt: {
			type: Date,
			required: [true, "validation.supply_worker_started_required"],
			default: Date.now,
		},
		finishedAt: { type: Date, default: null },
		durationMs: { type: Number, default: 0 },
		counts: { type: workerCountsSchema, default: () => ({}) },
		error: { type: String, default: null },
	},
	{ timestamps: true }
);

supplyWorkerRunSchema.index({ startedAt: -1 });

const SupplyWorkerRun = mongoose.model(
	"SupplyWorkerRun",
	supplyWorkerRunSchema
);

module.exports = SupplyWorkerRun;
module.exports.WORKER_RUN_STATUSES = WORKER_RUN_STATUSES;
