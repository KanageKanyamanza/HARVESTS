/**
 * Routes pour les producteurs
 */
import React from "react";

// Import des composants producer (lazy loading)
const ProducerDashboard = React.lazy(
	() => import("../../../pages/dashboard/producer/ProducerDashboardNew"),
);
const MyProducts = React.lazy(
	() => import("../../../pages/dashboard/producer/MyProducts"),
);
const AddProduct = React.lazy(
	() => import("../../../pages/dashboard/producer/AddProduct"),
);
const EditProduct = React.lazy(
	() => import("../../../pages/dashboard/producer/EditProduct"),
);
const Orders = React.lazy(
	() => import("../../../pages/dashboard/producer/Orders"),
);
const Stats = React.lazy(
	() => import("../../../pages/dashboard/producer/Stats"),
);
const ProducerReviews = React.lazy(
	() => import("../../../pages/dashboard/producer/ProducerReviews"),
);
const ProfilePage = React.lazy(
	() => import("../../../pages/dashboard/common/ProfilePage"),
);
const SettingsPage = React.lazy(
	() => import("../../../pages/dashboard/common/SettingsPage"),
);
const OrderDetail = React.lazy(
	() => import("../../../pages/orders/OrderDetail"),
);
const NotificationsPage = React.lazy(
	() => import("../../../pages/dashboard/common/NotificationsPage"),
);
const DocumentsPage = React.lazy(
	() => import("../../../pages/dashboard/common/DocumentsPage"),
);
const Messages = React.lazy(() => import("../../../pages/Messages"));
const CropAdvice = React.lazy(
	() => import("../../../pages/dashboard/producer/CropAdvice"),
);
const CropAdviceDetail = React.lazy(
	() => import("../../../pages/dashboard/producer/CropAdviceDetail"),
);
// Jour 99 — écrans de composition des paniers.
const BasketsList = React.lazy(
	() => import("../../../pages/dashboard/producer/BasketsList"),
);
const BasketEditor = React.lazy(
	() => import("../../../pages/dashboard/producer/BasketEditor"),
);
const BasketDetail = React.lazy(
	() => import("../../../pages/dashboard/producer/BasketDetail"),
);

export const producerRoutes = [
	{
		path: "/producer/dashboard",
		element: <ProducerDashboard />,
		title: "Tableau de bord",
	},
	{
		path: "/producer/messages",
		element: <Messages />,
		title: "Messages",
	},
	{
		path: "/producer/products",
		element: <MyProducts />,
		title: "Mes produits",
	},
	{
		path: "/producer/baskets",
		element: <BasketsList />,
		title: "Mes paniers",
	},
	{
		path: "/producer/baskets/new",
		element: <BasketEditor />,
		title: "Nouveau panier",
	},
	{
		path: "/producer/baskets/:id",
		element: <BasketDetail />,
		title: "Détail du panier",
	},
	{
		path: "/producer/baskets/:id/edit",
		element: <BasketEditor />,
		title: "Modifier le panier",
	},
	{
		path: "/producer/products/add",
		element: <AddProduct />,
		title: "Ajouter un produit",
	},
	{
		path: "/producer/products/edit/:id",
		element: <EditProduct />,
		title: "Modifier le produit",
	},
	{
		path: "/producer/orders",
		element: <Orders />,
		title: "Mes commandes",
	},
	{
		path: "/producer/orders/:id",
		element: <OrderDetail />,
		title: "Détails de la commande",
	},
	{
		path: "/producer/stats",
		element: <Stats />,
		title: "Statistiques",
	},
	{
		path: "/producer/profile",
		element: <ProfilePage />,
		title: "Mon profil",
	},
	{
		path: "/producer/settings",
		element: <SettingsPage />,
		title: "Paramètres",
	},
	{
		path: "/producer/reviews",
		element: <ProducerReviews />,
		title: "Avis reçus",
	},
	{
		path: "/producer/notifications",
		element: <NotificationsPage />,
		title: "Notifications",
	},
	{
		path: "/producer/documents",
		element: <DocumentsPage />,
		title: "Documents & Certifications",
	},
	{
		path: "/producer/crop-advice",
		element: <CropAdvice />,
		title: "Conseils agricoles",
	},
	{
		path: "/producer/crop-advice/:cropId",
		element: <CropAdviceDetail />,
		title: "Fiche culture",
	},
	{
		path: "/producer/messages/:id",
		element: <Messages />,
		title: "Messages",
	},
];

export default producerRoutes;
