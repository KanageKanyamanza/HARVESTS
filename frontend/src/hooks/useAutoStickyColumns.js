import { useEffect } from "react";

/**
 * Pages en deux colonnes du tableau de bord : la colonne la plus courte reste
 * collée pendant le défilement, pour éviter un grand vide sous elle.
 *
 * Détection automatique dans le conteneur de défilement : une grille (ou une
 * rangée flex) dont exactement deux enfants visibles sont côte à côte, assez
 * larges et de hauteurs nettement différentes. Si la colonne courte est plus
 * haute que l'écran, elle colle par le bas (top négatif), pour que sa fin
 * reste lisible.
 *
 * Désactivable sur un conteneur avec l'attribut data-no-auto-sticky.
 */

const MARK = "autoSticky";
const GAP = 24; // px entre la colonne et le haut / bas de la zone visible
const MIN_WIDTH = 1024; // en dessous, les colonnes sont empilées
const MIN_DIFF = 120; // écart de hauteur minimal pour que ça vaille le coup
const MIN_SHORT = 120;

const visibleChildren = (el) =>
	[...el.children].filter((c) => {
		if (c.offsetParent === null) return false;
		const pos = getComputedStyle(c).position;
		return pos !== "absolute" && pos !== "fixed";
	});

// Un ancêtre en overflow hidden/auto/scroll (hors conteneur) casserait sticky.
const blockedBetween = (el, root) => {
	for (let n = el.parentElement; n && n !== root; n = n.parentElement) {
		const o = getComputedStyle(n);
		if (/(hidden|auto|scroll)/.test(o.overflowY + o.overflowX)) return true;
	}
	return false;
};

const findShortColumns = (root) => {
	const found = new Set();
	const rootWidth = root.clientWidth;
	root.querySelectorAll('[class*="grid-cols"], [class*="flex-row"]').forEach((box) => {
		if (box.closest("[data-no-auto-sticky]")) return;
		const style = getComputedStyle(box);
		const isGrid = style.display.includes("grid");
		const isRow = style.display.includes("flex") && style.flexDirection === "row";
		if (!isGrid && !isRow) return;
		if (box.offsetWidth < rootWidth * 0.55) return;

		const kids = visibleChildren(box);
		if (kids.length !== 2) return;
		const [a, b] = kids;
		// Côte à côte : même ligne de départ, b à droite de a
		if (Math.abs(a.offsetTop - b.offsetTop) > 4) return;
		if (b.offsetLeft < a.offsetLeft + a.offsetWidth - 1) return;
		if (a.offsetWidth < 200 || b.offsetWidth < 200) return;

		// La grille étire les colonnes à la même hauteur : mesurer la hauteur
		// naturelle de chacune en désactivant l'étirement le temps de la mesure
		const saved = [a.style.alignSelf, b.style.alignSelf];
		a.style.alignSelf = "flex-start";
		b.style.alignSelf = "flex-start";
		const ha = a.offsetHeight;
		const hb = b.offsetHeight;
		a.style.alignSelf = saved[0];
		b.style.alignSelf = saved[1];

		const [short, hs, ht] = ha <= hb ? [a, ha, hb] : [b, hb, ha];
		if (hs < MIN_SHORT) return;
		if (ht - hs < MIN_DIFF) return;
		// Déjà géré à la main par la page
		if (!short.dataset[MARK] && getComputedStyle(short).position === "sticky") return;
		if (blockedBetween(short, root)) return;
		found.add(short);
	});
	return found;
};

const applyTop = (el, root) => {
	const room = root.clientHeight - el.offsetHeight - GAP;
	el.style.top = `${Math.min(GAP, room)}px`;
};

const mark = (el, root) => {
	el.dataset[MARK] = "1";
	el.style.position = "sticky";
	el.style.alignSelf = "flex-start";
	applyTop(el, root);
};

const unmark = (el) => {
	delete el.dataset[MARK];
	el.style.position = "";
	el.style.alignSelf = "";
	el.style.top = "";
};

export default function useAutoStickyColumns(rootRef) {
	useEffect(() => {
		const root = rootRef.current;
		if (!root || typeof window === "undefined") return undefined;

		let frame = 0;
		let marked = new Set();

		const scan = () => {
			frame = 0;
			const next = window.innerWidth >= MIN_WIDTH ? findShortColumns(root) : new Set();
			marked.forEach((el) => {
				if (!next.has(el)) unmark(el);
			});
			next.forEach((el) => mark(el, root));
			marked = next;
		};
		const schedule = () => {
			if (!frame) frame = setTimeout(scan, 60);
		};

		const mutations = new MutationObserver((records) => {
			// Ignore nos propres changements de style
			if (records.every((r) => r.type === "attributes" && r.target.dataset?.[MARK])) return;
			schedule();
		});
		mutations.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
		const resize = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
		resize?.observe(root);
		// Les hauteurs changent aussi au chargement des images
		root.addEventListener("load", schedule, true);
		window.addEventListener("resize", schedule);
		schedule();

		return () => {
			if (frame) clearTimeout(frame);
			mutations.disconnect();
			resize?.disconnect();
			root.removeEventListener("load", schedule, true);
			window.removeEventListener("resize", schedule);
			marked.forEach(unmark);
		};
	}, [rootRef]);
}
