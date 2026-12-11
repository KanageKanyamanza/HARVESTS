// Jour 96 — ajustement d'une occurrence, saut, pause et historique.
import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FiCalendar, FiPause, FiPlay, FiSkipForward } from "react-icons/fi";
import { useNotifications } from "../../../hooks/useNotifications";
import { supplyProgramService } from "../../../services";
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
	primaryButtonClass,
	secondaryButtonClass,
	sectionTitleClass,
} from "./ProgramLayout";
import { isPlanRequired, useProgramBase } from "./useProgramBase";

const inputClass =
	"w-20 px-3 py-2 bg-white border border-gray-200 rounded-xl text-sm font-bold text-gray-900 text-right focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 disabled:bg-gray-100 disabled:text-gray-500";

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
// le bouton et choisir le message, jamais à autoriser l'écriture.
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
	const { t } = useTranslation(["supply-program", "common"]);
	const navigate = useNavigate();
	const programBase = useProgramBase();
	const { showError, showSuccess } = useNotifications();
	const [detail, setDetail] = useState(null);
	const [history, setHistory] = useState([]);
	const [loading, setLoading] = useState(true);
	const [locked, setLocked] = useState(false);
	const [draft, setDraft] = useState([]);
	const [saving, setSaving] = useState(false);

	const load = async () => {
		try {
			const [detailRes, historyRes] = await Promise.all([
				supplyProgramService.get(id),
				supplyProgramService.history(id),
			]);
			const data = detailRes?.data?.data || {};
			setDetail(data);
			setHistory(historyRes?.data?.data?.history || []);
			setDraft((data.upcoming || []).map((occurrence) => ({
				id: occurrence._id,
				lines: (occurrence.lines || []).map((line) => ({
					product: String(line.product?._id || line.product),
					label: toPlainText(line.name || line.product?.name, ""),
					quantity: line.quantity,
					unit: line.unit,
					referencePrice: line.referencePrice,
				})),
			})));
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
	const nextDraft = draft.find((item) => item.id === next?._id);
	const state = canAdjust(next);
	const blockKey =
		state.reason === "cutoff"
			? "cutoff"
			: state.reason === "frozen"
				? "frozen"
				: "closed";

	const save = async () => {
		if (!next || !nextDraft) return;
		setSaving(true);
		try {
			await supplyProgramService.updateOccurrence(
				id,
				next._id,
				nextDraft.lines.map(({ product, quantity }) => ({ product, quantity }))
			);
			showSuccess(t("supply-program:saved"));
			await load();
		} catch (error) {
			showError(error.response?.data?.message || t("supply-program:detail.updateError"));
		} finally {
			setSaving(false);
		}
	};

	const skip = async () => {
		if (!next) return;
		setSaving(true);
		try {
			await supplyProgramService.skipOccurrence(id, next._id);
			showSuccess(t("supply-program:skipped"));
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

	const language = getCurrentLanguage();
	const isActive = detail?.program?.status === "active";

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
					<p className="text-sm font-bold text-gray-800">{t("supply-program:detail.loadError")}</p>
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
				title={detail.name}
				subtitle={`${t(`supply-program:rhythm.${detail.rhythm}`)} · ${detail.lineCount} ${t("supply-program:list.products")}`}
				actions={
					<>
						<span
							className={`text-[10px] font-black uppercase tracking-wider px-3 py-1.5 rounded-full border ${
								isActive
									? "bg-emerald-50 text-emerald-700 border-emerald-100"
									: "bg-amber-50 text-amber-700 border-amber-100"
							}`}
						>
							{t(`supply-program:status.${detail.program?.status || "active"}`)}
						</span>
						<button type="button" onClick={toggleStatus} disabled={saving} className={secondaryButtonClass}>
							{isActive ? <FiPause aria-hidden="true" /> : <FiPlay aria-hidden="true" />}
							{isActive ? t("supply-program:detail.pause") : t("supply-program:detail.resume")}
						</button>
					</>
				}
			/>

			<div className="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-fade-in-up">
				<section className={`${cardClass} lg:col-span-2`}>
					<div className="flex flex-wrap items-start justify-between gap-3">
						<div>
							<h2 className={`${sectionTitleClass} flex items-center gap-2`}>
								<FiCalendar className="text-orange-500" aria-hidden="true" />
								{t("supply-program:detail.nextDelivery")}
							</h2>
							{next && (
								<p className="text-sm font-bold text-gray-900 mt-1 first-letter:uppercase">
									{formatDate(next.date)}
								</p>
							)}
						</div>
						{next && (
							<span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full border bg-orange-50 text-orange-700 border-orange-100">
								{t(`supply-program:occurrenceStatus.${next.status}`)}
							</span>
						)}
					</div>

					{next ? (
						<>
							{!state.allowed && (
								<div className="rounded-2xl bg-amber-50/80 border border-amber-200 p-4">
									<p className="text-xs font-black text-amber-900 uppercase tracking-wider">
										{t(`supply-program:detail.${blockKey}Title`)}
									</p>
									<p className="text-xs text-amber-900 mt-1">
										{t(`supply-program:detail.${blockKey}Message`)}
									</p>
								</div>
							)}
							<div className="space-y-2">
								{(nextDraft?.lines || []).map((line) => (
									<div
										key={line.product}
										className="flex items-center gap-3 rounded-2xl bg-gray-50/70 border border-gray-100 px-4 py-3"
									>
										<span className="flex-1 min-w-0 text-sm font-bold text-gray-900 truncate">
											{line.label || line.product}
										</span>
										<span className="text-xs font-medium text-gray-500 whitespace-nowrap">
											{formatPriceForLanguage(line.referencePrice, "FCFA", language)} / {line.unit}
										</span>
										<input
											type="number"
											min="0.1"
											step="0.1"
											className={inputClass}
											disabled={!state.allowed || saving}
											aria-label={t("supply-program:create.quantity")}
											value={line.quantity}
											onChange={(event) =>
												setDraft((previous) =>
													previous.map((item) =>
														item.id === next._id
															? {
																	...item,
																	lines: item.lines.map((entry) =>
																		entry.product === line.product
																			? { ...entry, quantity: Number(event.target.value) }
																			: entry
																	),
															  }
															: item
													)
												)
											}
										/>
										<span className="w-10 text-xs font-bold text-gray-600">{line.unit}</span>
									</div>
								))}
							</div>
							<div className="flex flex-wrap gap-3 pt-1">
								<button
									type="button"
									onClick={save}
									disabled={!state.allowed || saving}
									className={primaryButtonClass}
								>
									{t("supply-program:save")}
								</button>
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

				<aside className={`${cardClass} h-fit`}>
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
				</aside>
			</div>
		</ProgramPage>
	);
};

export default ProgramDetail;
