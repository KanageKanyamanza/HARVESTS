const path = require("path");
const express = require("express");
const cookieParser = require("cookie-parser");
const morgan = require("morgan");

// Importation des middlewares de sécurité
const {
	helmet,
	cors,
	mongoSanitize,
	xss,
	hpp,
	compression,
	globalLimiter,
	suspiciousActivityLogger,
	validateObjectId,
	csrfProtection,
	ensureCsrfCookie,
} = require("./middleware/security");

// Importation des routes
const authRoutes = require("./routes/authRoutes");
const adminAuthRoutes = require("./routes/adminAuthRoutes");
const adminRoutes = require("./routes/adminRoutes");
const adminManagementRoutes = require("./routes/adminManagementRoutes");
const userRoutes = require("./routes/userRoutes");
const profileRoutes = require("./routes/profileRoutes");
const producerRoutes = require("./routes/producerRoutes");
const publicProducerRoutes = require("./routes/publicProducerRoutes");
const transformerRoutes = require("./routes/transformerRoutes");
const consumerRoutes = require("./routes/consumerRoutes");
const restaurateurRoutes = require("./routes/restaurateurRoutes");
// Jours 95-96 — écrans « Mon programme » (garde-fou B2B dans le routeur).
const supplyProgramRoutes = require("./routes/supplyProgramRoutes");
// Jour 98 — catalogue des paniers publiés (garde-fou B2B dans le routeur).
const basketRoutes = require("./routes/basketRoutes");
const exporterRoutes = require("./routes/exporterRoutes");
const transporterRoutes = require("./routes/transporterRoutes");

// Importation des gestionnaires d'erreur
const AppError = require("./utils/appError");
const globalErrorHandler = require("./middleware/errorHandler");

// Importation de Swagger
const { setupSwagger } = require("./config/swagger");

// Importation i18n
const { detectLanguage } = require("./config/i18n");
const i18nResponse = require("./middleware/i18nResponse");

const app = express();

// Webhook payin AfriBaPay (Jour 77) : import en tête — le chemin est figé côté
// service (il sert aussi à composer la notify_url envoyée à AfriBaPay au
// Jour 76), et la route est montée plus bas AVANT express.json.
const { AFRIBAPAY_WEBHOOK_PATH } = require("./services/payment/paymentAfribapayService");
const afribapayWebhookRoutes = require("./routes/afribapayWebhookRoutes");

// Webhook payout AfriBaPay (Jour 82) : même traitement que le payin — chemin
// figé dans config/afribapay.js (déjà annoncé dans la notify_url du payout),
// monté AVANT express.json pour la signature sur le corps brut.
const { AFRIBAPAY_PAYOUT_WEBHOOK_PATH } = require("./config/afribapay");
const afribapayPayoutWebhookRoutes = require("./routes/afribapayPayoutWebhookRoutes");

// Configuration du proxy de confiance pour les headers X-Forwarded-*
app.set("trust proxy", 1);

// Configuration du moteur de template Pug pour les emails
app.set("view engine", "pug");
app.set("views", path.join(__dirname, "views"));

// ============================================
// MIDDLEWARES GLOBAUX
// ============================================

// Compression des réponses (doit être l'un des premiers pour tout compresser)
app.use(compression);

// Sécurité - Headers HTTP (Helmet)
app.use(helmet);

// CORS - Cross Origin Resource Sharing
app.use(cors);

// Logging des requêtes en développement
if (process.env.NODE_ENV === "development") {
	app.use(morgan("dev"));
}

// Limiteur de taux global
app.use("/api", globalLimiter);

