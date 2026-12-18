/**
 * Routes pour les restaurateurs
 */
import React from "react";

// Import des composants restaurateur (lazy loading)
const ProgramsList = React.lazy(
	() => import("../../../pages/dashboard/restaurateur/ProgramsList"),
);
const ProgramCreate = React.lazy(
	() => import("../../../pages/dashboard/restaurateur/ProgramCreate"),
);
const BasketSubscribe = React.lazy(
	() => import("../../../pages/dashboard/restaurateur/BasketSubscribe"),
);
const ProgramDetail = React.lazy(
	() => import("../../../pages/dashboard/restaurateur/ProgramDetail"),
);
// Jour 97 — marché professionnel.
const Market = React.lazy(
	() => import("../../../pages/dashboard/restaurateur/Market"),
);
const RestaurateurDashboard = React.lazy(
	() =>
		import("../../../pages/dashboard/restaurateur/RestaurateurDashboardNew"),
);
const RestaurateurOrders = React.lazy(
	() => import("../../../pages/dashboard/restaurateur/OrdersList"),
);
const RestaurateurCart = React.lazy(
	() => import("../../../pages/dashboard/consumer/Cart"),
);
const Checkout = React.lazy(
	() => import("../../../pages/dashboard/consumer/Checkout"),
);
const DishesManagement = React.lazy(
	() => import("../../../pages/dashboard/restaurateur/DishesManagement"),
);
const AddDish = React.lazy(
	() => import("../../../pages/dashboard/restaurateur/AddDish"),
);
const DishDetail = React.lazy(
	() => import("../../../pages/dashboard/restaurateur/DishDetail"),
);
const RestaurateurStats = React.lazy(
	() => import("../../../pages/dashboard/restaurateur/Stats"),
);
const RestaurateurReviews = React.lazy(
	() => import("../../../pages/dashboard/restaurateur/RestaurateurReviews"),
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
const OrderConfirmation = React.lazy(
	() => import("../../../pages/dashboard/consumer/OrderConfirmation"),
);
const NotificationsPage = React.lazy(
	() => import("../../../pages/dashboard/common/NotificationsPage"),
);
const DocumentsPage = React.lazy(
	() => import("../../../pages/dashboard/common/DocumentsPage"),
);
const Messages = React.lazy(() => import("../../../pages/Messages"));

export const restaurateurRoutes = [
	{
		path: "/restaurateur/dashboard",
		element: <RestaurateurDashboard />,
		title: "Tableau de bord",
	},
	{
		path: "/restaurateur/programmes",
		element: <ProgramsList />,
		title: "Mes abonnements",
	},
	{
		path: "/restaurateur/marche",
		element: <Market />,
		title: "Marché professionnel",
	},
	{
		path: "/restaurateur/programmes/nouveau",
		element: <ProgramCreate />,
		title: "Catalogue des paniers",
	},
	{
		path: "/restaurateur/programmes/nouveau/:basketId",
		element: <BasketSubscribe />,
		title: "Abonnement à un panier",
	},
	{
		path: "/restaurateur/programmes/:id",
		element: <ProgramDetail />,
		title: "Abonnement",
	},
	{
		path: "/restaurateur/messages",
		element: <Messages />,
		title: "Messages",
	},
	{
		path: "/restaurateur/dishes",
		element: <DishesManagement />,
		title: "Mes plats",
	},
	{
		path: "/restaurateur/dishes/add",
		element: <AddDish />,
		title: "Ajouter un plat",
	},
	{
		path: "/restaurateur/cart",
		element: <RestaurateurCart />,
		title: "Mon panier",
	},
	{
		path: "/restaurateur/checkout",
		element: <Checkout />,
		title: "Commande",
	},
	{
		path: "/restaurateur/dishes/:dishId",
		element: <DishDetail />,
		title: "Détails du plat",
	},
	{
		path: "/restaurateur/orders",
		element: <RestaurateurOrders />,
		title: "Mes commandes",
	},
	{
		path: "/restaurateur/orders/:id",
		element: <OrderDetail />,
		title: "Détails de la commande",
	},
	{
		path: "/restaurateur/orders/:orderId/confirmation",
		element: <OrderConfirmation />,
		title: "Confirmation de commande",
	},
	{
		path: "/restaurateur/stats",
		element: <RestaurateurStats />,
		title: "Statistiques",
	},
	{
		path: "/restaurateur/reviews",
		element: <RestaurateurReviews />,
		title: "Avis reçus",
	},
	{
		path: "/restaurateur/profile",
		element: <ProfilePage />,
		title: "Mon profil",
	},
	{
		path: "/restaurateur/settings",
		element: <SettingsPage />,
		title: "Paramètres",
	},
	{
		path: "/restaurateur/notifications",
		element: <NotificationsPage />,
		title: "Notifications",
	},
	{
		path: "/restaurateur/documents",
		element: <DocumentsPage />,
		title: "Documents & Certifications",
	},
	{
		path: "/restaurateur/messages/:id",
		element: <Messages />,
		title: "Messages",
	},
];

export default restaurateurRoutes;
