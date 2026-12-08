const express = require('express');
const productController = require('../controllers/productController');
const authMiddleware = require('../controllers/auth/authMiddleware');
const { uploadLimiter, fileTypeValidation, fileSizeValidation } = require('../middleware/security');

const router = express.Router();

// ============================================
// ROUTES PUBLIQUES
// ============================================

/**
 * @swagger
 * /api/v1/products:
 *   get:
 *     summary: Obtenir tous les produits avec filtres et recherche intelligente
 *     description: |
 *       Liste paginée de produits avec :
 *       - **Recherche intelligente** : Gère pluriel/singulier et localisation
 *       - **Filtres avancés** : Catégorie, prix, région, méthode de culture
 *       - **Détection géographique** : "tomates Dakar" filtre automatiquement
 *     tags: [Products]
 *     parameters:
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *         description: |
 *           Recherche textuelle avec détection géographique :
 *           - "tomates" → recherche flexible (tomate/tomates)
 *           - "tomates Dakar" → filtre par localisation
 *           - "légumes Yaoundé" → légumes à Yaoundé
 *         example: "tomates Dakar"
 *       - in: query
 *         name: category
 *         schema:
 *           type: string
 *         description: Filtrer par catégorie
 *       - in: query
 *         name: region
 *         schema:
 *           type: string
 *         description: Filtrer par région
 *       - in: query
 *         name: minPrice
 *         schema:
 *           type: number
 *         description: Prix minimum
 *       - in: query
 *         name: maxPrice
 *         schema:
 *           type: number
 *         description: Prix maximum
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *         description: Numéro de page
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *         description: Nombre de résultats par page
 *     responses:
 *       200:
 *         description: Liste de produits
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   example: success
 *                 results:
 *                   type: number
 *                   example: 50
 *                 data:
 *                   type: object
 *                   properties:
 *                     products:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/Product'
 *                     total:
 *                       type: number
 *                       example: 50
 *                     page:
 *                       type: number
 *                       example: 1
 *                     totalPages:
 *                       type: number
 *                       example: 3
 */
router.get('/', authMiddleware.isLoggedIn, productController.getAllProducts);

// Obtenir les produits basés sur la localisation de l'utilisateur
router.get('/location-based', authMiddleware.isLoggedIn, productController.getProductsByLocation);

// Obtenir les ventes flash
router.get('/flash-sales', authMiddleware.isLoggedIn, productController.getFlashSales);

/**
 * @swagger
 * /api/v1/products/search:
 *   get:
 *     summary: Recherche avancée de produits avec détection géographique
 *     description: |
 *       Recherche intelligente de produits avec :
 *       - **Gestion pluriel/singulier** : "tomates" trouve aussi "tomate"
 *       - **Détection de localisation** : "tomates à Dakar" filtre par ville
 *       - **Recherche flexible** : Insensible à la casse et aux accents
 *       - **Villes supportées** : Dakar, Yaoundé, Douala, Thiès, Saint-Louis, etc.
 *     tags: [Products]
 *     parameters:
 *       - in: query
 *         name: q
 *         required: true
 *         schema:
 *           type: string
 *         description: |
 *           Terme de recherche. Peut inclure une localisation :
 *           - "tomates" → recherche tous les produits contenant "tomate" ou "tomates"
 *           - "tomates à Dakar" → recherche les tomates à Dakar
 *           - "Dakar" → tous les produits de Dakar
 *         example: "tomates à Dakar"
 *       - in: query
 *         name: category
 *         schema:
 *           type: string
 *         description: Filtrer par catégorie
 *         example: "vegetables"
 *       - in: query
 *         name: minPrice
 *         schema:
 *           type: number
 *         description: Prix minimum
 *       - in: query
 *         name: maxPrice
 *         schema:
 *           type: number
 *         description: Prix maximum
 *     responses:
 *       200:
 *         description: Produits trouvés
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   example: success
 *                 results:
 *                   type: number
 *                   example: 15
 *                 data:
 *                   type: object
 *                   properties:
 *                     products:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/Product'
 *       400:
 *         description: Paramètre de recherche invalide
 *       404:
 *         description: Aucun produit trouvé
 */
router.get('/search', authMiddleware.isLoggedIn, productController.searchProducts);

// Produits en vedette
router.get('/featured', authMiddleware.isLoggedIn, productController.getFeaturedProducts);

// Nouveaux produits
router.get('/new', authMiddleware.isLoggedIn, productController.getNewProducts);

// Catégories de produits
router.get('/categories', authMiddleware.isLoggedIn, productController.getCategories);

// Produits par catégorie
router.get('/category/:category', authMiddleware.isLoggedIn, productController.getProductsByCategory);

// Produit par ID ou slug
router.get('/:id', authMiddleware.isLoggedIn, productController.getProduct);

// ============================================
// ROUTES PROTÉGÉES - PRODUCTEUR
// ============================================

// Authentification requise
router.use(authMiddleware.protect);

// Restriction aux producteurs uniquement
router.use('/my', authMiddleware.restrictTo('producer'));
router.use('/my', authMiddleware.requireVerification);

// Gestion des produits du producteur
router.route('/my')
  .get(productController.getMyProducts)
  .post(
    uploadLimiter,
    productController.uploadProductImages,
    fileTypeValidation(['image/jpeg', 'image/png', 'image/webp']),
    fileSizeValidation(5 * 1024 * 1024), // 5MB par image
    productController.resizeProductImages,
    productController.createProduct
  );

// Gestion d'un produit spécifique du producteur
router.route('/my/:id')
  .get(productController.getMyProduct)
  .patch(productController.updateMyProduct)
  .delete(productController.deleteMyProduct);

// Gestion des variantes de produit
router.route('/my/:id/variants')
  .post(productController.addVariant);

router.route('/my/:id/variants/:variantId')
  .patch(productController.updateVariant)
  .delete(productController.deleteVariant);

// Mise à jour du stock
router.patch('/my/:id/stock', productController.updateStock);

// Statistiques des produits du producteur
router.get('/my/stats/overview', productController.getMyProductStats);

// Saisonnalité d'un de mes produits (Jour 92)
router.route('/my/:id/seasonality')
  .get(productController.getMyProductSeasonality)
  .put(productController.updateMyProductSeasonality);

// ============================================
// ROUTES ADMIN
// ============================================

router.use(authMiddleware.restrictTo('admin'));

// Modération des produits en attente
router.get('/pending', productController.getPendingProducts);
router.patch('/:id/approve', productController.approveProduct);
router.patch('/:id/reject', productController.rejectProduct);

// Gestion des produits en vedette
router.patch('/:id/feature', productController.featureProduct);
router.patch('/:id/unfeature', productController.unfeatureProduct);

// Saisonnalité, côté admin (Jour 92)
router.route('/:id/seasonality')
  .get(productController.getProductSeasonality)
  .put(productController.updateProductSeasonality);

module.exports = router;