// Webhook payin AfriBaPay (Jour 77) : monté AVANT express.json — la signature
// (utils/afribapaySignature.js) se vérifie sur le corps BRUT (en-tête
// Afribapay-Sign = HMAC-SHA256 hexadécimal des octets exacts envoyés, pas
// d'une ré-serialisation JSON). Ce parser enregistre le buffer dans
// req.rawBody puis marque le corps comme lu : le express.json global
// ci-dessous passe son tour pour cette requête, et les middlewares suivants
// (mongoSanitize, csrfProtection — qui exempt déjà tout chemin /webhook)
// opèrent sur un corps déjà parsé et validé par signature.
app.use(AFRIBAPAY_WEBHOOK_PATH, express.json({ limit: "64kb", verify: (req, _res, buf) => { req.rawBody = buf; } }));
app.use(AFRIBAPAY_WEBHOOK_PATH, afribapayWebhookRoutes);

// Webhook payout AfriBaPay (Jour 82) : mêmes garanties (corps brut préservé
// avant express.json), chemin distinct de celui du payin.
app.use(AFRIBAPAY_PAYOUT_WEBHOOK_PATH, express.json({ limit: "64kb", verify: (req, _res, buf) => { req.rawBody = buf; } }));
app.use(AFRIBAPAY_PAYOUT_WEBHOOK_PATH, afribapayPayoutWebhookRoutes);

// Parser le body des requêtes
app.use(express.json({ limit: "10mb" })); // Limite la taille du body pour les uploads
app.use(express.urlencoded({ extended: true, limit: "10mb" }));
app.use(cookieParser());

// Générer un token CSRF côté client si nécessaire
app.use(ensureCsrfCookie);

// Middleware de timeout pour les requêtes longues (comme l'envoi d'emails)
app.use((req, res, next) => {
	// Timeout de 3 minutes pour les routes d'authentification
	if (req.path.startsWith("/api/v1/auth/")) {
		req.setTimeout(180000); // 3 minutes
		res.setTimeout(180000);
	}
	next();
});

// Servir les fichiers statiques du backend
app.use(express.static(path.join(__dirname, "public")));

// Nettoyage des données contre les attaques NoSQL injection
app.use(mongoSanitize);

// Nettoyage des données contre les attaques XSS
app.use(xss);

// Prévention de la pollution des paramètres HTTP
app.use(hpp);

// Nettoyage des données contre les attaques NoSQL injection
app.use(mongoSanitize);

// Logging des activités suspectes
app.use(suspiciousActivityLogger);

// Protection CSRF pour les routes POST/PUT/PATCH/DELETE
app.use(csrfProtection);

// Validation des IDs MongoDB dans les paramètres
app.use(validateObjectId);

// Détection de la langue
app.use(detectLanguage);

// Middleware pour réponses bilingues
app.use(i18nResponse);

// DOCUMENTATION API SWAGGER
setupSwagger(app);

// ROUTES DE L'API

/**
 * @swagger
 * /api/v1/health:
 *   get:
 *     summary: Vérifier l'état de l'API
 *     tags: [Health]
 *     responses:
 *       200:
 *         description: API opérationnelle
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   example: success
 *                 message:
 *                   type: string
 *                   example: API Harvests fonctionnelle
 *                 timestamp:
 *                   type: string
 *                   format: date-time
 *                 environment:
 *                   type: string
 *                   example: development
 *                 version:
 *                   type: string
 *                   example: 1.0.0
 */
app.get("/api/v1/health", (req, res) => {
	res.status(200).json({
		status: "success",
		message: "API Harvests fonctionnelle",
		timestamp: new Date().toISOString(),
		environment: process.env.NODE_ENV,
		version: process.env.API_VERSION || "1.0.0",
	});
});

// Routes d'authentification
app.use("/api/v1/auth", authRoutes);

// Routes d'authentification admin
app.use("/api/v1/admin/auth", adminAuthRoutes);

// Routes admin
app.use("/api/v1/admin", adminRoutes);

// Routes de gestion des administrateurs
app.use("/api/v1/admin-management", adminManagementRoutes);

// Routes utilisateurs génériques
app.use("/api/v1/users", userRoutes);
app.use("/api/v1/profiles", profileRoutes);

