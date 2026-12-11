// Jour 97 — marché professionnel : parcourir les produits des fournisseurs,
// ouvrir la fiche (minimum, prix à l'unité, provenance, saisonnalité) et
// ajouter le produit à un programme en un geste. L'annuaire des fournisseurs
// reste celui du jour 95 (`restaurateurService.discoverSuppliers`).
import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
	FiCalendar,
	FiChevronLeft,
	FiChevronRight,
	FiMapPin,
	FiPlus,
	FiSearch,
	FiX,
} from "react-icons/fi";
import CloudinaryImage from "../../../components/common/CloudinaryImage";
import { useNotifications } from "../../../hooks/useNotifications";
import { restaurateurService, supplyProgramService } from "../../../services";
import { formatPriceForLanguage } from "../../../utils/priceFormat";
import { getCurrentLanguage } from "../../../utils/i18n";
import { toPlainText } from "../../../utils/textHelpers";
import { formatUnit, getVendorName } from "../../../utils/productUtils";
import { seasonalityBadgeClass } from "../../../utils/seasonalityUtils";
import {
	ProgramHeader,
	ProgramLockedPage,
	ProgramPage,
	ProgramSkeleton,
	cardClass,
	inputClass,
	labelClass,
	primaryButtonClass,
	secondaryButtonClass,
} from "./ProgramLayout";
import { isPlanRequired, useProgramBase } from "./useProgramBase";

const PAGE_SIZE = 12;

const EMPTY_FILTERS = {
	search: "",
	category: "",
	availability: "",
	provenance: "",
	supplier: "",
};

const productName = (product) => toPlainText(product?.name, "");

const productImage = (product) => {
	const image = product?.images?.[0];
	if (!image) return null;
	return image.secure_url || image.url || (typeof image === "string" ? image : null);
};

