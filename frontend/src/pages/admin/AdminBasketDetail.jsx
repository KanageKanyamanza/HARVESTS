// Jour 99 — fiche d'un panier côté administration.
import React from "react";
import { basketService } from "../../services/basketService";
import { BasketDetailView } from "../dashboard/producer/BasketDetail";

const AdminBasketDetail = () => (
	<BasketDetailView service={basketService.admin} basePath="/admin/baskets" />
);

export default AdminBasketDetail;
