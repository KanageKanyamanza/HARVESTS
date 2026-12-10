/**
 * Jours 95-96 — routes « Mon programme ».
 *
 * Toutes les routes exigent un compte connecté disposant de l'accès B2B
 * (garde-fou du Jour 89). Le service filtre en plus chaque lecture/écriture
 * par le compte propriétaire : un identifiant connu ne suffit pas à ouvrir le
 * programme d'un autre restaurant.
 */
const express = require("express");
const authMiddleware = require("../controllers/auth/authMiddleware");
const programController = require("../controllers/supply/supplyProgramController");

const router = express.Router();

router.use(authMiddleware.protect, authMiddleware.requireB2bAccess);

router.get("/", programController.listPrograms);
router.post("/", programController.createProgram);
router.get("/:id", programController.getProgram);
router.get("/:id/history", programController.getHistory);
router.patch("/:id/status", programController.setStatus);
router.patch("/:id/occurrences/:occurrenceId", programController.updateOccurrence);
router.post("/:id/occurrences/:occurrenceId/skip", programController.skipOccurrence);

module.exports = router;
