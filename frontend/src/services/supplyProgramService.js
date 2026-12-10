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
};
