import React from "react";
import { useTranslation } from "react-i18next";
import { FiSun } from "react-icons/fi";
import { toPlainText } from "../../utils/textHelpers";
import { seasonalityBadgeClass } from "../../utils/seasonalityUtils";

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
const monthLabel = (month, language) =>
	new Intl.DateTimeFormat(language === "en" ? "en-GB" : "fr-FR", { month: "short" }).format(
		new Date(2026, month - 1, 1)
	);

export default function SeasonalityInfo({ seasonality }) {
	const { t, i18n } = useTranslation("public");
	if (!seasonality) return null;
	const months = seasonality.availabilityMonths || [];
	const substitutions = seasonality.substitutions || [];
	const isYearRound = seasonality.status === "year_round";

	return (
		<section className="bg-white rounded-2xl border border-emerald-100 p-5 mt-6">
			<div className="flex items-center justify-between gap-3 flex-wrap">
				<h2 className="text-sm font-extrabold text-[#161D14] flex items-center gap-2">
					<FiSun className="h-4 w-4 text-amber-500" />
					{t("seasonality.calendarTitle")}
				</h2>
				<span
					className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-bold ${seasonalityBadgeClass(
						seasonality.status
					)}`}
				>
					{t(`seasonality.status.${seasonality.status}`)}
				</span>
			</div>
			<div className="mt-4 grid grid-cols-6 sm:grid-cols-12 gap-1.5">
				{MONTHS.map((month) => {
					const active = isYearRound || months.includes(month);
					return (
						<div
							key={month}
							className={`rounded-lg py-1.5 text-center text-[11px] font-bold ${
								active
									? "bg-emerald-600 text-white"
									: "bg-gray-100 text-gray-400"
							}`}
						>
							{monthLabel(month, i18n.language)}
						</div>
					);
				})}
			</div>
			{seasonality.proposeSubstitution && substitutions.length > 0 && (
				<div className="mt-4 border-t border-gray-100 pt-3">
					<p className="text-xs font-bold text-amber-700">
						{t("seasonality.substitutionProposal")}
					</p>
					<ul className="mt-2 space-y-1">
						{substitutions.map((sub) => (
							<li
								key={String(sub.product?._id || sub.product)}
								className="flex justify-between text-xs"
							>
								<span className="text-gray-700">{toPlainText(sub.product?.name, "")}</span>
								<span className="font-semibold text-gray-500">
									{sub.priceDifference > 0 ? "+" : ""}
									{sub.priceDifference} FCFA
								</span>
							</li>
						))}
					</ul>
				</div>
			)}
		</section>
	);
}
