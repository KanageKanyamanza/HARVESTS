// Jour 99 — fiche d'un panier (producteur, vue partagée avec l'admin).
import React, { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
	FiArchive,
	FiCopy,
	FiEdit,
	FiEyeOff,
	FiPackage,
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
	BackLink,
	BasketPhoto,
	ProgramHeader,
	ProgramPage,
	ProgramSkeleton,
	cardClass,
	primaryButtonClass,
	secondaryButtonClass,
	sectionTitleClass,
} from "../restaurateur/ProgramLayout";

const STATUS_BADGE = {
	draft: "bg-slate-100 text-slate-700 border-slate-200",
	published: "bg-emerald-50 text-emerald-700 border-emerald-100",
	hidden: "bg-amber-50 text-amber-700 border-amber-100",
	archived: "bg-gray-100 text-gray-500 border-gray-200",
};

/** Vue partagée producteur / admin. */
export function BasketDetailView({ service, basePath }) {
	const { t } = useTranslation("basket");
	const { id } = useParams();
	const navigate = useNavigate();
	const { showError, showSuccess } = useNotifications();
	const language = getCurrentLanguage();
	const [basket, setBasket] = useState(null);
	const [loading, setLoading] = useState(true);
	const [failed, setFailed] = useState(false);

	const load = useCallback(async () => {
		setLoading(true);
		setFailed(false);
		try {
			const response = await service.get(id);
			setBasket(response?.data?.data?.basket || null);
		} catch {
			setFailed(true);
			showError(t("basket:detail.loadError"));
		} finally {
			setLoading(false);
		}
	}, [id, service, showError, t]);

	useEffect(() => {
		load();
	}, [load]);

	const STATUS_BY_ACTION = { publish: "published", hide: "hidden", archive: "archived", restore: "hidden" };

	const handleAction = async (action) => {
		if (action === "edit") return navigate(`${basePath}/${id}/edit`);
		if (action === "archive" && !window.confirm(t("basket:confirmArchive"))) return;
		if (action === "delete" && !window.confirm(t("basket:confirmDelete"))) return;
		try {
			if (action === "delete") {
				await service.remove(id);
				showSuccess(t("basket:list.deleted"));
				return navigate(basePath);
			}
			if (action === "duplicate") {
				const response = await service.duplicate(id);
				showSuccess(t("basket:list.duplicated"));
				const newId = response?.data?.data?.basket?._id;
				if (newId) return navigate(`${basePath}/${newId}`);
			} else {
				await service.setStatus(id, STATUS_BY_ACTION[action] || action);
				showSuccess(t("basket:list.statusUpdated"));
			}
			await load();
		} catch (error) {
			const message = error?.response?.status === 409 ? error?.response?.data?.message : null;
			showError(typeof message === "string" && message ? message : t("basket:error"));
		}
	};

	const actionButton = (action, Icon, primary = false, disabled = false) => (
		<button
			type="button"
			disabled={disabled}
			onClick={() => handleAction(action)}
			aria-label={t(`basket:actions.${action}`)}
			title={t(`basket:actions.${action}`)}
			className={primary ? primaryButtonClass : secondaryButtonClass}
		>
			<Icon className="h-4 w-4" aria-hidden="true" />
			<span>{t(`basket:actions.${action}`)}</span>
		</button>
	);

	if (loading) {
		return (
			<ProgramPage>
				<ProgramSkeleton />
			</ProgramPage>
		);
	}

	if (failed || !basket) {
		return (
			<ProgramPage>
				<div className="bg-white/70 backdrop-blur-xl rounded-[1.5rem] border border-white/60 p-10 text-center">
					<p className="text-sm font-bold text-gray-700">{t("basket:detail.loadError")}</p>
					<button type="button" onClick={load} className="mt-4 inline-flex items-center px-5 py-2.5 bg-orange-50 text-orange-700 font-bold rounded-xl text-xs uppercase tracking-wider hover:bg-orange-100 transition-colors">
						{t("basket:retry")}
					</button>
				</div>
			</ProgramPage>
		);
	}

	const archived = basket.status === "archived";
	const lines = basket.lines || [];
	const hasWeight = typeof basket.totalWeight === "number" && Number.isFinite(basket.totalWeight);
	const photo = typeof basket.photo === "string" ? basket.photo : null;

	return (
		<ProgramPage>
			<BackLink onClick={() => navigate(basePath)}>{t("basket:backToList")}</BackLink>
			<ProgramHeader
				eyebrow={t("basket:eyebrow")}
				title={toPlainText(basket.name)}
				subtitle={toPlainText(basket.description)}
				actions={
					<>
						{actionButton("edit", FiEdit, !archived, archived)}
						{basket.status !== "published" && !archived && actionButton("publish", FiUpload, true)}
						{basket.status === "published" && actionButton("hide", FiEyeOff)}
						{!archived && actionButton("archive", FiArchive)}
						{archived && actionButton("restore", FiRotateCcw, true)}
						{actionButton("duplicate", FiCopy)}
						{basket.status !== "published" && !(basket.subscriberCount > 0) && actionButton("delete", FiTrash2)}
					</>
				}
			/>

			{/* Photo et chiffres côte à côte : la photo ne prend plus toute la largeur. */}
			<div className="bg-white/70 backdrop-blur-xl rounded-[1.5rem] border border-white/60 shadow-sm overflow-hidden grid md:grid-cols-[minmax(0,300px)_1fr]">
				<BasketPhoto
					src={photo}
					alt={toPlainText(basket.name)}
					className="aspect-[4/3] md:aspect-auto md:h-full md:min-h-[220px]"
					iconClassName="h-12 w-12"
					imgClassName={archived ? "grayscale" : ""}
				/>
				<div className="p-5 md:p-6 space-y-4">
					<div className="flex flex-wrap items-center gap-3">
						<span
							className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full border ${
								STATUS_BADGE[basket.status] || STATUS_BADGE.draft
							}`}
						>
							{t(`basket:status.${basket.status}`)}
						</span>
						{basket.description && (
							<p className="text-sm text-gray-600">{toPlainText(basket.description)}</p>
						)}
					</div>
					<div className="grid gap-3 grid-cols-2 xl:grid-cols-4">
						<div className="rounded-2xl bg-gray-50/80 border border-gray-100 px-4 py-3">
							<p className="text-xs font-semibold text-gray-500">{t("basket:list.price")}</p>
							<p className="text-lg font-[900] text-gray-900 mt-0.5">{formatPriceForLanguage(basket.price || 0, "FCFA", language)}</p>
						</div>
						<div className="rounded-2xl bg-gray-50/80 border border-gray-100 px-4 py-3">
							<p className="text-xs font-semibold text-gray-500">{t("basket:detail.referenceTotal")}</p>
							<p className="text-lg font-[900] text-gray-900 mt-0.5">{formatPriceForLanguage(basket.referenceTotal || 0, "FCFA", language)}</p>
						</div>
						<div className="rounded-2xl bg-gray-50/80 border border-gray-100 px-4 py-3">
							<p className="text-xs font-semibold text-gray-500">{t("basket:detail.weight")}</p>
							<p className="text-lg font-[900] text-gray-900 mt-0.5">{hasWeight
								? t("basket:editor.weightValue", { value: basket.totalWeight })
								: "—"}</p>
						</div>
						<div className="rounded-2xl bg-gray-50/80 border border-gray-100 px-4 py-3">
							<p className="text-xs font-semibold text-gray-500">{t("basket:detail.subscribers")}</p>
							<p className="text-lg font-[900] text-gray-900 mt-0.5">{basket.subscriberCount || 0}</p>
						</div>
					</div>
				</div>
			</div>

			<section className={cardClass}>
				<h2 className={sectionTitleClass}>{t("basket:detail.contents")}</h2>
				{lines.length === 0 ? (
					<p className="text-sm font-medium text-gray-600">{t("basket:detail.noLines")}</p>
				) : (
					<ul className="divide-y divide-gray-100">
						{lines.map((line, index) => {
							const season = line.seasonality;
							const substitution = season?.substitutions?.[0];
							return (
								<li key={`${line.product}-${index}`} className="flex flex-wrap items-center justify-between gap-3 py-3">
									<div className="flex items-center gap-3 min-w-0">
										<div className="w-9 h-9 rounded-xl bg-orange-50 flex items-center justify-center shrink-0">
											<FiPackage className="h-4 w-4 text-orange-500" aria-hidden="true" />
										</div>
										<div className="min-w-0">
											<p className="text-sm font-semibold text-gray-900 truncate">
												{toPlainText(line.name) || line.product}
											</p>
											<p className="text-xs text-gray-500">
												{line.quantity} {line.unit} · {formatPriceForLanguage(line.referencePrice || 0, "FCFA", language)}
											</p>
											{season?.proposeSubstitution && substitution && (
												<p className="text-xs font-semibold text-amber-700 mt-1">
													{t("basket:detail.outOfSeason")} · {t("basket:detail.substitute", { name: toPlainText(substitution.name) || substitution.product })}
												</p>
											)}
										</div>
									</div>
								</li>
							);
						})}
					</ul>
				)}
			</section>
		</ProgramPage>
	);
}

const BasketDetail = () => (
	<BasketDetailView service={basketService.producer} basePath="/producer/baskets" />
);

export default BasketDetail;
