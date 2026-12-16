// Jour 99 — gestion des paniers côté administration (vue partagée avec le
// producteur ; seul le service et la base de navigation changent).
import React from "react";
import { basketService } from "../../services/basketService";
import { BasketsListView } from "../dashboard/producer/BasketsList";

const AdminBaskets = () => (
	<BasketsListView service={basketService.admin} basePath="/admin/baskets" />
);

export default AdminBaskets;
