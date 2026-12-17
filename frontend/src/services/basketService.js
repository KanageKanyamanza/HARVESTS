// Jour 99 — service des écrans de composition des paniers.
// La base de l'URL reste `/api/v1` (voir services/api.js) : toutes les routes
// passent par le garde-fou B2B du backend. Les réponses ont la forme
// `{ status: "success", data: { basket } | { baskets } }`.
import { apiRequest } from "./api";

const scopedBaskets = (base) => ({
	list: (params = {}) => apiRequest.get(base, { params }),
	create: (data) => apiRequest.post(base, data),
	get: (id) => apiRequest.get(`${base}/${id}`),
	update: (id, data) => apiRequest.patch(`${base}/${id}`, data),
	setStatus: (id, status) => apiRequest.patch(`${base}/${id}/status`, { status }),
	duplicate: (id) => apiRequest.post(`${base}/${id}/duplicate`),
	remove: (id) => apiRequest.delete(`${base}/${id}`),
});

export const basketService = {
	producer: scopedBaskets("/producers/me/baskets"),
	admin: scopedBaskets("/admin/baskets"),
	// Catalogue acheteur : uniquement les paniers publiés.
	catalog: {
		list: (params = {}) => apiRequest.get("/baskets", { params }),
		get: (id) => apiRequest.get(`/baskets/${id}`),
		// Producteurs ayant au moins un panier publié (filtre du catalogue).
		producers: () => apiRequest.get("/baskets/producers"),
	},
};
