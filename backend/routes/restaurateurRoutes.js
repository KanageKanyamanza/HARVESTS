const express = require('express');
const restaurateurController = require('../controllers/restaurateurController');
const authMiddleware = require('../controllers/auth/authMiddleware');
const { uploadLimiter, fileTypeValidation, fileSizeValidation } = require('../middleware/security');

/**
 * @swagger
 * tags:
 *   name: Restaurateurs
 *   description: 🍽️ Gestion des restaurateurs
 */

const router = express.Router();

// Jour 89 — garde-fou de l'offre B2B (plans standard/premium, comptes de test
// exemptés). Posé uniquement sur les routes d'approvisionnement : le tableau
// de bord historique de vente de plats reste inchangé.
const b2bGuard = authMiddleware.requireB2bAccess;

/**
 * @swagger
 * /api/v1/restaurateurs:
 *   get:
 *     summary: Obtenir tous les restaurateurs (public)
 *     tags: [Restaurateurs]
 *     parameters:
 *       - in: query
 *         name: region
 *         schema:
 *           type: string
 *       - in: query
 *         name: cuisineType
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Liste des restaurateurs
 */
router.get('/', authMiddleware.isLoggedIn, restaurateurController.getAllRestaurateurs);

/**
 * @swagger
 * /api/v1/restaurateurs/search:
 *   get:
 *     summary: Rechercher des restaurateurs
 *     tags: [Restaurateurs]
 *     parameters:
 *       - in: query
 *         name: q
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Résultats de recherche
 */
router.get('/search', authMiddleware.isLoggedIn, restaurateurController.searchRestaurateurs);

/**
 * @swagger
 * /api/v1/restaurateurs/by-region/{region}:
 *   get:
 *     summary: Obtenir les restaurateurs par région
 *     tags: [Restaurateurs]
 *     parameters:
 *       - in: path
 *         name: region
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Liste des restaurateurs de la région
 */
router.get('/by-region/:region', authMiddleware.isLoggedIn, restaurateurController.getRestaurateursByRegion);

/**
 * @swagger
 * /api/v1/restaurateurs/by-cuisine/{cuisine}:
 *   get:
 *     summary: Obtenir les restaurateurs par type de cuisine
 *     tags: [Restaurateurs]
 *     parameters:
 *       - in: path
 *         name: cuisine
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Liste des restaurateurs pour ce type de cuisine
 */
router.get('/by-cuisine/:cuisine', authMiddleware.isLoggedIn, restaurateurController.getRestaurateursByCuisine);

// Toutes les routes 
// Protégées uniquement pour le préfixe /me afin de ne pas bloquer les routes publiques /:id*
router.use('/me', authMiddleware.protect);
router.use('/me', authMiddleware.restrictTo('restaurateur'));

/**
 * @swagger
 * /api/v1/restaurateurs/me/profile:
 *   get:
 *     summary: Obtenir mon profil restaurateur
 *     tags: [Restaurateurs]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Profil restaurateur
 */
router.get('/me/profile', restaurateurController.getMyProfile);

/**
 * @swagger
 * /api/v1/restaurateurs/me/dishes:
 *   get:
 *     summary: Obtenir mes plats (Restaurateur)
 *     tags: [Restaurateurs]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Liste de mes plats
 */
router.get('/me/dishes', restaurateurController.getMyDishes);

/**
 * @swagger
 * /api/v1/restaurateurs/me/products:
 *   get:
 *     summary: Obtenir mes produits (Restaurateur)
 *     tags: [Restaurateurs]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Liste de mes produits
 */
router.get('/me/products', restaurateurController.getMyProducts);

