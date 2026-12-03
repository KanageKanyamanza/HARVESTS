const mongoose = require("mongoose");

const subscriptionSchema = new mongoose.Schema(
	{
		user: {
			type: mongoose.Schema.Types.ObjectId,
			ref: "User",
			required: [true, "validation.user_required"],
			index: true,
		},
		planId: {
			type: String,
			required: [true, "validation.plan_required"],
			enum: ["gratuit", "standard", "premium"],
			index: true,
		},
		planName: {
			type: String,
			required: true,
		},
		billingPeriod: {
			type: String,
			required: true,
			enum: ["monthly", "annual"],
		},
		amount: {
			type: Number,
			required: true,
			min: 0,
		},
		currency: {
			type: String,
			default: "XAF",
		},
		status: {
			type: String,
			enum: ["pending", "active", "cancelled", "expired", "suspended"],
			default: "pending",
			index: true,
		},
		startDate: {
			type: Date,
			default: Date.now,
		},
		endDate: {
			type: Date,
		},
		nextBillingDate: {
			type: Date,
		},
		paymentMethod: {
			type: String,
			enum: ["cash", "paypal"],
			default: "cash",
		},
		paymentStatus: {
			type: String,
			enum: ["pending", "completed", "failed", "refunded"],
			default: "pending",
		},
		payment: {
			type: mongoose.Schema.Types.ObjectId,
			ref: "Payment",
		},
		autoRenew: {
			type: Boolean,
			default: true,
		},
		cancelledAt: {
			type: Date,
		},
		cancellationReason: {
			type: String,
		},
		metadata: {
			type: mongoose.Schema.Types.Mixed,
			default: {},
		},
	},
	{
		timestamps: true,
	},
);

// Index pour les requêtes fréquentes
subscriptionSchema.index({ user: 1, status: 1 });
subscriptionSchema.index({ planId: 1, status: 1 });
subscriptionSchema.index({ endDate: 1 });
subscriptionSchema.index({ nextBillingDate: 1 });

// Méthode pour calculer la date de fin.
// Audit Jour 89 : la référence par défaut est `startDate`, mais jamais dans le
// passé — un renouvellement après échéance produisait sinon une date de fin
// passée, qui révoquait l'accès B2B d'un paiement pourtant renouvelé. Pour un
// renouvellement anticipé, l'appelant passe explicitement la fin courante
// (`calculateEndDate(endDate)`) afin de prolonger la période en cours.
subscriptionSchema.methods.calculateEndDate = function (from = null) {
	const now = new Date();
	const start = this.startDate ? new Date(this.startDate) : null;
	const reference = from ? new Date(from) : start || now;
	const base = reference.getTime() > now.getTime() ? reference : now;
	const months = this.billingPeriod === "annual" ? 12 : 1;
	const endDate = new Date(base);
	endDate.setMonth(endDate.getMonth() + months);
	return endDate;
};

// Méthode pour calculer la prochaine date de facturation
subscriptionSchema.methods.calculateNextBillingDate = function () {
	if (!this.autoRenew || this.status !== "active") {
		return null;
	}
	const now = new Date();
	const lastBilling = new Date(
		this.nextBillingDate || this.startDate || now
	);
	const base =
		lastBilling.getTime() > now.getTime() ? lastBilling : now;
	const months = this.billingPeriod === "annual" ? 12 : 1;
	const nextDate = new Date(base);
	nextDate.setMonth(nextDate.getMonth() + months);
	return nextDate;
};

// Pré-save hook pour calculer les dates
subscriptionSchema.pre("save", function (next) {
	if (this.isNew && !this.endDate) {
		this.endDate = this.calculateEndDate();
	}
	if (this.isNew && !this.nextBillingDate && this.status === "active") {
		this.nextBillingDate = this.calculateNextBillingDate();
	}
	next();
});

