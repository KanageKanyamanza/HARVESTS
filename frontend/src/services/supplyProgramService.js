// Jours 95-96 — service des écrans « Mon programme ».
// La base de l'URL est `/api/v1` (voir services/api.js) : toutes les routes
// passent par le garde-fou B2B du backend.
import { apiRequest } from "./api";

const BASE = "/supply-programs";

export const supplyProgramService = {
  list: () => apiRequest.get(BASE),
  create: (data) => apiRequest.post(BASE, data),
  get: (id) => apiRequest.get(`${BASE}/${id}`),
  history: (id) => apiRequest.get(`${BASE}/${id}/history`),
  setStatus: (id, status) => apiRequest.patch(`${BASE}/${id}/status`, { status }),
  updateOccurrence: (id, occurrenceId, lines) =>
    apiRequest.patch(`${BASE}/${id}/occurrences/${occurrenceId}`, { lines }),
  skipOccurrence: (id, occurrenceId) =>
    apiRequest.post(`${BASE}/${id}/occurrences/${occurrenceId}/skip`),
  // Jour 97 — marché professionnel : catalogue, fiche produit et ajout d'une
  // ligne en un geste. Les fournisseurs viennent de l'annuaire existant
  // (`restaurateurService.discoverSuppliers`), pas d'un nouvel annuaire.
  market: (params = {}) => apiRequest.get("/restaurateurs/market", { params }),
  marketProduct: (id) => apiRequest.get(`/restaurateurs/market/${id}`),
  addLine: (id, data) => apiRequest.post(`${BASE}/${id}/lines`, data),
};
