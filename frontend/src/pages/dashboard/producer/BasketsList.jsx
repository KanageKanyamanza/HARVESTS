// Jour 99 — liste des paniers composés par le producteur.
// La vue est partagée avec l'admin (AdminBaskets) : seul le service et la base
// de navigation changent. Les styles viennent de ProgramLayout, comme les
// autres écrans d'approvisionnement.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
	FiArchive,
	FiCopy,
	FiEdit,
	FiEyeOff,
	FiMoreHorizontal,
	FiPlus,
	FiRotateCcw,
	FiTrash2,
	FiUpload,
} from "react-icons/fi";
import { useNotifications } from "../../../hooks/useNotifications";
import { basketService } from "../../../services/basketService";
import { formatPriceForLanguage } from "../../../utils/priceFormat";
import { getCurrentLanguage } from "../../../utils/i18n";
import { toPlainText } from "../../../utils/textHelpers";
import {
	BasketPhoto,
	ProgramHeader,
	ProgramPage,
	ProgramSkeleton,
	primaryButtonClass,
} from "../restaurateur/ProgramLayout";

const STATUS_BADGE = {
	draft: "bg-slate-100 text-slate-700 border-slate-200",
	published: "bg-emerald-50 text-emerald-700 border-emerald-100",
	hidden: "bg-amber-50 text-amber-700 border-amber-100",
	archived: "bg-gray-100 text-gray-500 border-gray-200",
};

const FILTERS = ["all", "draft", "published", "hidden", "archived"];