// Routes de lecture (autorisées sans vérification d'email)
router.get('/me/stats', restaurateurController.getStats);
router.get('/me/sales-analytics', restaurateurController.getSalesAnalytics);
router.get('/me/revenue-analytics', restaurateurController.getRevenueAnalytics);
router.get('/me/restaurant-info', restaurateurController.getRestaurantInfo);
router.get('/me/operating-hours', restaurateurController.getOperatingHours);
router.get('/me/procurement-needs', b2bGuard, restaurateurController.getProcurementNeeds);
router.get('/me/preferred-suppliers', b2bGuard, restaurateurController.getPreferredSuppliers);
router.get('/me/certifications', restaurateurController.getMyCertifications);
router.get('/me/kitchen-equipment', restaurateurController.getKitchenEquipment);
router.get('/me/storage-capacity', restaurateurController.getStorageCapacity);
router.get('/me/orders', restaurateurController.getMyOrders);
router.get('/me/orders/:orderId', restaurateurController.getMyOrder);
router.patch('/me/orders/:orderId/status', restaurateurController.updateOrderStatus);
router.get('/me/orders/:orderId/tracking', restaurateurController.trackOrder);
router.get('/me/contracts', b2bGuard, restaurateurController.getContracts);
router.get('/me/contracts/:contractId', b2bGuard, restaurateurController.getContract);
router.get('/me/payment-preferences', b2bGuard, restaurateurController.getPaymentPreferences);
router.get('/me/delivery-preferences', b2bGuard, restaurateurController.getDeliveryPreferences);
router.get('/me/reviews', restaurateurController.getMyReviews);
router.get('/me/stats', restaurateurController.getMyStats);
router.get('/me/purchase-analytics', b2bGuard, restaurateurController.getPurchaseAnalytics);
router.get('/me/supplier-performance', b2bGuard, restaurateurController.getSupplierPerformance);
router.get('/me/menu-planning', b2bGuard, restaurateurController.getMenuPlanning);
router.get('/me/procurement-forecasts', b2bGuard, restaurateurController.getProcurementForecasts);
router.get('/me/additional-services', b2bGuard, restaurateurController.getAdditionalServices);
router.get('/me/documents', restaurateurController.getMyDocuments);
router.get('/me/notifications', restaurateurController.getNotifications);
router.get('/me/stock-alerts', b2bGuard, restaurateurController.getStockAlerts);

// Routes pour découvrir les fournisseurs (producteurs et transformateurs)
// Connexion optionnelle : le sandbox dépend du visiteur connecté.
router.use('/suppliers', authMiddleware.isLoggedIn);
router.use('/suppliers', authMiddleware.requireB2bAccess);
router.get('/suppliers/discover', restaurateurController.discoverSuppliers);
router.get('/suppliers/search', restaurateurController.searchSuppliers);
router.get('/suppliers/:supplierId', restaurateurController.getSupplierDetails);

// Jour 97 — marché professionnel. Même garde que les programmes : tout
// acheteur sauf producteur, offre payante (comptes de test exemptés).
router.use('/market', authMiddleware.protect);
router.use('/market', authMiddleware.requireSupplyProgramAccess);
router.get('/market', restaurateurController.listMarketProducts);
router.get('/market/:productId', restaurateurController.getMarketProduct);

// Routes pour les plats (lecture autorisée sans vérification d'email)

// Routes d'écriture (nécessitent une vérification d'email)
// Appliquer requireVerification uniquement aux routes /me/* qui en ont besoin
// Exception : permettre la création de commandes même sans vérification d'email
router.use('/me', (req, res, next) => {
  // Permettre la création de commandes sans vérification d'email
  if (req.path === '/orders' && req.method === 'POST') {
    return next();
  }
  // Permettre la mise à jour des informations de base du profil sans
  // vérification d'email (cf. allowedActions du middleware requireVerification)
  if (req.path === '/profile' && req.method === 'PATCH') {
    return next();
  }
  return authMiddleware.requireVerification(req, res, next);
});

// Gestion du profil restaurateur
router.patch('/me/profile', restaurateurController.updateMyProfile);

// Gestion des plats
router.post('/me/dishes', restaurateurController.addDish);
router.patch('/me/dishes/:dishId', restaurateurController.updateDish);
router.delete('/me/dishes/:dishId', restaurateurController.deleteDish);

// Gestion des informations du restaurant
router.patch('/me/restaurant-info', restaurateurController.updateRestaurantInfo);

// Gestion des horaires d'ouverture
router.patch('/me/operating-hours', restaurateurController.updateOperatingHours);

// Gestion des besoins d'approvisionnement (offre B2B)
router.post('/me/procurement-needs', b2bGuard, restaurateurController.addProcurementNeed);

router.route('/me/procurement-needs/:needId')
  .patch(b2bGuard, restaurateurController.updateProcurementNeed)
  .delete(b2bGuard, restaurateurController.removeProcurementNeed);

// Gestion des fournisseurs préférés (offre B2B)
router.post('/me/preferred-suppliers', b2bGuard, restaurateurController.addPreferredSupplier);

