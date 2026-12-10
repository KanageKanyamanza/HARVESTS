// Jour 96 — ajustement d'une occurrence, saut, pause et historique.
import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FiArrowLeft, FiCalendar, FiPause, FiPlay, FiSkipForward } from "react-icons/fi";
import { useNotifications } from "../../../hooks/useNotifications";
import { supplyProgramService } from "../../../services";
import { formatPriceForLanguage } from "../../../utils/priceFormat";
import { getCurrentLanguage } from "../../../utils/i18n";
import { toPlainText } from "../../../utils/textHelpers";

const inputClass =
	"w-20 px-2 py-1.5 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-orange-500/20";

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
	const { showError, showSuccess } = useNotifications();
	const [detail, setDetail] = useState(null);
	const [history, setHistory] = useState([]);
	const [loading, setLoading] = useState(true);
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
		} catch {
			showError(t("supply-program:detail.loadError"));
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

	if (loading) {
		return (
			<div className="dashboard-page p-6">
				<p className="text-sm text-gray-700">{t("supply-program:loading")}</p>
			</div>
		);
	}

	if (!detail) {
		return (
			<div className="dashboard-page p-6">
				<p className="text-sm text-gray-800">{t("supply-program:detail.loadError")}</p>
			</div>
		);
	}

	return (
		<div className="dashboard-page p-4 md:p-8 space-y-6">
			<button
				type="button"
				onClick={() => navigate("/restaurateur/programmes")}
				className="inline-flex items-center gap-2 text-sm font-bold text-gray-700 hover:text-orange-600"
			>
				<FiArrowLeft aria-hidden="true" />
				{t("supply-program:backToPrograms")}
			</button>
			<header className="flex flex-wrap items-start justify-between gap-4">
				<div>
					<h1 className="text-2xl font-black text-gray-900 tracking-tight">
						{detail.name}
					</h1>
					<p className="text-sm text-gray-700 mt-1">
						{t(`supply-program:rhythm.${detail.rhythm}`)} · {detail.lineCount}{" "}
						{t("supply-program:list.products")}
					</p>
				</div>
				<button
					type="button"
					onClick={toggleStatus}
					disabled={saving}
					className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-gray-300 text-sm font-bold text-gray-800 hover:border-orange-400 disabled:opacity-60"
				>
					{detail.program?.status === "active" ? (
						<FiPause aria-hidden="true" />
					) : (
						<FiPlay aria-hidden="true" />
					)}
					{detail.program?.status === "active"
						? t("supply-program:detail.pause")
						: t("supply-program:detail.resume")}
				</button>
			</header>

			<section className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4">
				<h2 className="text-base font-black text-gray-900 flex items-center gap-2">
					<FiCalendar aria-hidden="true" />
					{t("supply-program:detail.nextDelivery")}
				</h2>
				{next ? (
					<>
						<p className="text-sm font-bold text-gray-900">
							{formatDate(next.date)} — {t(`supply-program:occurrenceStatus.${next.status}`)}
						</p>
						{!state.allowed && (
							<div className="rounded-xl bg-amber-50 border border-amber-200 p-4">
								<p className="text-sm font-black text-amber-900">
									{t(`supply-program:detail.${blockKey}Title`)}
								</p>
								<p className="text-xs text-amber-900 mt-1">
									{t(`supply-program:detail.${blockKey}Message`)}
								</p>
							</div>
						)}
						<div className="divide-y divide-gray-100">
							{(nextDraft?.lines || []).map((line) => (
								<div key={line.product} className="flex items-center gap-3 py-2">
									<span className="flex-1 text-sm text-gray-900 truncate">
										{line.label || line.product}
									</span>
									<span className="text-xs text-gray-700">
										{formatPriceForLanguage(
											line.referencePrice,
											"FCFA",
											getCurrentLanguage()
										)}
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
									<span className="text-xs text-gray-700">{line.unit}</span>
								</div>
							))}
						</div>
						<div className="flex flex-wrap gap-3 pt-2">
							<button
								type="button"
								onClick={save}
								disabled={!state.allowed || saving}
								className="px-5 py-2.5 rounded-xl bg-orange-500 text-white text-sm font-black disabled:opacity-50 hover:bg-orange-600"
							>
								{t("supply-program:save")}
							</button>
							<button
								type="button"
								onClick={skip}
								disabled={!state.allowed || saving}
								className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-gray-300 text-sm font-bold text-gray-800 disabled:opacity-50 hover:border-orange-400"
							>
								<FiSkipForward aria-hidden="true" />
								{t("supply-program:detail.skip")}
							</button>
						</div>
					</>
				) : (
					<p className="text-sm text-gray-700">{t("supply-program:list.noDate")}</p>
				)}
			</section>

			<section className="bg-white rounded-2xl border border-gray-200 p-5">
				<h2 className="text-base font-black text-gray-900 mb-3">
					{t("supply-program:detail.history")}
				</h2>
				{history.length === 0 ? (
					<p className="text-sm text-gray-700">{t("supply-program:detail.emptyHistory")}</p>
				) : (
					<ul className="divide-y divide-gray-100">
						{history.map((occurrence) => (
							<li key={occurrence._id} className="flex justify-between gap-3 py-2 text-sm">
								<span className="text-gray-900">{formatDate(occurrence.date)}</span>
								<span className="font-bold text-gray-700">
									{t(`supply-program:occurrenceStatus.${occurrence.status}`)}
								</span>
							</li>
						))}
					</ul>
				)}
			</section>
		</div>
	);
};

export default ProgramDetail;
