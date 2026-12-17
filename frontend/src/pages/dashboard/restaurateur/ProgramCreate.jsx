// Jour 100 — catalogue des paniers publiés : le client choisit un panier
// composé par un producteur ou un admin, puis s'y abonne (BasketSubscribe).
import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FiChevronRight, FiFilter, FiPackage, FiX } from "react-icons/fi";
import CloudinaryImage from "../../../components/common/CloudinaryImage";
import { useNotifications } from "../../../hooks/useNotifications";
import { basketService } from "../../../services/basketService";
import { formatPriceForLanguage } from "../../../utils/priceFormat";
import { getCurrentLanguage } from "../../../utils/i18n";
import { toPlainText } from "../../../utils/textHelpers";
import {
	BackLink,
	ProgramHeader,
	ProgramLockedPage,
	ProgramPage,
	ProgramSkeleton,
	cardClass,
	inputClass,
	labelClass,
	primaryButtonClass,
} from "./ProgramLayout";
import { isPlanRequired, useProgramBase } from "./useProgramBase";

const CATEGORIES = [
	"vegetables",
	"fruits",
	"cereals",
	"legumes",
	"tubers",
	"spices",
	"dairy",
	"meat",
	"fish",
	"processed-foods",
	"beverages",
	"other",
];

const PRICE_RANGES = [
	{ value: "", min: "", max: "" },
	{ value: "low", min: "", max: 5000 },
	{ value: "medium", min: 5000, max: 15000 },
	{ value: "high", min: 15000, max: "" },
];

const EMPTY_FILTERS = { category: "", producer: "", price: "" };

const basketName = (basket) => toPlainText(basket?.name, "");

// Vendeur affiché : producteur nommé, sinon Harvests (panier composé par un admin).
const sellerLabel = (basket, t) =>
	basket?.seller?.kind === "producer" && basket.seller.name
		? basket.seller.name
		: t("basket:catalog.byHarvests");

const basketPhoto = (basket) => {
	const photo = basket?.photo;
	if (!photo) return null;
	return typeof photo === "string" ? photo : null;
};

