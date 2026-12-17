// Jour 99 — liste des paniers composés par le producteur.
// La vue est partagée avec l'admin (AdminBaskets) : seul le service et la base
// de navigation changent. Les styles viennent de ProgramLayout, comme les
// autres écrans d'approvisionnement.
import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
	FiArchive,
	FiCopy,
	FiEdit,
	FiEye,
	FiEyeOff,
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
	ProgramHeader,
	ProgramPage,
	ProgramSkeleton,
	primaryButtonClass,
} from "../restaurateur/ProgramLayout";

const STATUS_BADGE = {
	draft: "bg-slate-100 text-slate-700 border-slate-200",
	published: "bg-emerald-50 text-emerald-700 border-emerald-100",
	hidden: "bg-amber-50 text-amber-700 border-amber-100",
	archived: "bg-gray-100 text-gray-600 border-gray-200",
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

	const STATUS_BY_ACTION = { publish: "published", hide: "hidden", archive: "archived", restore: "hidden" };

	const handleAction = async (basket, action) => {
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

	const actionButton = (basket, action, Icon, disabled = false) => (
		<button
			type="button"
			disabled={disabled}
			onClick={() => handleAction(basket, action)}
			aria-label={t(`basket:actions.${action}`)}
			title={t(`basket:actions.${action}`)}
			className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-[10px] font-black uppercase tracking-wider text-gray-700 hover:border-orange-400 hover:text-orange-600 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
		>
			<Icon className="h-3.5 w-3.5" aria-hidden="true" />
			<span>{t(`basket:actions.${action}`)}</span>
		</button>
	);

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
						return (
							<article
								key={basket._id}
								className="bg-white/70 backdrop-blur-xl rounded-[1.5rem] border border-white/60 shadow-sm p-6 hover:shadow-xl hover:shadow-orange-100/50 transition-all duration-300 space-y-4"
							>
								<div className="flex items-start justify-between gap-3">
									<button
										type="button"
										onClick={() => navigate(`${basePath}/${basket._id}`)}
										className="text-left min-w-0"
									>
										<h2 className="text-lg font-[900] text-gray-900 tracking-tight leading-tight truncate">
											{toPlainText(basket.name)}
										</h2>
										<span className="mt-1 inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-orange-600">
											{t("basket:list.open")}
											<FiEye className="h-3.5 w-3.5" aria-hidden="true" />
										</span>
									</button>
									<span
										className={`shrink-0 text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full border ${
											STATUS_BADGE[basket.status] || STATUS_BADGE.draft
										}`}
									>
										{t(`basket:status.${basket.status}`)}
									</span>
								</div>

								{basket.description && (
									<p className="text-xs text-gray-600 font-medium line-clamp-2">
										{toPlainText(basket.description)}
									</p>
								)}

								<div className="grid grid-cols-2 gap-3">
									<div className="rounded-2xl bg-orange-50/60 border border-orange-100/60 p-3">
										<p className="text-[10px] font-black uppercase tracking-widest text-gray-600">
											{t("basket:list.price")}
										</p>
										<p className="text-base font-[900] text-gray-900 mt-1">
											{formatPriceForLanguage(basket.price || 0, "FCFA", language)}
										</p>
									</div>
									<div className="rounded-2xl bg-gray-50/80 border border-gray-100 p-3 space-y-1">
										<p className="text-[10px] font-black uppercase tracking-widest text-gray-600">
											{t("basket:list.lines")} · {t("basket:list.subscribers")}
										</p>
										<p className="text-base font-[900] text-gray-900">
											{(basket.lines || []).length} · {basket.subscriberCount || 0}
										</p>
									</div>
								</div>

								<div className="flex flex-wrap gap-2 pt-1">
									{actionButton(basket, "edit", FiEdit, archived)}
									{basket.status !== "published" && !archived &&
										actionButton(basket, "publish", FiUpload)}
									{basket.status === "published" &&
										actionButton(basket, "hide", FiEyeOff)}
									{!archived && actionButton(basket, "archive", FiArchive)}
									{archived && actionButton(basket, "restore", FiRotateCcw)}
									{actionButton(basket, "duplicate", FiCopy)}
									{!(basket.subscriberCount > 0) && actionButton(basket, "delete", FiTrash2)}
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
