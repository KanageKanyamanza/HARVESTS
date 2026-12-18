/**
 * Routes pour les consommateurs
 */
import React from "react";

// Import des composants consumer (lazy loading)
// Programmes d'approvisionnement : tous les acheteurs sauf le producteur.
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
const ConsumerDashboard = React.lazy(
	() => import("../../../pages/dashboard/consumer/ConsumerDashboard.jsx"),
);
const Cart = React.lazy(
	() => import("../../../pages/dashboard/consumer/Cart.jsx"),
);
const Checkout = React.lazy(
	() => import("../../../pages/dashboard/consumer/Checkout.jsx"),
);
const OrderConfirmation = React.lazy(
	() => import("../../../pages/dashboard/consumer/OrderConfirmation.jsx"),
);
const OrderDetail = React.lazy(
	() => import("../../../pages/orders/OrderDetail.jsx"),
);
const Favorites = React.lazy(
	() => import("../../../pages/dashboard/consumer/Favorites.jsx"),
);
const OrderHistory = React.lazy(
	() => import("../../../pages/dashboard/consumer/OrderHistory.jsx"),
);
const Reviews = React.lazy(
	() => import("../../../pages/dashboard/consumer/Reviews.jsx"),
);
const Statistics = React.lazy(
	() => import("../../../pages/dashboard/consumer/Statistics.jsx"),
);
const ProfilePage = React.lazy(
	() => import("../../../pages/dashboard/common/ProfilePage"),
);
const SettingsPage = React.lazy(
	() => import("../../../pages/dashboard/common/SettingsPage"),
);
const NotificationsPage = React.lazy(
	() => import("../../../pages/dashboard/common/NotificationsPage"),
);
const Messages = React.lazy(() => import("../../../pages/Messages"));

export const consumerRoutes = [
	{
		path: "/consumer/dashboard",
		element: <ConsumerDashboard />,
		title: "Tableau de bord",
	},
	{
		path: "/consumer/programmes",
		element: <ProgramsList />,
		title: "Mes abonnements",
	},
	{
		path: "/consumer/programmes/nouveau",
		element: <ProgramCreate />,
		title: "Catalogue des paniers",
	},
	{
		path: "/consumer/programmes/nouveau/:basketId",
		element: <BasketSubscribe />,
		title: "Abonnement à un panier",
	},
	{
		path: "/consumer/programmes/:id",
		element: <ProgramDetail />,
		title: "Abonnement",
	},
	{
		path: "/consumer/cart",
		element: <Cart />,
		title: "Mon panier",
	},
	{
		path: "/consumer/checkout",
		element: <Checkout />,
		title: "Commande",
	},
	{
		path: "/consumer/orders/:orderId/confirmation",
		element: <OrderConfirmation />,
		title: "Confirmation de commande",
	},
	{
		path: "/consumer/orders/:orderId",
		element: <OrderDetail />,
		title: "Détails de la commande",
	},
	{
		path: "/consumer/favorites",
		element: <Favorites />,
		title: "Mes favoris",
	},
	{
		path: "/consumer/orders",
		element: <OrderHistory />,
		title: "Mes commandes",
	},
	{
		path: "/consumer/reviews",
		element: <Reviews />,
		title: "Mes avis",
	},
	{
		path: "/consumer/statistics",
		element: <Statistics />,
		title: "Statistiques",
	},
	{
		path: "/consumer/profile",
		element: <ProfilePage />,
		title: "Mon profil",
	},
	{
		path: "/consumer/settings",
		element: <SettingsPage />,
		title: "Paramètres",
	},
	{
		path: "/consumer/notifications",
		element: <NotificationsPage />,
		title: "Notifications",
	},
	{
		path: "/consumer/messages",
		element: <Messages />,
		title: "Messages",
	},
	{
		path: "/consumer/messages/:id",
		element: <Messages />,
		title: "Messages",
	},
];

export default consumerRoutes;
