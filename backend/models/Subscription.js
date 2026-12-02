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

// Méthode pour calculer la date de fin
subscriptionSchema.methods.calculateEndDate = function () {
	const start = this.startDate || new Date();
	const months = this.billingPeriod === "annual" ? 12 : 1;
	const endDate = new Date(start);
	endDate.setMonth(endDate.getMonth() + months);
	return endDate;
};

// Méthode pour calculer la prochaine date de facturation
subscriptionSchema.methods.calculateNextBillingDate = function () {
	if (!this.autoRenew || this.status !== "active") {
		return null;
	}
	const lastBilling = this.nextBillingDate || this.startDate || new Date();
	const months = this.billingPeriod === "annual" ? 12 : 1;
	const nextDate = new Date(lastBilling);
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

	if (doc.status !== "active") {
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