router.route('/me/preferred-suppliers/:supplierId')
  .patch(b2bGuard, restaurateurController.updateSupplierRating)
  .delete(b2bGuard, restaurateurController.removePreferredSupplier);

// Gestion des certifications
router.post(
  '/me/certifications',
  uploadLimiter,
  restaurateurController.uploadCertificationDocument,
  fileTypeValidation(['application/pdf', 'image/jpeg', 'image/png']),
  fileSizeValidation(10 * 1024 * 1024), // 10MB
  restaurateurController.addCertification
);

router.route('/me/certifications/:certId')
  .patch(restaurateurController.updateCertification)
  .delete(restaurateurController.removeCertification);

// Gestion des équipements de cuisine
router.post('/me/kitchen-equipment', restaurateurController.addKitchenEquipment);

router.route('/me/kitchen-equipment/:equipmentId')
  .patch(restaurateurController.updateKitchenEquipment)
  .delete(restaurateurController.removeKitchenEquipment);

// Gestion de la capacité de stockage
router.patch('/me/storage-capacity', restaurateurController.updateStorageCapacity);

// Gestion des commandes d'approvisionnement (offre B2B)
router.post('/me/orders', b2bGuard, restaurateurController.createOrder);

router.route('/me/orders/:orderId')
  .patch(b2bGuard, restaurateurController.updateOrder)
  .delete(b2bGuard, restaurateurController.cancelOrder);

// Gestion des contrats avec fournisseurs (offre B2B)
router.post('/me/contracts', b2bGuard, restaurateurController.createContract);

router.route('/me/contracts/:contractId')
  .patch(b2bGuard, restaurateurController.updateContract)
  .delete(b2bGuard, restaurateurController.terminateContract);

// Gestion des préférences de paiement (offre B2B)
router.patch('/me/payment-preferences', b2bGuard, restaurateurController.updatePaymentPreferences);

// Gestion des préférences de livraison (offre B2B)
router.patch('/me/delivery-preferences', b2bGuard, restaurateurController.updateDeliveryPreferences);

// Évaluations et avis
router.post('/me/reviews', restaurateurController.createReview);

router.route('/me/reviews/:reviewId')
  .patch(restaurateurController.updateMyReview)
  .delete(restaurateurController.deleteMyReview);

// Planification des menus et prévisions
router.post('/me/menu-planning', b2bGuard, restaurateurController.createMenuPlan);

router.route('/me/menu-planning/:planId')
  .patch(b2bGuard, restaurateurController.updateMenuPlan)
  .delete(b2bGuard, restaurateurController.deleteMenuPlan);

// Gestion des prévisions d'approvisionnement (offre B2B)
router.post('/me/procurement-forecasts', b2bGuard, restaurateurController.createProcurementForecast);

// Services additionnels (offre B2B)
router.patch('/me/additional-services', b2bGuard, restaurateurController.updateAdditionalServices);

// Documents légaux
router.post(
  '/me/documents',
  uploadLimiter,
  restaurateurController.uploadDocument,
  fileTypeValidation(['application/pdf', 'image/jpeg', 'image/png']),
  fileSizeValidation(10 * 1024 * 1024), // 10MB
  restaurateurController.addDocument
);

// Notifications et alertes
router.patch('/me/notifications', restaurateurController.markNotificationsAsRead);

// Alertes de stock et approvisionnement (offre B2B)
router.post('/me/stock-alerts', b2bGuard, restaurateurController.createStockAlert);

router.route('/me/stock-alerts/:alertId')
  .patch(b2bGuard, restaurateurController.updateStockAlert)
  .delete(b2bGuard, restaurateurController.deleteStockAlert);

// Routes publiques pour profils individuels (MUST be after /me/*)
router.get('/dishes/:dishId', authMiddleware.isLoggedIn, restaurateurController.getDishDetail);
router.get('/:id', authMiddleware.isLoggedIn, restaurateurController.getRestaurateur);
router.get('/:id/dishes', authMiddleware.isLoggedIn, restaurateurController.getRestaurateurDishes);
router.get('/:id/products', authMiddleware.isLoggedIn, restaurateurController.getRestaurateurProducts);
router.get('/:id/reviews', authMiddleware.isLoggedIn, restaurateurController.getRestaurateurReviews);

module.exports = router;
