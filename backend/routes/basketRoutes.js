/**
 * Jour 98 — catalogue des paniers pour les acheteurs.
 *
 * Même garde-fou que « Mon programme » : acheteur connecté (tout rôle sauf
 * producteur), offre B2B requise. Le service ne renvoie de toute façon que les
 * paniers `published`.
 */
const express = require("express");
const authMiddleware = require("../controllers/auth/authMiddleware");
const basketController = require("../controllers/supply/basketController");

const router = express.Router();

router.use(authMiddleware.protect, authMiddleware.requireSupplyProgramAccess);

router.get("/", basketController.listPublishedBaskets);
router.get("/producers", basketController.listPublishedProducers);
router.get("/:basketId", basketController.getPublishedBasket);

module.exports = router;