// Routes spécialisées par type d'utilisateur
app.use("/api/v1/producers", producerRoutes);
app.use("/api/v1/public/producers", publicProducerRoutes);
app.use("/api/v1/transformers", transformerRoutes);
app.use("/api/v1/consumers", consumerRoutes);
app.use("/api/v1/restaurateurs", restaurateurRoutes);
app.use("/api/v1/supply-programs", supplyProgramRoutes);
app.use("/api/v1/baskets", basketRoutes);
app.use("/api/v1/exporters", exporterRoutes);
app.use("/api/v1/transporters", transporterRoutes);

// Routes pour les ressources communes
const productRoutes = require("./routes/productRoutes");
const orderRoutes = require("./routes/orderRoutes");
const reviewRoutes = require("./routes/reviewRoutes");
const messageRoutes = require("./routes/messageRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const paymentRoutes = require("./routes/paymentRoutes");
const subscriptionRoutes = require("./routes/subscriptionRoutes");
const uploadRoutes = require("./routes/uploadRoutes");
const blogRoutes = require("./routes/blogRoutes");
const blogVisitorRoutes = require("./routes/blogVisitorRoutes");
const chatRoutes = require("./routes/chatRoutes");
const contactRoutes = require("./routes/contactRoutes");
const seoRoutes = require("./routes/seoRoutes");
const newsletterRoutes = require("./routes/newsletterRoutes");
const mailingContactRoutes = require("./routes/mailingContactRoutes");
const languageUsageRoutes = require("./routes/languageUsageRoutes");

app.use("/api/v1/products", productRoutes);
app.use("/api/v1/orders", orderRoutes);
app.use("/api/v1/reviews", reviewRoutes);
app.use("/api/v1/messages", messageRoutes);
app.use("/api/v1/notifications", notificationRoutes);
app.use("/api/v1/payments", paymentRoutes);
app.use("/api/v1/subscriptions", subscriptionRoutes);
app.use("/api/v1/upload", uploadRoutes);
app.use("/api/v1/blogs", blogRoutes);
app.use("/api/v1/blog-visitors", blogVisitorRoutes);
app.use("/api/v1/chat", chatRoutes);
app.use("/api/v1/contact", contactRoutes);
app.use("/api/v1/newsletter", newsletterRoutes);
app.use("/api/v1/mailing-contacts", mailingContactRoutes);

// Jour 73 (lancement bilingue) : relevé des bascules fr/en, sans
// authentification — voir controllers/languageUsageController.js
app.use("/api/v1/language-usage", languageUsageRoutes);

// Routes SEO (sitemap et robots.txt)
app.use("/", seoRoutes);

// Routes à implémenter plus tard
// app.use('/api/v1/deliveries', deliveryRoutes);
// app.use('/api/v1/analytics', analyticsRoutes);
// app.use('/api/v1/admin', adminRoutes);

// Route racine pour vérifier que l'API est en ligne
app.get("/", (req, res) => {
	res.status(200).json({
		status: "success",
		message: "API Harvests opérationnelle",
		timestamp: new Date().toISOString(),
		version: process.env.API_VERSION || "1.0.0",
		environment: process.env.NODE_ENV || "development",
	});
});

// Route de fallback pour les chemins non API
// IMPORTANT: Cette route doit être la dernière pour ne pas intercepter les routes API
app.get("*", (req, res) => {
	// Ne pas intercepter les routes API - elles sont gérées par les routeurs spécifiques
	if (req.path.startsWith("/api/")) {
		return res.status(404).json({
			status: "error",
			message: `Route API non trouvée: ${req.originalUrl}`,
			path: req.path,
			method: req.method,
		});
	}

	return res.status(404).json({
		status: "error",
		message: `Ressource non trouvée: ${req.originalUrl}`,
	});
});

// Gestionnaire d'erreur global
app.use(globalErrorHandler);

module.exports = app;
