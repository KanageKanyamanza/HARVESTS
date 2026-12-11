import { useLocation } from "react-router-dom";
/**
 * Chemin de base des programmes pour le rôle courant : les mêmes écrans sont
 * servis à /restaurateur/programmes, /consumer/programmes, /transformer/…
 * (tous les acheteurs sauf le producteur).
 */
export function useProgramBase() {
	const { pathname } = useLocation();
	const role = pathname.split("/").filter(Boolean)[0] || "restaurateur";
	return `/${role}/programmes`;
}

// Offre gratuite : le serveur répond 403, les programmes demandent un forfait payant.
export const isPlanRequired = (error) => error?.response?.status === 403;
