import { getCountryName } from "./countryMapper";
import { DEFAULT_CURRENCY, CURRENCIES } from "../config/currencies";
import i18n from "./i18n";
import { toPlainText } from "./textHelpers";

export const normalizeUnit = (unit) => {
	if (!unit) return "unité";
	const unitMap = {
		unit: "unité",
		bunch: "botte",
		bag: "sac",
		// Jour 90 : `cagette` est l'unité normalisée (alias `box`/`caisse`).
		box: "cagette",
		caisse: "cagette",
		piece: "pièce",
		pieces: "pièce",
		pièces: "pièce",
		tonnes: "tonne",
	};
	return unitMap[unit.toLowerCase()] || unit;
};

// Jour 90 — informations d'unité de vente. Le backend expose `saleUnitInfo`
// (virtual) ; le repli couvre les produits mis en cache ou renvoyés par une
// ancienne réponse d'API, sans casser les produits historiques.
export const getSaleUnitInfo = (product) => {
	const info = product?.saleUnitInfo;
	if (info && typeof info === "object") {
		return {
			unit: info.unit || normalizeUnit(product?.unit),
			conversionFactorKg:
				Number.isFinite(Number(info.conversionFactorKg)) && Number(info.conversionFactorKg) > 0
					? Number(info.conversionFactorKg)
					: 1,
			minimumOrderQuantity:
				Number.isFinite(Number(info.minimumOrderQuantity)) && Number(info.minimumOrderQuantity) >= 0
					? Number(info.minimumOrderQuantity)
					: 0,
			hasSaleUnit: Boolean(info.hasSaleUnit),
		};
	}
	return {
		unit: normalizeUnit(product?.unit),
		conversionFactorKg:
			Number.isFinite(Number(product?.conversionFactor)) && Number(product?.conversionFactor) > 0
				? Number(product?.conversionFactor)
				: 1,
		minimumOrderQuantity:
			Number.isFinite(Number(product?.minimumOrderQuantity)) && Number(product?.minimumOrderQuantity) >= 0
				? Number(product?.minimumOrderQuantity)
				: 0,
		hasSaleUnit: false,
	};
};

// Fonction utilitaire pour formater l'unité avec pluriel approprié
export const formatUnit = (quantity, unit) => {
	const unitValue = normalizeUnit(unit);
	const unitsNoPlural = [
		"kg",
		"g",
		"L",
		"ml",
		"m³",
		"m²",
		"cm",
		"mm",
		"tons",
		"tonnes",
	];

	if (unitsNoPlural.includes(unitValue)) {
		return unitValue;
	}
	return quantity > 1 ? `${unitValue}s` : unitValue;
};

const isValidVendorName = (value) => {
	if (!value) return false;
	const name = String(value).trim();
	if (!name) return false;
	return !/^(à|a)\s*compl[eé]ter$/i.test(name);
};

// Fonction utilitaire pour obtenir le nom du vendeur
export const getVendorName = (vendor) => {
	if (!vendor) return "";
	const shopName = vendor.shopInfo?.shopName;
	const candidateNames = [
		shopName,
		vendor.farmName,
		vendor.companyName,
		vendor.restaurantName,
		vendor.businessName,
		`${vendor.firstName || ""} ${vendor.lastName || ""}`.trim(),
	];

	for (const name of candidateNames) {
		if (isValidVendorName(name)) {
			return name;
		}
	}

	return "Vendeur";
};

// Fonction utilitaire pour obtenir le logo du vendeur
export const getVendorLogo = (vendor) => {
	if (!vendor) return null;
	if (vendor.shopLogo) {
		return typeof vendor.shopLogo === "string"
			? vendor.shopLogo
			: vendor.shopLogo.url || vendor.shopLogo.secure_url;
	}
	if (vendor.shopBanner) {
		return typeof vendor.shopBanner === "string"
			? vendor.shopBanner
			: vendor.shopBanner.url || vendor.shopBanner.secure_url;
	}
	if (vendor.avatar) {
		return typeof vendor.avatar === "string"
			? vendor.avatar
			: vendor.avatar.url || vendor.avatar.secure_url;
	}
	return null;
};

// Fonction utilitaire pour formater l'adresse complète
export const formatVendorAddress = (vendor) => {
	if (!vendor) return "";
	const parts = [];
	const city = vendor.address?.city || vendor.city;
	if (city) parts.push(city);
	const region = vendor.address?.region || vendor.region;
	if (region) parts.push(region);
	if (vendor.country) parts.push(getCountryName(vendor.country));
	return parts.length > 0 ? parts.join(", ") : "";
};

// Fonction pour obtenir la route du profil selon le type de vendeur
export const getVendorProfileRoute = (vendor) => {
	if (!vendor) return "#";
	const vendorId = vendor._id || vendor.id;
	const routes = {
		transformer: `/transformers/${vendorId}`,
		restaurateur: `/restaurateurs/${vendorId}`,
		exporter: `/exporters/${vendorId}`,
		transporter: `/transporters/${vendorId}`,
	};
	return routes[vendor.userType] || `/producers/${vendorId}`;
};

// Convertir le prix

// Labels des catégories
export const getCategoryLabel = (category) => {
	const categories = {
		cereals: "Céréales",
		vegetables: "Légumes",
		fruits: "Fruits",
		legumes: "Légumineuses",
		tubers: "Tubercules",
		spices: "Épices",
		herbs: "Herbes",
		grains: "Grains",
		nuts: "Noix",
		seeds: "Graines",
		dairy: "Produits laitiers",
		meat: "Viande",
		poultry: "Volaille",
		fish: "Poisson",
		"processed-foods": "Aliments transformés",
		beverages: "Boissons",
		other: "Autres",
	};
	return categories[category] || category;
};

// Configuration des statuts
export const getStatusConfig = (status) => {
	const configs = {
		approved: {
			color: "bg-green-100 text-green-800",
			text: "Disponible",
			iconName: "check",
		},
		"pending-review": {
			color: "bg-yellow-100 text-yellow-800",
			text: "En cours de révision",
			iconName: "clock",
		},
		draft: {
			color: "bg-blue-100 text-blue-800",
			text: "Brouillon",
			iconName: "package",
		},
		rejected: {
			color: "bg-red-100 text-red-800",
			text: "Rejeté",
			iconName: "x",
		},
		inactive: {
			color: "bg-gray-100 text-gray-800",
			text: "Indisponible",
			iconName: "x",
		},
	};
	return configs[status] || configs["draft"];
};

// Extraire le nom du produit depuis différentes structures
// Jour 49 : nom dans la langue de l'interface (toPlainText), et non plus
// toujours en français — utilisé uniquement pour l'affichage (paniers,
// commandes, alt/title d'images).
export const parseProductName = (name) => {
	const fallback = i18n.t("vendorProfile.producer.genericItemName", { ns: "public" });
	if (name && typeof name === "object" && !name.fr && !name.en && name.value) {
		return toPlainText(name.value, fallback);
	}
	return toPlainText(name, fallback);
};
