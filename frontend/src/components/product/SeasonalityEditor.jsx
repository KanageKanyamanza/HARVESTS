import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FiPlus, FiTrash2, FiSave } from "react-icons/fi";
import { productService } from "../../services";
import { toPlainText } from "../../utils/textHelpers";

const STATUSES = ["peak", "year_round", "end_of_season", "out_of_season"];
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

const monthLabel = (month, language) =>
	new Intl.DateTimeFormat(language === "en" ? "en-GB" : "fr-FR", { month: "short" }).format(
		new Date(2026, month - 1, 1)
	);

export default function SeasonalityEditor({ productId, mode = "producer" }) {
	const { t, i18n } = useTranslation("public");
	const [status, setStatus] = useState("out_of_season");
	const [months, setMonths] = useState([]);
	const [substitutions, setSubstitutions] = useState([]);
	const [options, setOptions] = useState([]);
	const [loading, setLoading] = useState(true);
	const [loaded, setLoaded] = useState(false);
	const [saving, setSaving] = useState(false);
	const [feedback, setFeedback] = useState(null);

	useEffect(() => {
		let active = true;
		const load = async () => {
			// La liste des substituts possibles est secondaire : son échec ne doit
			// pas empêcher l'édition. La saisonnalité existante, elle, doit être
			// chargée, sinon « Enregistrer » écraserait les vraies valeurs.
			productService
				.getProducts({ limit: 50 })
				.then((productsRes) => {
					if (!active) return;
					const list = productsRes?.data?.data?.products || [];
					setOptions(list.filter((p) => String(p._id) !== String(productId)));
				})
				.catch(() => {});
			try {
				const seasonRes = await (mode === "admin"
					? productService.getProductSeasonality(productId)
					: productService.getMyProductSeasonality(productId));
				if (!active) return;
				const seasonality = seasonRes?.data?.data?.seasonality;
				if (seasonality) {
					setStatus(seasonality.status || "out_of_season");
					setMonths(seasonality.availabilityMonths || []);
					setSubstitutions(
						(seasonality.substitutions || [])
							.filter((s) => s.product && (s.product._id || s.product))
							.map((s) => ({
								product: String(s.product._id || s.product),
								label: toPlainText(s.product.name, ""),
								priceDifference: s.priceDifference || 0,
							}))
					);
				}
				setLoaded(true);
			} catch {
				if (active) setFeedback({ type: "error", key: "seasonality.loadError" });
			} finally {
				if (active) setLoading(false);
			}
		};
		load();
		return () => {
			active = false;
		};
	}, [productId, mode]);

	const toggleMonth = (month) =>
		setMonths((prev) =>
			prev.includes(month) ? prev.filter((m) => m !== month) : [...prev, month].sort((a, b) => a - b)
		);

	const save = async () => {
		if (!loaded) return;
		setSaving(true);
		setFeedback(null);
		try {
			const payload = {
				status,
				availabilityMonths: months,
				substitutions: substitutions
					.filter((s) => s.product)
					.map((s) => ({ product: s.product, priceDifference: Number(s.priceDifference) || 0 })),
			};
			if (mode === "admin") {
				await productService.updateProductSeasonality(productId, payload);
			} else {
				await productService.updateMyProductSeasonality(productId, payload);
			}
			setFeedback({ type: "success", key: "seasonality.saved" });
		} catch {
			setFeedback({ type: "error", key: "seasonality.saveError" });
		} finally {
			setSaving(false);
		}
	};

	if (loading) return <div className="text-sm text-gray-500">{t("seasonality.loading")}</div>;

	return (
		<div className="bg-white border border-emerald-100 rounded-2xl p-5 space-y-4">
			<div>
				<h3 className="font-bold text-[#161D14]">{t("seasonality.title")}</h3>
				<p className="text-xs text-gray-500 mt-1">{t("seasonality.help")}</p>
			</div>
			<label className="block text-sm font-semibold text-[#161D14]">
				{t("seasonality.statusLabel")}
				<select
					value={status}
					onChange={(e) => setStatus(e.target.value)}
					className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2 text-sm"
				>
					{STATUSES.map((value) => (
						<option key={value} value={value}>
							{t(`seasonality.status.${value}`)}
						</option>
					))}
				</select>
			</label>
			<div>
				<p className="text-sm font-semibold text-[#161D14] mb-2">{t("seasonality.monthsLabel")}</p>
				<div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
					{MONTHS.map((month) => (
						<button
							key={month}
							type="button"
							onClick={() => toggleMonth(month)}
							className={`rounded-lg px-2 py-1.5 text-xs font-bold border ${
								months.includes(month)
									? "bg-[#1A5514] text-white border-[#1A5514]"
									: "bg-gray-50 text-gray-600 border-gray-200"
							}`}
						>
							{monthLabel(month, i18n.language)}
						</button>
					))}
				</div>
			</div>
			<div className="space-y-2">
				<div className="flex items-center justify-between">
					<p className="text-sm font-semibold text-[#161D14]">{t("seasonality.substitutionsLabel")}</p>
					<button
						type="button"
						onClick={() => setSubstitutions((prev) => [...prev, { product: "", priceDifference: 0 }])}
						className="inline-flex items-center gap-1 text-xs font-bold text-[#1A5514]"
					>
						<FiPlus className="h-3 w-3" />
						{t("seasonality.addSubstitution")}
					</button>
				</div>
				{substitutions.length === 0 && (
					<p className="text-xs text-gray-500">{t("seasonality.substitutionsHelp")}</p>
				)}
				{substitutions.map((line, index) => (
					<div key={index} className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-end">
						<label className="flex-1 text-xs font-semibold text-gray-600">
							{t("seasonality.productLabel")}
							<select
								value={line.product}
								onChange={(e) =>
									setSubstitutions((prev) =>
										prev.map((item, i) =>
											i === index ? { ...item, product: e.target.value } : item
										)
									)
								}
								className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2 text-sm"
							>
								<option value="">{t("seasonality.chooseProduct")}</option>
								{options.map((option) => (
									<option key={option._id} value={option._id}>
										{toPlainText(option.name, "")}
									</option>
								))}
							</select>
						</label>
						<label className="w-full sm:w-36 text-xs font-semibold text-gray-600">
							{t("seasonality.priceDifference")}
							<input
								type="number"
								value={line.priceDifference}
								onChange={(e) =>
									setSubstitutions((prev) =>
										prev.map((item, i) =>
											i === index ? { ...item, priceDifference: e.target.value } : item
										)
									)
								}
								className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2 text-sm"
							/>
						</label>
						<button
							type="button"
							onClick={() => setSubstitutions((prev) => prev.filter((_, i) => i !== index))}
							className="p-2 text-red-500 hover:bg-red-50 rounded-lg"
							aria-label={t("seasonality.remove")}
						>
							<FiTrash2 className="h-4 w-4" />
						</button>
					</div>
				))}
			</div>
			{feedback && (
				<p
					className={`text-xs font-semibold ${
						feedback.type === "success" ? "text-emerald-700" : "text-red-600"
					}`}
				>
					{t(feedback.key)}
				</p>
			)}
			<button
				type="button"
				onClick={save}
				disabled={saving || !loaded}
				className="inline-flex items-center gap-2 rounded-full bg-[#1A5514] px-5 py-2 text-xs font-bold text-white hover:bg-[#31BC2E] disabled:opacity-60"
			>
				<FiSave className="h-4 w-4" />
				{saving ? t("seasonality.saving") : t("seasonality.save")}
			</button>
		</div>
	);
}