const Market = () => {
	const { t } = useTranslation(["supply-program", "common"]);
	const navigate = useNavigate();
	const programBase = useProgramBase();
	const { showError, showSuccess } = useNotifications();
	const [filters, setFilters] = useState(EMPTY_FILTERS);
	const [searchInput, setSearchInput] = useState("");
	const [page, setPage] = useState(1);
	const [products, setProducts] = useState([]);
	const [facets, setFacets] = useState({ categories: [], zones: [] });
	const [total, setTotal] = useState(0);
	const [totalPages, setTotalPages] = useState(0);
	const [loading, setLoading] = useState(true);
	const [locked, setLocked] = useState(false);
	const [programs, setPrograms] = useState([]);
	const [suppliers, setSuppliers] = useState([]);
	// `sheet` = fiche produit ouverte : produit, quantité, programme cible.
	const [sheet, setSheet] = useState(null);

	const language = getCurrentLanguage();

	useEffect(() => {
		const timer = setTimeout(() => {
			setPage(1);
			setFilters((previous) => ({ ...previous, search: searchInput.trim() }));
		}, 350);
		return () => clearTimeout(timer);
	}, [searchInput]);

	useEffect(() => {
		let active = true;
		setLoading(true);
		supplyProgramService
			.market({ ...filters, page, limit: PAGE_SIZE })
			.then((response) => {
				if (!active) return;
				const data = response?.data?.data || {};
				setProducts(data.products || []);
				setFacets(data.facets || { categories: [], zones: [] });
				setTotal(data.total || 0);
				setTotalPages(data.totalPages || 0);
			})
			.catch((error) => {
				if (!active) return;
				if (isPlanRequired(error)) setLocked(true);
				else showError(t("supply-program:market.loadError"));
			})
			.finally(() => {
				if (active) setLoading(false);
			});
		return () => {
			active = false;
		};
	}, [filters, page, showError, t]);

	useEffect(() => {
		let active = true;
		supplyProgramService
			.list()
			.then((response) => {
				if (!active) return;
				const list = response?.data?.data?.programs || [];
				setPrograms(list.filter((program) => program.status === "active"));
			})
			.catch((error) => {
				if (active && isPlanRequired(error)) setLocked(true);
			});
		return () => {
			active = false;
		};
	}, []);

	useEffect(() => {
		let active = true;
		// Réutilise l'annuaire existant : aucun nouvel endpoint fournisseur.
		restaurateurService
			.discoverSuppliers({ limit: 50 })
			.then((response) => {
				if (active) setSuppliers(response?.data?.data?.suppliers || []);
			})
			.catch(() => {
				/* Le filtre fournisseur est facultatif. */
			});
		return () => {
			active = false;
		};
	}, []);

	const activeFilterCount = useMemo(
		() =>
			Object.entries(filters).filter(([, value]) => Boolean(value)).length,
		[filters]
	);

	const updateFilter = (key, value) => {
		setPage(1);
		setFilters((previous) => ({ ...previous, [key]: value }));
	};

	const openSheet = (product) => {
		setSheet({
			product,
			quantity: Math.max(Number(product.minimumOrderQuantity) || 0, 1),
			programId: programs[0]?.id || "",
			adding: false,
			error: "",
		});
	};

	const confirmAdd = async () => {
		if (!sheet) return;
		if (!sheet.programId) {
			setSheet((current) => ({
				...current,
				error: t("supply-program:market.chooseProgramFirst"),
			}));
			return;
		}
		setSheet((current) => ({ ...current, adding: true, error: "" }));
		try {
			await supplyProgramService.addLine(sheet.programId, {
				product: sheet.product.id,
				quantity: Number(sheet.quantity),
			});
			showSuccess(t("supply-program:market.added"));
			setSheet(null);
		} catch (error) {
			if (isPlanRequired(error)) {
				setSheet(null);
				return setLocked(true);
			}
			// Le serveur renvoie déjà un message traduit (minimum, unité,
			// doublon, produit indisponible) : le montrer tel quel.
			const message = error?.response?.data?.message;
			setSheet((current) =>
				current
					? { ...current, adding: false, error: message || t("supply-program:market.addError") }
					: current
			);
		}
	};

	if (locked) return <ProgramLockedPage />;

	const createProgramLink = sheet
		? `${programBase}/nouveau?product=${encodeURIComponent(
				sheet.product.id
		  )}&quantity=${encodeURIComponent(sheet.quantity)}`
		: `${programBase}/nouveau`;

	return (
		<ProgramPage>
			<ProgramHeader
				eyebrow={t("supply-program:market.eyebrow")}
				title={t("supply-program:market.titleStart")}
				highlight={t("supply-program:market.titleHighlight")}
				subtitle={t("supply-program:market.subtitle")}
				actions={
					<button
						type="button"
						onClick={() => navigate(programBase)}
						className={secondaryButtonClass}
					>
						<FiCalendar className="h-4 w-4" aria-hidden="true" />
						{t("supply-program:title")}
					</button>
				}
			/>

			<section className={cardClass}>
				<div className="flex flex-col lg:flex-row lg:items-end gap-4">
					<div className="flex-1">
						<label className={labelClass} htmlFor="market-search">
							{t("supply-program:market.search")}
						</label>
						<div className="relative">
							<FiSearch
								className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400"
								aria-hidden="true"
							/>
							<input
								id="market-search"
								className={`${inputClass} pl-9`}
								value={searchInput}
								placeholder={t("supply-program:market.searchPlaceholder")}
								onChange={(event) => setSearchInput(event.target.value)}
							/>
						</div>
					</div>
					{activeFilterCount > 0 && (
						<button
							type="button"
							onClick={() => {
								setSearchInput("");
								setPage(1);
								setFilters(EMPTY_FILTERS);
							}}
							className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-gray-600 hover:text-orange-600 transition-colors"
						>
							<FiX className="h-4 w-4" aria-hidden="true" />
							{t("supply-program:market.reset")}
						</button>
					)}
				</div>

				<div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
					<div>
						<label className={labelClass} htmlFor="market-category">
							{t("supply-program:market.category")}
						</label>
						<select
							id="market-category"
							className={inputClass}
							value={filters.category}
							onChange={(event) => updateFilter("category", event.target.value)}
						>
							<option value="">{t("supply-program:market.allCategories")}</option>
							{facets.categories.map((category) => (
								<option key={category} value={category}>
									{t(`supply-program:market.categories.${category}`, {
										defaultValue: category,
									})}
								</option>
							))}
						</select>
					</div>
					<div>
						<label className={labelClass} htmlFor="market-availability">
							{t("supply-program:market.availabilityLabel")}
						</label>
						<select
							id="market-availability"
							className={inputClass}
							value={filters.availability}
							onChange={(event) => updateFilter("availability", event.target.value)}
						>
							<option value="">{t("supply-program:market.availability.all")}</option>
							<option value="in_season">
								{t("supply-program:market.availability.in_season")}
							</option>
							<option value="end_of_season">
								{t("supply-program:market.availability.end_of_season")}
							</option>
							<option value="out_of_season">
								{t("supply-program:market.availability.out_of_season")}
							</option>
						</select>
					</div>
					<div>
						<label className={labelClass} htmlFor="market-provenance">
							{t("supply-program:market.provenanceLabel")}
						</label>
						<select
							id="market-provenance"
							className={inputClass}
							value={filters.provenance}
							onChange={(event) => updateFilter("provenance", event.target.value)}
						>
							<option value="">{t("supply-program:market.allProvenances")}</option>
							{facets.zones.map((zone) => (
								<option key={zone} value={zone}>
									{zone}
								</option>
							))}
						</select>
					</div>
					<div>
						<label className={labelClass} htmlFor="market-supplier">
							{t("supply-program:market.supplierLabel")}
						</label>
						<select
							id="market-supplier"
							className={inputClass}
							value={filters.supplier}
							onChange={(event) => updateFilter("supplier", event.target.value)}
						>
							<option value="">{t("supply-program:market.allSuppliers")}</option>
							{suppliers.map((supplier) => (
								<option key={supplier._id} value={supplier._id}>
									{getVendorName(supplier)}
								</option>
							))}
						</select>
					</div>
				</div>
			</section>

			{loading ? (
				<ProgramSkeleton />
			) : products.length === 0 ? (
				<div className="bg-white/50 backdrop-blur-sm border-2 border-dashed border-gray-200 rounded-3xl p-12 text-center animate-fade-in-up">
					<div className="w-20 h-20 bg-gray-50 rounded-full flex items-center justify-center mx-auto mb-4">
						<FiSearch className="h-9 w-9 text-gray-300" aria-hidden="true" />
					</div>
					<h3 className="text-lg font-black text-gray-900 mb-2">
						{t("supply-program:market.empty")}
					</h3>
					<p className="text-gray-500 text-sm max-w-md mx-auto">
						{t("supply-program:market.emptyHint")}
					</p>
				</div>
			) : (
				<>
					<div className="flex items-center justify-between gap-4 animate-fade-in-up">
						<p className="text-[10px] font-black uppercase tracking-widest text-gray-600">
							{t("supply-program:market.results", { count: total })}
						</p>
						<p className="text-[10px] font-bold uppercase tracking-widest text-gray-500">
							{page} / {Math.max(totalPages, 1)}
						</p>
					</div>
					<div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3 animate-fade-in-up delay-100">
						{products.map((product) => (
							<article
								key={product.id}
								className="group bg-white/70 backdrop-blur-xl rounded-[1.5rem] border border-white/60 shadow-sm overflow-hidden flex flex-col hover:shadow-xl hover:shadow-orange-100/50 hover:-translate-y-1 transition-all duration-300"
							>
								<div className="relative h-40 bg-gradient-to-br from-orange-50 to-amber-50">
									{productImage(product) ? (
										<CloudinaryImage
											src={productImage(product)}
											alt={productName(product)}
											className="w-full h-full object-cover"
										/>
									) : (
										<div className="w-full h-full flex items-center justify-center">
											<FiPlus className="h-10 w-10 text-orange-200" aria-hidden="true" />
										</div>
									)}
									<span
										className={`absolute top-3 left-3 inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-wider ${seasonalityBadgeClass(
											product.seasonality?.status
										)}`}
									>
										{t(
											`supply-program:market.seasonStatus.${product.seasonality?.status}`,
											{ defaultValue: product.availableNow ? t("supply-program:market.available") : t("supply-program:market.outOfSeason") }
										)}
									</span>
								</div>
								<div className="p-5 flex-1 flex flex-col gap-3">
									<div>
										<h2 className="text-base font-[900] text-gray-900 tracking-tight leading-tight">
											{productName(product)}
										</h2>
										<p className="text-xs text-gray-500 font-medium mt-1 truncate">
											{product.supplier?.name || t("supply-program:market.unknownSupplier")}
										</p>
									</div>
									<div className="flex items-baseline justify-between gap-3">
										<p className="text-lg font-[1000] text-gray-900 tracking-tight">
											{formatPriceForLanguage(product.price, "FCFA", language)}
											<span className="text-xs font-bold text-gray-500">
												{" "}
												/ {formatUnit(1, product.unit)}
											</span>
										</p>
										{product.minimumOrderQuantity > 0 && (
											<p className="text-[10px] font-black uppercase tracking-widest text-gray-500 text-right">
												{t("supply-program:market.minimum", {
													quantity: product.minimumOrderQuantity,
													unit: formatUnit(product.minimumOrderQuantity, product.unit),
												})}
											</p>
										)}
									</div>
									{(product.provenance?.zone || product.provenance?.locality) && (
										<p className="inline-flex items-center gap-1.5 text-xs text-gray-600 font-medium">
											<FiMapPin className="h-3.5 w-3.5 text-orange-500" aria-hidden="true" />
											{[product.provenance.zone, product.provenance.locality]
												.filter(Boolean)
												.join(" · ")}
											{product.provenance.distanceKm != null &&
												` · ${t("supply-program:market.distanceKm", {
													km: product.provenance.distanceKm,
												})}`}
										</p>
									)}
									<button
										type="button"
										onClick={() => openSheet(product)}
										disabled={!product.eligible}
										className={`${primaryButtonClass} w-full mt-auto`}
									>
										<FiPlus className="h-4 w-4" aria-hidden="true" />
										{product.eligible
											? t("supply-program:market.viewAndAdd")
											: t("supply-program:market.notOrderable")}
									</button>
								</div>
							</article>
						))}
					</div>
					{totalPages > 1 && (
						<div className="flex items-center justify-center gap-3">
							<button
								type="button"
								onClick={() => setPage((current) => Math.max(1, current - 1))}
								disabled={page <= 1}
								className={secondaryButtonClass}
							>
								<FiChevronLeft className="h-4 w-4" aria-hidden="true" />
								{t("supply-program:market.previous")}
							</button>
							<button
								type="button"
								onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
								disabled={page >= totalPages}
								className={secondaryButtonClass}
							>
								{t("supply-program:market.next")}
								<FiChevronRight className="h-4 w-4" aria-hidden="true" />
							</button>
						</div>
					)}
				</>
			)}

			{sheet && (
				<div
					className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-gray-900/50 backdrop-blur-sm p-4"
					role="dialog"
					aria-modal="true"
					aria-label={productName(sheet.product)}
					onClick={() => !sheet.adding && setSheet(null)}
				>
					<div
						className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white rounded-[1.75rem] shadow-2xl p-6 space-y-5"
						onClick={(event) => event.stopPropagation()}
					>
						<div className="flex items-start justify-between gap-4">
							<div>
								<p className="text-[10px] font-black uppercase tracking-widest text-orange-600">
									{t("supply-program:market.sheet")}
								</p>
								<h2 className="text-2xl font-[1000] text-gray-900 tracking-tight leading-tight">
									{productName(sheet.product)}
								</h2>
								<p className="text-xs text-gray-500 font-medium mt-1">
									{sheet.product.supplier?.name}
									{sheet.product.supplier?.region &&
										` · ${sheet.product.supplier.region}`}
								</p>
							</div>
							<button
								type="button"
								onClick={() => !sheet.adding && setSheet(null)}
								className="p-2 rounded-full text-gray-500 hover:bg-gray-100 transition-colors"
								aria-label={t("supply-program:market.close")}
							>
								<FiX className="h-5 w-5" aria-hidden="true" />
							</button>
						</div>

						<div className="grid grid-cols-2 gap-3">
							<div className="rounded-2xl bg-orange-50/70 border border-orange-100/70 p-4">
								<p className="text-[10px] font-black uppercase tracking-widest text-gray-600">
									{t("supply-program:market.unitPrice")}
								</p>
								<p className="text-xl font-[1000] text-gray-900 mt-1">
									{formatPriceForLanguage(sheet.product.price, "FCFA", language)}
									<span className="text-xs font-bold text-gray-500">
										{" "}
										/ {formatUnit(1, sheet.product.unit)}
									</span>
								</p>
							</div>
							<div className="rounded-2xl bg-gray-50/80 border border-gray-100 p-4">
								<p className="text-[10px] font-black uppercase tracking-widest text-gray-600">
									{t("supply-program:market.minimumOrder")}
								</p>
								<p className="text-xl font-[1000] text-gray-900 mt-1">
									{sheet.product.minimumOrderQuantity > 0
										? `${sheet.product.minimumOrderQuantity} ${formatUnit(
												sheet.product.minimumOrderQuantity,
												sheet.product.unit
										  )}`
										: "—"}
								</p>
							</div>
						</div>

						{(sheet.product.provenance?.zone ||
							sheet.product.provenance?.locality ||
							sheet.product.provenance?.distanceKm != null) && (
							<div className="flex items-start gap-2 text-sm text-gray-700">
								<FiMapPin className="h-4 w-4 text-orange-500 mt-0.5" aria-hidden="true" />
								<span>
									{[sheet.product.provenance.zone, sheet.product.provenance.locality]
										.filter(Boolean)
										.join(" · ")}
									{sheet.product.provenance.distanceKm != null &&
										` · ${t("supply-program:market.distanceKm", {
											km: sheet.product.provenance.distanceKm,
										})}`}
								</span>
							</div>
						)}

						{sheet.product.seasonality && (
							<div className="rounded-2xl border border-emerald-100 bg-emerald-50/50 p-4 space-y-2">
								<p className="text-[10px] font-black uppercase tracking-widest text-gray-600">
									{t("supply-program:market.seasonalityLabel")}
								</p>
								<p className="text-sm font-bold text-gray-900">
									{t(
										`supply-program:market.seasonStatus.${sheet.product.seasonality.status}`,
										{ defaultValue: sheet.product.seasonality.status }
									)}
									{sheet.product.availableNow
										? ` · ${t("supply-program:market.availableNow")}`
										: ""}
								</p>
								{sheet.product.seasonality.proposeSubstitution &&
									sheet.product.seasonality.substitutions?.length > 0 && (
										<p className="text-xs text-amber-700">
											{t("supply-program:market.substitutionHint")}
										</p>
									)}
							</div>
						)}

						<div className="grid gap-4 sm:grid-cols-2">
							<div>
								<label className={labelClass} htmlFor="market-quantity">
									{t("supply-program:market.quantity")}
								</label>
								<input
									id="market-quantity"
									type="number"
									min={Math.max(sheet.product.minimumOrderQuantity || 0, 0.1)}
									step="0.1"
									className={inputClass}
									value={sheet.quantity}
									onChange={(event) =>
										setSheet((current) => ({
											...current,
											quantity: event.target.value,
										}))
									}
								/>
								<p className="text-[10px] text-gray-500 mt-1">
									{formatUnit(Number(sheet.quantity) || 0, sheet.product.unit)}
								</p>
							</div>
							<div>
								<label className={labelClass} htmlFor="market-program">
									{t("supply-program:market.program")}
								</label>
								<select
									id="market-program"
									className={inputClass}
									value={sheet.programId}
									onChange={(event) =>
										setSheet((current) => ({
											...current,
											programId: event.target.value,
										}))
									}
								>
									{programs.length === 0 && (
										<option value="">
											{t("supply-program:market.noProgram")}
										</option>
									)}
									{programs.map((program) => (
										<option key={program.id} value={program.id}>
											{program.name}
										</option>
									))}
								</select>
							</div>
						</div>

						{sheet.error && (
							<p className="text-xs font-bold text-red-600" role="alert">
								{sheet.error}
							</p>
						)}

						{programs.length === 0 ? (
							<button
								type="button"
								onClick={() => navigate(createProgramLink)}
								className={`${primaryButtonClass} w-full`}
							>
								<FiPlus className="h-4 w-4" aria-hidden="true" />
								{t("supply-program:market.createProgram")}
							</button>
						) : (
							<button
								type="button"
								onClick={confirmAdd}
								disabled={sheet.adding}
								className={`${primaryButtonClass} w-full`}
							>
								<FiPlus className="h-4 w-4" aria-hidden="true" />
								{sheet.adding
									? t("supply-program:market.adding")
									: t("supply-program:market.addToProgram")}
							</button>
						)}
						<p className="text-[10px] text-gray-500 text-center">
							{t("supply-program:market.priceHint")}
						</p>
					</div>
				</div>
			)}
		</ProgramPage>
	);
};

export default Market;
