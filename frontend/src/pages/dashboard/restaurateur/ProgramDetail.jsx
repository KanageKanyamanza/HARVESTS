// Jour 96 — suivi, saut, pause et historique.
// Jour 100 — le contenu du panier appartient à son créateur : les lignes sont
// affichées en lecture seule, l'ajustement des quantités est retiré.
import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
	FiCalendar,
	FiPackage,
	FiPause,
	FiPlay,
	FiSkipForward,
} from "react-icons/fi";
import { useNotifications } from "../../../hooks/useNotifications";
import { supplyProgramService } from "../../../services";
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
	cardClass,
	secondaryButtonClass,
	sectionTitleClass,
} from "./ProgramLayout";
import { isPlanRequired, useProgramBase } from "./useProgramBase";

const formatDate = (value) => {
	if (!value) return "—";
	const language = getCurrentLanguage() === "en" ? "en-GB" : "fr-FR";
	return new Date(value).toLocaleDateString(language, {
		weekday: "long",
		day: "numeric",
		month: "long",
		year: "numeric",
		timeZone: "UTC",
	});
};

// Miroir côté client de `modificationState` (backend/utils/supplyProgramView).
// Le backend reste la source de vérité : cette fonction ne sert qu'à désactiver
// le bouton « sauter » et choisir le message, jamais à autoriser une écriture.
const canAdjust = (occurrence, now = Date.now()) => {
	if (!occurrence || occurrence.status !== "scheduled" || occurrence.frozenAt) {
		return { allowed: false, reason: occurrence?.status === "frozen" ? "frozen" : "closed" };
	}
	const delivery = new Date(occurrence.date);
	const cutoff = new Date(delivery);
	cutoff.setUTCDate(cutoff.getUTCDate() - 1);
	cutoff.setUTCHours(18, 0, 0, 0);
	if (now >= cutoff.getTime()) return { allowed: false, reason: "cutoff" };
	if (delivery.getTime() <= now) return { allowed: false, reason: "closed" };
	return { allowed: true, reason: null };
};

