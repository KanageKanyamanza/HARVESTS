// Jour 99 — composition d'un panier côté administration. Le catalogue couvre
// tous les producteurs et peut être filtré par producteur.
import React from "react";
import { adminService } from "../../services/adminService";
import { basketService } from "../../services/basketService";
import { BasketEditorForm } from "../dashboard/producer/BasketEditor";

const adminCatalog = {
	search: async (params) => {
		const response = await adminService.getProducts({
			status: "approved",
			limit: 100,
			...params,
		});
		return response?.data?.products || response?.products || response || [];
	},
	get: async (productId) => {
		const response = await adminService.getProductById(productId);
		const payload = response?.data;
		return payload?.data?.product || payload?.product || payload || null;
	},
	withProducerFilter: true,
};

const AdminBasketEditor = () => (
	<BasketEditorForm
		service={basketService.admin}
		catalog={adminCatalog}
		basePath="/admin/baskets"
	/>
);

export default AdminBasketEditor;