const ProgramCreate = () => {
	const { t } = useTranslation(["basket", "supply-program", "common"]);
	const navigate = useNavigate();
	const programBase = useProgramBase();
	const { showError } = useNotifications();
	const [baskets, setBaskets] = useState([]);
	const [filters, setFilters] = useState(EMPTY_FILTERS);
	const [producers, setProducers] = useState([]);
	const [sheet, setSheet] = useState(null);
	const [loading, setLoading] = useState(true);
	const [locked, setLocked] = useState(false);

	useEffect(() => {
		let active = true;
		setLoading(true);
		const range = PRICE_RANGES.find((entry) => entry.value === filters.price) || PRICE_RANGES[0];
		basketService.catalog
			.list({
				category: filters.category,
				producer: filters.producer,
				priceMin: range.min,
				priceMax: range.max,
			})
			.then((response) => {
				if (active) setBaskets(response?.data?.data?.baskets || []);
			})
			.catch((error) => {
				if (!active) return;
				if (isPlanRequired(error)) setLocked(true);
				else showError(t("basket:catalog.loadError"));
			})
			.finally(() => {
				if (active) setLoading(false);
			});
		return () => {
			active = false;
		};
	}, [filters, showError, t]);

	useEffect(() => {
		let active = true;
		// Producteurs ayant au moins un panier publié (ouvert à tous les rôles acheteurs).
		basketService.catalog
			.producers()
			.then((response) => {
				if (active) setProducers(response?.data?.data?.producers || []);
			})
			.catch(() => {
				/* Le filtre producteur est facultatif. */
			});
		return () => {
			active = false;
		};
	}, []);

	const activeFilters = useMemo(
		() => Object.entries(filters).filter(([, value]) => Boolean(value)).length,
		[filters]
	);
	const language = getCurrentLanguage();

	if (locked) return <ProgramLockedPage />;

	return (
		<ProgramPage>
			<BackLink onClick={() => navigate(programBase)}>
				{t("supply-program:backToPrograms")}
			</BackLink>
			<ProgramHeader
				eyebrow={t("basket:catalog.eyebrow")}
				title={t("basket:catalog.titleStart")}
				highlight={t("basket:catalog.titleHighlight")}
				subtitle={t("basket:catalog.subtitle")}
			/>

			<section className={cardClass}>
				<div className="flex flex-wrap items-end gap-4">
					<div className="min-w-[180px] flex-1">
						<label className={labelClass} htmlFor="basket-category">
							{t("supply-program:market.category")}
						</label>
						<select
							id="basket-category"
							className={inputClass}
							value={filters.category}
							onChange={(event) =>
								setFilters({ ...filters, category: event.target.value })
							}
						>
							<option value="">{t("supply-program:market.allCategories")}</option>
							{CATEGORIES.map((category) => (
								<option key={category} value={category}>
									{t(`supply-program:market.categories.${category}`, {
										defaultValue: category,
									})}
								</option>
							))}
						</select>
					</div>
					<div className="min-w-[180px] flex-1">
						<label className={labelClass} htmlFor="basket-producer">
							{t("basket:catalog.producer")}
						</label>
						<select
							id="basket-producer"
							className={inputClass}
							value={filters.producer}
							onChange={(event) =>
								setFilters({ ...filters, producer: event.target.value })
							}
						>
							<option value="">{t("basket:catalog.allProducers")}</option>
							{producers.map((producer) => (
								<option key={producer._id} value={producer._id}>
									{producer.name} ({producer.basketCount})
								</option>
							))}
						</select>
					</div>
					<div className="min-w-[180px] flex-1">
						<label className={labelClass} htmlFor="basket-price">
							{t("basket:catalog.price")}
						</label>
						<select
							id="basket-price"
							className={inputClass}
							value={filters.price}
							onChange={(event) =>
								setFilters({ ...filters, price: event.target.value })
							}
						>
							{PRICE_RANGES.map((range) => (
								<option key={range.value} value={range.value}>
									{t(`basket:catalog.priceRanges.${range.value || "all"}`)}
								</option>
							))}
						</select>
					</div>
					{activeFilters > 0 && (
						<button
							type="button"
							onClick={() => setFilters(EMPTY_FILTERS)}
							className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-gray-600 hover:text-orange-600"
						>
							<FiX className="h-4 w-4" aria-hidden="true" />
							{t("supply-program:market.reset")}
						</button>
					)}
					<span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-gray-500">
						<FiFilter className="h-4 w-4" aria-hidden="true" />
						{t("basket:catalog.results", { count: baskets.length })}
					</span>
				</div>
			</section>

			{loading ? (
				<ProgramSkeleton />
			) : baskets.length === 0 ? (
				<div className="bg-white/50 backdrop-blur-sm border-2 border-dashed border-gray-200 rounded-3xl p-12 text-center animate-fade-in-up">
					<FiPackage className="h-10 w-10 text-gray-300 mx-auto mb-4" aria-hidden="true" />
					<h3 className="text-lg font-black text-gray-900 mb-2">
						{t("basket:catalog.empty")}
					</h3>
					<p className="text-gray-500 text-sm max-w-md mx-auto">
						{t("basket:catalog.emptyHint")}
					</p>
				</div>
			) : (
				<div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3 animate-fade-in-up delay-100">
					{baskets.map((basket) => (
						<article
							key={basket._id}
							className="group bg-white/70 backdrop-blur-xl rounded-[1.5rem] border border-white/60 shadow-sm overflow-hidden flex flex-col hover:shadow-xl hover:shadow-orange-100/50 hover:-translate-y-1 transition-all duration-300"
						>
							<div className="relative h-36 bg-gradient-to-br from-orange-50 to-amber-50">
								{basketPhoto(basket) ? (
									<CloudinaryImage
										src={basketPhoto(basket)}
										alt={basketName(basket)}
										className="w-full h-full object-cover"
									/>
								) : (
									<div className="w-full h-full flex items-center justify-center">
										<FiPackage className="h-10 w-10 text-orange-200" aria-hidden="true" />
									</div>
								)}
							</div>
							<div className="p-5 flex-1 flex flex-col gap-3">
								<div>
									<p className="text-[10px] font-black uppercase tracking-widest text-orange-600 truncate">
										{sellerLabel(basket, t)}
									</p>
									<h2 className="text-lg font-[900] text-gray-900 tracking-tight leading-tight">
										{basketName(basket)}
									</h2>
								</div>
								{basket.description && (
									<p className="text-xs text-gray-600 line-clamp-2">{basket.description}</p>
								)}
								<p className="text-xs text-gray-600">
									{(basket.lines || []).length}{" "}
									{t("basket:catalog.products")}
									{basket.totalWeight != null &&
										` · ${t("basket:catalog.weightValue", {
											value: basket.totalWeight,
										})}`}
								</p>
								<div className="flex items-baseline justify-between gap-3">
									<p className="text-xl font-[1000] text-gray-900 tracking-tight">
										{formatPriceForLanguage(basket.price, "FCFA", language)}
									</p>
									<p className="text-[10px] font-black uppercase tracking-widest text-gray-500 text-right">
										{(basket.rhythms || [])
											.map((rhythm) => t(`basket:rhythms.${rhythm}`))
											.join(" · ")}
									</p>
								</div>
								<button
									type="button"
									onClick={() => setSheet(basket)}
									className={`${primaryButtonClass} w-full mt-auto`}
								>
									{t("basket:catalog.view")}
									<FiChevronRight className="h-4 w-4" aria-hidden="true" />
								</button>
							</div>
						</article>
					))}
				</div>
			)}

			{sheet && (
				<div
					className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-gray-900/50 backdrop-blur-sm p-4"
					role="dialog"
					aria-modal="true"
					aria-label={basketName(sheet)}
					onClick={() => setSheet(null)}
				>
					<div
						className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white rounded-[1.75rem] shadow-2xl p-6 space-y-5"
						onClick={(event) => event.stopPropagation()}
					>
						<div className="flex items-start justify-between gap-4">
							<div>
								<p className="text-[10px] font-black uppercase tracking-widest text-orange-600">
									{t("basket:catalog.sheet")} · {sellerLabel(sheet, t)}
								</p>
								<h2 className="text-2xl font-[1000] text-gray-900 tracking-tight leading-tight">
									{basketName(sheet)}
								</h2>
							</div>
							<button
								type="button"
								onClick={() => setSheet(null)}
								className="p-2 rounded-full text-gray-500 hover:bg-gray-100"
								aria-label={t("supply-program:market.close")}
							>
								<FiX className="h-5 w-5" aria-hidden="true" />
							</button>
						</div>
						{sheet.description && (
							<p className="text-sm text-gray-700">{sheet.description}</p>
						)}
						<div className="rounded-2xl bg-orange-50/70 border border-orange-100/70 p-4 flex items-center justify-between gap-3">
							<p className="text-[10px] font-black uppercase tracking-widest text-gray-600">
								{t("basket:catalog.price")}
							</p>
							<p className="text-xl font-[1000] text-gray-900">
								{formatPriceForLanguage(sheet.price, "FCFA", language)}
							</p>
						</div>
						<div>
							<h3 className="text-[10px] font-black uppercase tracking-widest text-gray-600 mb-2">
								{t("basket:detail.contents")}
							</h3>
							<ul className="space-y-2">
								{(sheet.lines || []).map((line) => (
									<li
										key={String(line.product)}
										className="flex items-center justify-between gap-3 rounded-xl bg-gray-50/70 border border-gray-100 px-3 py-2.5 text-sm"
									>
										<span className="font-bold text-gray-900 truncate">
											{toPlainText(line.name, "") || String(line.product)}
										</span>
										<span className="text-xs text-gray-600 whitespace-nowrap">
											{line.quantity} {line.unit}
										</span>
									</li>
								))}
							</ul>
							{sheet.totalWeight != null && (
								<p className="text-xs text-gray-600 mt-2">
									{t("basket:catalog.weightValue", { value: sheet.totalWeight })}
								</p>
							)}
						</div>
						<p className="text-xs text-gray-700">
							{t("basket:catalog.rhythmsHint")}:{" "}
							{(sheet.rhythms || [])
								.map((rhythm) => t(`basket:rhythms.${rhythm}`))
								.join(" · ")}
						</p>
						<button
							type="button"
							onClick={() => navigate(`${programBase}/nouveau/${sheet._id}`)}
							className={`${primaryButtonClass} w-full`}
						>
							{t("basket:catalog.subscribe")}
						</button>
					</div>
				</div>
			)}
		</ProgramPage>
	);
};

export default ProgramCreate;
