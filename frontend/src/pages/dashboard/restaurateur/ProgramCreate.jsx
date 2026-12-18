// Jour 100 — catalogue des paniers publiés : le client choisit un panier
// composé par un producteur ou un admin, puis s'y abonne (BasketSubscribe).
import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FiChevronRight, FiFilter, FiPackage, FiX } from "react-icons/fi";
import { useNotifications } from "../../../hooks/useNotifications";
import { basketService } from "../../../services/basketService";
import { formatPriceForLanguage } from "../../../utils/priceFormat";
import { getCurrentLanguage } from "../../../utils/i18n";
import { toPlainText } from "../../../utils/textHelpers";
import {
	BackLink,
	BasketPhoto,
	ProgramHeader,
	ProgramLockedPage,
	ProgramPage,
	ProgramSkeleton,
	SellerLine,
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
				<div className="flex flex-wrap items-end gap-3">
					<div className="min-w-[160px] flex-1">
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
					<div className="min-w-[160px] flex-1">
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
					<div className="min-w-[160px] flex-1">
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
					<div className="flex items-center gap-3 pb-1">
						{activeFilters > 0 && (
							<button
								type="button"
								onClick={() => setFilters(EMPTY_FILTERS)}
								className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-500 hover:text-orange-600"
							>
								<FiX className="h-4 w-4" aria-hidden="true" />
								{t("supply-program:market.reset")}
							</button>
						)}
						<span className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-500 whitespace-nowrap">
							<FiFilter className="h-4 w-4" aria-hidden="true" />
							{t("basket:catalog.results", { count: baskets.length })}
						</span>
					</div>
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
				<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 animate-fade-in-up delay-100">
					{baskets.map((basket) => {
						const lines = basket.lines || [];
						const preview = lines.slice(0, 3);
						const rest = lines.length - preview.length;
						const seller = sellerLabel(basket, t);
						return (
							<article
								key={basket._id}
								className="group bg-white/70 backdrop-blur-xl rounded-[1.5rem] border border-white/60 shadow-sm overflow-hidden flex flex-col hover:shadow-xl hover:shadow-orange-100/50 hover:-translate-y-1 transition-all duration-300"
							>
								<BasketPhoto
									src={basketPhoto(basket)}
									alt={basketName(basket)}
									className="h-36"
									iconClassName="h-9 w-9"
								/>
								<div className="p-4 flex-1 flex flex-col gap-2.5">
									<SellerLine name={seller} />
									<div>
										<h2 className="text-base font-[900] text-gray-900 tracking-tight leading-tight">
											{basketName(basket)}
										</h2>
										{basket.description && (
											<p className="text-xs text-gray-500 mt-1 line-clamp-2">{basket.description}</p>
										)}
									</div>
									{preview.length > 0 && (
										<div className="flex flex-wrap gap-1.5">
											{preview.map((line) => (
												<span
													key={String(line.product)}
													className="inline-flex items-center rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-medium text-gray-700"
												>
													{toPlainText(line.name, "") || String(line.product)}
												</span>
											))}
											{rest > 0 && (
												<span className="inline-flex items-center rounded-full bg-orange-50 px-2.5 py-1 text-[11px] font-semibold text-orange-700">
													+{rest}
												</span>
											)}
										</div>
									)}
									<div className="mt-auto pt-2 flex items-end justify-between gap-3">
										<div>
											<p className="text-lg font-[1000] text-gray-900 tracking-tight leading-none">
												{formatPriceForLanguage(basket.price, "FCFA", language)}
											</p>
											<p className="text-[11px] text-gray-500 mt-1">
												{t("supply-program:create.perDelivery")}
											</p>
										</div>
										<div className="flex flex-wrap justify-end gap-1">
											{(basket.rhythms || []).slice(0, 2).map((rhythm) => (
												<span
													key={rhythm}
													className="inline-flex items-center rounded-full border border-orange-100 bg-orange-50/60 px-2 py-0.5 text-[10px] font-semibold text-orange-700"
												>
													{t(`basket:rhythms.${rhythm}`)}
												</span>
											))}
										</div>
									</div>
									<button
										type="button"
										onClick={() => setSheet(basket)}
										className={`${primaryButtonClass} w-full mt-1`}
									>
										{t("basket:catalog.view")}
										<FiChevronRight className="h-4 w-4" aria-hidden="true" />
									</button>
								</div>
							</article>
						);
					})}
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
						className="w-full max-w-lg max-h-[90vh] overflow-hidden bg-white rounded-[1.75rem] shadow-2xl flex flex-col"
						onClick={(event) => event.stopPropagation()}
					>
						<div className="overflow-y-auto">
							<div className="relative">
								<BasketPhoto
									src={basketPhoto(sheet)}
									alt={basketName(sheet)}
									className="aspect-[16/9]"
									iconClassName="h-14 w-14"
								/>
								<button
									type="button"
									onClick={() => setSheet(null)}
									className="absolute top-3 right-3 p-2 rounded-full bg-white/90 text-gray-600 hover:bg-white shadow-sm"
									aria-label={t("supply-program:market.close")}
								>
									<FiX className="h-5 w-5" aria-hidden="true" />
								</button>
							</div>
							<div className="p-6 space-y-5">
								<div>
									<SellerLine name={sellerLabel(sheet, t)} className="mb-2" />
									<p className="text-[10px] font-black uppercase tracking-widest text-orange-600 mb-1">
										{t("basket:catalog.sheet")}
									</p>
									<h2 className="text-2xl font-[1000] text-gray-900 tracking-tight leading-tight">
										{basketName(sheet)}
									</h2>
									{sheet.description && (
										<p className="text-sm text-gray-600 mt-2">{sheet.description}</p>
									)}
								</div>
								<div className="rounded-2xl bg-orange-50/70 border border-orange-100/70 p-4 flex items-center justify-between gap-3">
									<div>
										<p className="text-xs font-semibold text-gray-500">
											{t("basket:catalog.price")}
										</p>
										<p className="text-[11px] text-gray-500">{t("supply-program:create.perDelivery")}</p>
									</div>
									<p className="text-xl font-[1000] text-gray-900">
										{formatPriceForLanguage(sheet.price, "FCFA", language)}
									</p>
								</div>
								<div>
									<h3 className="text-xs font-semibold text-gray-500 mb-2">
										{t("basket:detail.contents")}
									</h3>
									<ul className="space-y-2">
										{(sheet.lines || []).map((line) => (
											<li
												key={String(line.product)}
												className="flex items-center justify-between gap-3 rounded-xl bg-gray-50/70 border border-gray-100 px-3 py-2.5 text-sm"
											>
												<span className="font-semibold text-gray-900 truncate">
													{toPlainText(line.name, "") || String(line.product)}
												</span>
												<span className="text-xs text-gray-500 whitespace-nowrap">
													{line.quantity} {line.unit}
												</span>
											</li>
										))}
									</ul>
									{sheet.totalWeight != null && (
										<p className="text-xs text-gray-500 mt-2">
											{t("basket:catalog.weightValue", { value: sheet.totalWeight })}
										</p>
									)}
								</div>
								<div>
									<p className="text-xs font-semibold text-gray-500 mb-2">{t("basket:catalog.rhythmsHint")}</p>
									<div className="flex flex-wrap gap-1.5">
										{(sheet.rhythms || []).map((rhythm) => (
											<span key={rhythm} className="inline-flex items-center rounded-full border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-medium text-gray-700">
												{t(`basket:rhythms.${rhythm}`)}
											</span>
										))}
									</div>
								</div>
							</div>
						</div>
						<div className="p-4 border-t border-gray-100 bg-white">
							<button
								type="button"
								onClick={() => navigate(`${programBase}/nouveau/${sheet._id}`)}
								className={`${primaryButtonClass} w-full`}
							>
								{t("basket:catalog.subscribe")}
							</button>
						</div>
					</div>
				</div>
			)}
		</ProgramPage>
	);
};

export default ProgramCreate;