/** Vue partagée producteur / admin. */
export function BasketsListView({ service, basePath }) {
	const { t } = useTranslation("basket");
	const navigate = useNavigate();
	const { showError, showSuccess } = useNotifications();
	const language = getCurrentLanguage();
	const [status, setStatus] = useState("all");
	const [baskets, setBaskets] = useState([]);
	const [loading, setLoading] = useState(true);
	const [failed, setFailed] = useState(false);
	const [openMenu, setOpenMenu] = useState(null);
	const menuRef = useRef(null);

	const load = useCallback(async () => {
		setLoading(true);
		setFailed(false);
		try {
			const response = await service.list(
				status === "all" ? {} : { status },
			);
			setBaskets(response?.data?.data?.baskets || []);
		} catch {
			setFailed(true);
			showError(t("basket:error"));
		} finally {
			setLoading(false);
		}
	}, [service, showError, status, t]);

	useEffect(() => {
		load();
	}, [load]);

	useEffect(() => {
		if (!openMenu) return undefined;
		const onPointer = (event) => {
			if (menuRef.current && !menuRef.current.contains(event.target)) setOpenMenu(null);
		};
		const onKey = (event) => {
			if (event.key === "Escape") setOpenMenu(null);
		};
		document.addEventListener("mousedown", onPointer);
		document.addEventListener("keydown", onKey);
		return () => {
			document.removeEventListener("mousedown", onPointer);
			document.removeEventListener("keydown", onKey);
		};
	}, [openMenu]);

	const STATUS_BY_ACTION = { publish: "published", hide: "hidden", archive: "archived", restore: "hidden" };

	const handleAction = async (basket, action) => {
		setOpenMenu(null);
		if (action === "view") return navigate(`${basePath}/${basket._id}`);
		if (action === "edit") return navigate(`${basePath}/${basket._id}/edit`);
		if (action === "archive" && !window.confirm(t("basket:confirmArchive"))) return;
		if (action === "delete" && !window.confirm(t("basket:confirmDelete"))) return;
		try {
			if (action === "delete") {
				await service.remove(basket._id);
				showSuccess(t("basket:list.deleted"));
			} else if (action === "duplicate") {
				await service.duplicate(basket._id);
				showSuccess(t("basket:list.duplicated"));
			} else {
				await service.setStatus(basket._id, STATUS_BY_ACTION[action] || action);
				showSuccess(t("basket:list.statusUpdated"));
			}
			await load();
		} catch (error) {
			// 409 « déjà souscrit » : le message serveur dit d'archiver plutôt.
			const message = error?.response?.status === 409 ? error?.response?.data?.message : null;
			showError(typeof message === "string" && message ? message : t("basket:error"));
		}
	};

	const menuActions = (basket) => {
		const archived = basket.status === "archived";
		const items = [];
		if (basket.status !== "published" && !archived) items.push({ action: "publish", icon: FiUpload });
		if (basket.status === "published") items.push({ action: "hide", icon: FiEyeOff });
		if (!archived) items.push({ action: "archive", icon: FiArchive });
		items.push({ action: "duplicate", icon: FiCopy });
		if (basket.status !== "published" && !(basket.subscriberCount > 0)) items.push({ action: "delete", icon: FiTrash2, danger: true });
		return items;
	};

	return (
		<ProgramPage>
			<ProgramHeader
				eyebrow={t("basket:eyebrow")}
				title={t("basket:titleStart")}
				highlight={t("basket:titleHighlight")}
				subtitle={t("basket:subtitle")}
				actions={
					<button
						type="button"
						onClick={() => navigate(`${basePath}/new`)}
						className={`${primaryButtonClass} hover:-translate-y-1`}
					>
						<FiPlus className="w-4 h-4" aria-hidden="true" />
						{t("basket:newBasket")}
					</button>
				}
			/>

			<div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("basket:filter.label")}>
				{FILTERS.map((key) => (
					<button
						key={key}
						type="button"
						onClick={() => setStatus(key)}
						aria-pressed={status === key}
						className={`rounded-full border px-4 py-2 text-[10px] font-black uppercase tracking-widest transition-all ${
							status === key
								? "border-gray-900 bg-gray-900 text-white"
								: "border-gray-200 bg-white/70 text-gray-600 hover:border-orange-400 hover:text-orange-600"
						}`}
					>
						{t(`basket:filter.${key}`)}
					</button>
				))}
			</div>

			{loading ? (
				<ProgramSkeleton />
			) : failed ? (
				<div className="bg-white/70 backdrop-blur-xl rounded-[1.5rem] border border-white/60 p-10 text-center">
					<p className="text-sm font-bold text-gray-700">{t("basket:error")}</p>
					<button type="button" onClick={load} className="mt-4 inline-flex items-center px-5 py-2.5 bg-orange-50 text-orange-700 font-bold rounded-xl text-xs uppercase tracking-wider hover:bg-orange-100 transition-colors">
						{t("basket:retry")}
					</button>
				</div>
			) : baskets.length === 0 ? (
				<div className="bg-white/50 backdrop-blur-sm border-2 border-dashed border-gray-200 rounded-3xl p-12 text-center">
					<h3 className="text-lg font-black text-gray-900 mb-2">{t("basket:list.empty")}</h3>
					<button
						type="button"
						onClick={() => navigate(`${basePath}/new`)}
						className="mt-2 inline-flex items-center px-5 py-2.5 bg-orange-50 text-orange-700 font-bold rounded-xl text-xs uppercase tracking-wider hover:bg-orange-100 transition-colors"
					>
						{t("basket:newBasket")}
					</button>
				</div>
			) : (
				<div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3 animate-fade-in-up delay-100">
					{baskets.map((basket) => {
						const archived = basket.status === "archived";
						const actions = menuActions(basket);
						const photo = typeof basket.photo === "string" ? basket.photo : null;
						return (
							<article
								key={basket._id}
								className={`flex gap-4 p-4 bg-white/70 backdrop-blur-xl rounded-[1.5rem] border border-white/60 shadow-sm hover:shadow-xl hover:shadow-orange-100/50 transition-all duration-300 ${archived ? "opacity-70" : ""}`}
							>
								<button
									type="button"
									onClick={() => navigate(`${basePath}/${basket._id}`)}
									aria-label={toPlainText(basket.name)}
									className="shrink-0 self-start w-24 h-24 sm:w-28 sm:h-28 rounded-2xl overflow-hidden"
								>
									<BasketPhoto
										src={photo}
										alt={toPlainText(basket.name)}
										className={`w-full h-full ${archived ? "grayscale" : ""}`}
										iconClassName="h-8 w-8"
									/>
								</button>
								<div className="flex-1 min-w-0 space-y-3">
									<div className="flex items-start justify-between gap-3">
										<button
											type="button"
											onClick={() => navigate(`${basePath}/${basket._id}`)}
											className="text-left min-w-0"
										>
											<h2 className="text-base font-[900] text-gray-900 tracking-tight leading-tight truncate">
												{toPlainText(basket.name)}
											</h2>
											{basket.description && (
												<p className="text-xs text-gray-500 mt-1 line-clamp-1">{toPlainText(basket.description)}</p>
											)}
										</button>
										<span
											className={`shrink-0 text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full border ${
												STATUS_BADGE[basket.status] || STATUS_BADGE.draft
											}`}
										>
											{t(`basket:status.${basket.status}`)}
										</span>
									</div>

									<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600">
										<span className="font-semibold text-gray-900">{(basket.lines || []).length} {t("basket:list.lines")}</span>
										<span className="text-gray-300" aria-hidden="true">·</span>
										<span>{basket.subscriberCount || 0} {t("basket:list.subscribers")}</span>
										<span className="text-gray-300" aria-hidden="true">·</span>
										<span className="font-semibold text-gray-900">{formatPriceForLanguage(basket.price || 0, "FCFA", language)}</span>
									</div>

									<div className="flex items-center gap-2">
										<button
											type="button"
											onClick={() => handleAction(basket, archived ? "restore" : "edit")}
											className="inline-flex items-center gap-2 rounded-xl bg-gray-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-orange-600 transition-colors"
										>
											{archived ? <FiRotateCcw className="h-4 w-4" aria-hidden="true" /> : <FiEdit className="h-4 w-4" aria-hidden="true" />}
											{t(`basket:actions.${archived ? "restore" : "edit"}`)}
										</button>
										{actions.length > 0 && (
											<div className="relative ml-auto" ref={openMenu === basket._id ? menuRef : null}>
												<button
													type="button"
													aria-haspopup="menu"
													aria-expanded={openMenu === basket._id}
													aria-label={t("basket:moreActions")}
													onClick={() => setOpenMenu((current) => (current === basket._id ? null : basket._id))}
													className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-gray-200 bg-white text-gray-600 hover:border-orange-400 hover:text-orange-600 transition-colors"
												>
													<FiMoreHorizontal className="h-5 w-5" aria-hidden="true" />
												</button>
												{openMenu === basket._id && (
													<div role="menu" className="absolute right-0 top-11 z-30 min-w-[180px] rounded-2xl border border-gray-100 bg-white shadow-xl p-1.5">
														{actions.map(({ action, icon: Icon, danger }) => (
															<button
																key={action}
																type="button"
																role="menuitem"
																onClick={() => handleAction(basket, action)}
																className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${danger ? "text-red-600 hover:bg-red-50" : "text-gray-700 hover:bg-gray-50"}`}
															>
																<Icon className="h-4 w-4" aria-hidden="true" />
																{t(`basket:actions.${action}`)}
															</button>
														))}
													</div>
												)}
											</div>
										)}
									</div>
								</div>
							</article>
						);
					})}
				</div>
			)}
		</ProgramPage>
	);
}

const BasketsList = () => (
	<BasketsListView service={basketService.producer} basePath="/producer/baskets" />
);

export default BasketsList;