// Jour 89 — post-save : recopie les fonctionnalités du plan actif et retire
// l'accès B2B dès que l'abonnement n'est plus actif (résiliation ou expiration
// par `save()`). Sans ce retour à `limited`, un ex-plan standard garderait
// l'accès indéfiniment. Fonction nommée pour être testable sans base.
async function syncUserFeatures(doc) {
	const User = mongoose.model("User");

	// Jour 89 (audit) : un abonnement encore marqué `active` mais dont la date
	// de fin est dépassée ne doit pas re-grantir l'accès B2B à l'occasion d'une
	// sauvegarde quelconque (renouvellement automatique, métadonnées…).
	const expiredByDate =
		doc.endDate && new Date(doc.endDate).getTime() < Date.now();

	if (doc.status !== "active" || expiredByDate) {
		await User.findByIdAndUpdate(doc.user, {
			$set: { "subscriptionFeatures.b2bAccess": "limited" },
		});
		return;
	}

	const plans = doc.constructor.getAvailablePlans();
	const plan = plans[doc.planId];

	if (plan && plan.features) {
		await User.findByIdAndUpdate(doc.user, {
			$set: {
				"subscriptionFeatures.planId": doc.planId,
				"subscriptionFeatures.maxProducts": plan.features.maxProducts,
				"subscriptionFeatures.maxWeeklyOrders": plan.features.maxWeeklyOrders,
				"subscriptionFeatures.trustBadge": plan.features.trustBadge,
				"subscriptionFeatures.trustBadgeType":
					plan.features.trustBadgeType || "none",
				"subscriptionFeatures.b2bAccess": plan.features.b2bAccess,
				"subscriptionFeatures.supportLevel": plan.features.support,
				"subscriptionFeatures.storeType": plan.features.storePage,
			},
		});
	}
}

subscriptionSchema.post("save", syncUserFeatures);

// Méthode statique pour obtenir les plans disponibles
subscriptionSchema.statics.getAvailablePlans = function () {
	return {
		gratuit: {
			id: "gratuit",
			name: "Gratuit",
			monthlyPrice: 0,
			annualPrice: 0,
			features: {
				maxProducts: 5,
				maxWeeklyOrders: 5,
				storePage: "basique",
				trustBadge: false,
				featured: false,
				stats: "none",
				b2bAccess: "limited",
				support: "standard",
			},
		},
		standard: {
			id: "standard",
			name: "Standard",
			monthlyPrice: 3000,
			annualPrice: 25000,
			features: {
				maxProducts: 15,
				maxWeeklyOrders: 15,
				storePage: "personnalisée",
				trustBadge: true,
				trustBadgeType: "certified",
				featured: "categories",
				stats: "basic",
				b2bAccess: "medium",
				support: "priority",
			},
		},
		premium: {
			id: "premium",
			name: "Premium",
			monthlyPrice: 10000,
			annualPrice: 75000,
			features: {
				maxProducts: -1, // Illimité
				maxWeeklyOrders: -1, // Illimité
				storePage: "premium_url",
				trustBadge: true,
				trustBadgeType: "label",
				featured: "home_ads",
				stats: "advanced",
				b2bAccess: "priority",
				support: "vip",
			},
		},
	};
};

// Jour 89 — expiration en masse : updateMany contourne les hooks post-save,
// donc on réinitialise explicitement l'accès B2B des utilisateurs touchés.
// Même effet que syncUserFeatures pour un abonnement non actif.
subscriptionSchema.statics.expireOverdue = async function (now = new Date()) {
	const expiredSubs = await this.find({
		status: "active",
		endDate: { $lt: now },
	}).select("user");

	if (expiredSubs.length === 0) {
		return { modifiedCount: 0 };
	}

	const userIds = expiredSubs
		.map((sub) => sub.user)
		.filter(Boolean);

	const result = await this.updateMany(
		{
			status: "active",
			endDate: { $lt: now },
		},
		{
			$set: { status: "expired" },
		}
	);

	if (userIds.length > 0) {
		const User = mongoose.model("User");
		await User.updateMany(
			{ _id: { $in: userIds } },
			{ $set: { "subscriptionFeatures.b2bAccess": "limited" } }
		);
	}

	return result;
};

const Subscription = mongoose.model("Subscription", subscriptionSchema);

Subscription.syncUserFeatures = syncUserFeatures;

module.exports = Subscription;