const ProgramDetail = () => {
	const { id } = useParams();
	const { t } = useTranslation(["supply-program", "basket", "common"]);
	const navigate = useNavigate();
	const programBase = useProgramBase();
	const { showError, showSuccess } = useNotifications();
	const [detail, setDetail] = useState(null);
	const [history, setHistory] = useState([]);
	const [loading, setLoading] = useState(true);
	const [locked, setLocked] = useState(false);
	const [saving, setSaving] = useState(false);

	const load = async () => {
		try {
			const [detailRes, historyRes] = await Promise.all([
				supplyProgramService.get(id),
				supplyProgramService.history(id),
			]);
			setDetail(detailRes?.data?.data || {});
			setHistory(historyRes?.data?.data?.history || []);
		} catch (error) {
			if (isPlanRequired(error)) setLocked(true);
			else showError(t("supply-program:detail.loadError"));
		} finally {
			setLoading(false);
		}
	};

	useEffect(() => {
		load();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [id]);

	const next = (detail?.upcoming || []).find(
		(occurrence) => occurrence.status === "scheduled" || occurrence.status === "frozen"
	);
	const state = canAdjust(next);
	const blockKey =
		state.reason === "cutoff"
			? "cutoff"
			: state.reason === "frozen"
				? "frozen"
				: "closed";

	const skip = async () => {
		if (!next) return;
		setSaving(true);
		try {
			await supplyProgramService.skipOccurrence(id, next._id);
			showSuccess(t("supply-program:detail.skipped"));
			await load();
		} catch (error) {
			showError(error.response?.data?.message || t("supply-program:detail.skipError"));
		} finally {
			setSaving(false);
		}
	};

	const toggleStatus = async () => {
		const status = detail?.program?.status === "active" ? "paused" : "active";
		setSaving(true);
		try {
			await supplyProgramService.setStatus(id, status);
			showSuccess(t("supply-program:saved"));
			await load();
		} catch {
			showError(t("supply-program:detail.statusError"));
		} finally {
			setSaving(false);
		}
	};

	// Se désabonner : définitif. Les livraisons « prévues » sont annulées ; une
	// livraison déjà figée (cut-off passé) reste due.
	const unsubscribe = async () => {
		if (!window.confirm(t("supply-program:detail.unsubscribeConfirm"))) return;
		setSaving(true);
		try {
			await supplyProgramService.setStatus(id, "cancelled");
			showSuccess(t("supply-program:detail.unsubscribed"));
			await load();
		} catch (error) {
			const message = error?.response?.status < 500 ? error?.response?.data?.message : null;
			showError(message || t("supply-program:detail.statusError"));
		} finally {
			setSaving(false);
		}
	};

	const language = getCurrentLanguage();
	const isActive = detail?.program?.status === "active";
	const isCancelled = detail?.program?.status === "cancelled";

	if (loading) {
		return (
			<ProgramPage>
				<ProgramSkeleton />
			</ProgramPage>
		);
	}

	if (locked) return <ProgramLockedPage />;

	if (!detail) {
		return (
			<ProgramPage>
				<BackLink onClick={() => navigate(programBase)}>
					{t("supply-program:backToPrograms")}
				</BackLink>
				<div className="bg-white/50 backdrop-blur-sm border-2 border-dashed border-gray-200 rounded-3xl p-12 text-center">
					<p className="text-sm font-bold text-gray-800">
						{t("supply-program:detail.loadError")}
					</p>
				</div>
			</ProgramPage>
		);
	}

	return (
		<ProgramPage>
			<BackLink onClick={() => navigate(programBase)}>
				{t("supply-program:backToPrograms")}
			</BackLink>

			<ProgramHeader
				eyebrow={t("supply-program:detail.title")}
				title={toPlainText(detail.name, "")}
				subtitle={`${t(`supply-program:rhythm.${detail.rhythm}`)} · ${detail.lineCount} ${t("supply-program:list.products")}`}
				actions={
					<>
						<span
							className={`text-[10px] font-black uppercase tracking-wider px-3 py-1.5 rounded-full border ${
								isActive
									? "bg-emerald-50 text-emerald-700 border-emerald-100"
									: isCancelled
										? "bg-red-50 text-red-700 border-red-100"
										: "bg-amber-50 text-amber-700 border-amber-100"
							}`}
						>
							{t(`supply-program:status.${detail.program?.status || "active"}`)}
						</span>
						{!isCancelled && (
							<button
								type="button"
								onClick={toggleStatus}
								disabled={saving}
								className={secondaryButtonClass}
							>
								{isActive ? <FiPause aria-hidden="true" /> : <FiPlay aria-hidden="true" />}
								{isActive
									? t("supply-program:detail.pause")
									: t("supply-program:detail.resume")}
							</button>
						)}
					</>
				}
			/>

			{isCancelled && (
				<div className="rounded-2xl border border-red-100 bg-red-50/70 px-5 py-4">
					<p className="text-sm font-black text-red-800">{t("supply-program:detail.cancelledTitle")}</p>
					<p className="text-xs text-red-800 mt-1">{t("supply-program:detail.cancelledMessage")}</p>
				</div>
			)}

			<div className="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-fade-in-up">
				<section className={`${cardClass} lg:col-span-2`}>
					<div className="flex flex-wrap items-start justify-between gap-3">
						<div>
							<h2 className={`${sectionTitleClass} flex items-center gap-2`}>
								<FiCalendar className="text-orange-500" aria-hidden="true" />
								{t("supply-program:detail.nextDelivery")}
							</h2>
							{next && !isCancelled && (
								<p className="text-sm font-semibold text-gray-900 mt-1 first-letter:uppercase">
									{formatDate(next.date)}
								</p>
							)}
						</div>
						{next && !isCancelled && (
							<span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full border bg-orange-50 text-orange-700 border-orange-100">
								{t(`supply-program:occurrenceStatus.${next.status}`)}
							</span>
						)}
					</div>

					{isCancelled ? (
						<div className="rounded-2xl bg-gray-50/70 border border-gray-100 p-6 text-center">
							<p className="text-sm font-semibold text-gray-700">{t("supply-program:detail.cancelledMessage")}</p>
						</div>
					) : next ? (
						<>
							{!state.allowed && (
								<div className="rounded-2xl bg-amber-50/80 border border-amber-200 p-4">
									<p className="text-sm font-bold text-amber-900">
										{t(`supply-program:detail.${blockKey}Title`)}
									</p>
									<p className="text-xs text-amber-900 mt-1">
										{t(`supply-program:detail.${blockKey}Message`)}
									</p>
								</div>
							)}
							<div className="space-y-2">
								{(next.lines || []).map((line) => (
									<div
										key={String(line.product?._id || line.product)}
										className="flex items-center justify-between gap-3 rounded-2xl bg-gray-50/70 border border-gray-100 px-4 py-3"
									>
										<BasketPhoto
											src={line.image}
											alt={toPlainText(line.name, "")}
											className="w-10 h-10 rounded-xl shrink-0"
											iconClassName="h-4 w-4"
										/>
										<span className="flex-1 min-w-0 text-sm font-semibold text-gray-900 truncate">
											{toPlainText(line.name, "") || String(line.product?._id || line.product)}
										</span>
										<span className="text-xs text-gray-500 whitespace-nowrap">
											{formatPriceForLanguage(line.referencePrice, "FCFA", language)} / {line.unit}
										</span>
										<span className="text-xs font-semibold text-gray-700 whitespace-nowrap">
											{line.quantity} {line.unit}
										</span>
									</div>
								))}
							</div>
							<p className="text-[11px] text-gray-500 mt-3">
								{t("supply-program:detail.readonlyHint")}
							</p>
							<div className="flex flex-wrap gap-3 pt-1">
								<button
									type="button"
									onClick={skip}
									disabled={!state.allowed || saving}
									className={secondaryButtonClass}
								>
									<FiSkipForward aria-hidden="true" />
									{t("supply-program:detail.skip")}
								</button>
							</div>
						</>
					) : (
						<p className="text-sm text-gray-500">{t("supply-program:list.noDate")}</p>
					)}
				</section>

				<aside className="space-y-6">
					{detail.basket && (
						<div className={cardClass}>
							<h2 className={sectionTitleClass}>{t("basket:subscribe.basket")}</h2>
							<div className="flex items-start gap-3 mt-3">
								<BasketPhoto
									src={detail.basket.photo}
									alt={toPlainText(detail.basket.name, "")}
									className="w-20 h-20 rounded-2xl shrink-0"
									iconClassName="h-6 w-6"
								/>
								<div className="min-w-0">
									<p className="text-sm font-[900] text-gray-900">
										{toPlainText(detail.basket.name, "")}
									</p>
									<p className="text-xs text-gray-500 mt-1">
										{t("basket:subscribe.quantity")}: {detail.basket.quantity}
									</p>
									<p className="text-base font-[1000] text-gray-900 mt-2">
										{formatPriceForLanguage(detail.indicativeTotal, "FCFA", language)}
									</p>
								</div>
							</div>
							{(detail.basket.lines || []).length > 0 && (
								<ul className="mt-4 space-y-2">
									{detail.basket.lines.map((line) => (
										<li key={String(line.product)} className="flex items-center gap-2.5">
											<BasketPhoto
												src={line.image}
												alt={toPlainText(line.name, "")}
												className="w-9 h-9 rounded-lg shrink-0"
												iconClassName="h-3.5 w-3.5"
											/>
											<span className="flex-1 min-w-0 text-xs font-semibold text-gray-900 truncate">
												{toPlainText(line.name, "") || String(line.product)}
											</span>
											<span className="text-xs text-gray-500 whitespace-nowrap">
												{line.quantity} {line.unit}
											</span>
										</li>
									))}
								</ul>
							)}
						</div>
					)}
					<div className={cardClass}>
						<h2 className={sectionTitleClass}>{t("supply-program:detail.history")}</h2>
						{history.length === 0 ? (
							<p className="text-sm text-gray-500">{t("supply-program:detail.emptyHistory")}</p>
						) : (
							<ul className="space-y-2">
								{history.map((occurrence) => (
									<li
										key={occurrence._id}
										className="flex items-center justify-between gap-3 rounded-xl bg-gray-50/70 border border-gray-100 px-3 py-2.5 text-sm"
									>
										<span className="font-medium text-gray-900 first-letter:uppercase">
											{formatDate(occurrence.date)}
										</span>
										<span
											className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full ${
												occurrence.status === "delivered"
													? "bg-emerald-50 text-emerald-700"
													: "bg-gray-100 text-gray-600"
											}`}
										>
											{t(`supply-program:occurrenceStatus.${occurrence.status}`)}
										</span>
									</li>
								))}
							</ul>
						)}
					</div>
					{!isCancelled && (
						<div className="bg-white/70 backdrop-blur-xl rounded-[1.5rem] border border-white/60 shadow-sm p-5">
							<h2 className="text-sm font-[900] text-gray-900 tracking-tight">{t("supply-program:detail.manageSubscription")}</h2>
							<p className="text-xs text-gray-500 mt-1">{t("supply-program:detail.manageSubscriptionHint")}</p>
							<button
								type="button"
								onClick={unsubscribe}
								disabled={saving}
								className="mt-3 inline-flex items-center text-sm font-semibold text-red-600 hover:text-red-700 hover:underline disabled:opacity-40 transition-colors"
							>
								{t("supply-program:detail.unsubscribe")}
							</button>
						</div>
					)}
				</aside>
			</div>
		</ProgramPage>
	);
};

export default ProgramDetail;
