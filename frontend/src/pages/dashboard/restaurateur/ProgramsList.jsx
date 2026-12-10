// Jour 95 — liste des programmes d'approvisionnement du restaurateur.
import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FiCalendar, FiPlus, FiShoppingBag } from "react-icons/fi";
import { useNotifications } from "../../../hooks/useNotifications";
import { supplyProgramService } from "../../../services";
import { formatPriceForLanguage } from "../../../utils/priceFormat";
import { getCurrentLanguage } from "../../../utils/i18n";

const ProgramsList = () => {
	const { t } = useTranslation(["supply-program", "common"]);
	const navigate = useNavigate();
	const { showError } = useNotifications();
	const [programs, setPrograms] = useState([]);
	const [loading, setLoading] = useState(true);

	useEffect(() => {
		let active = true;
		supplyProgramService
			.list()
			.then((response) => {
				if (active) setPrograms(response?.data?.data?.programs || []);
			})
			.catch(() => {
				if (active) showError(t("supply-program:error"));
			})
			.finally(() => {
				if (active) setLoading(false);
			});
		return () => {
			active = false;
		};
	}, [showError, t]);

	if (loading) {
		return (
			<div className="dashboard-page p-6">
				<p className="text-sm text-gray-700">{t("supply-program:loading")}</p>
			</div>
		);
	}

	return (
		<div className="dashboard-page p-4 md:p-8 space-y-6">
			<header className="flex flex-wrap items-start justify-between gap-4">
				<div>
					<h1 className="text-2xl font-black text-gray-900 tracking-tight">
						{t("supply-program:title")}
					</h1>
					<p className="text-sm text-gray-700 mt-1">
						{t("supply-program:subtitle")}
					</p>
				</div>
				<button
					type="button"
					onClick={() => navigate("/restaurateur/programmes/nouveau")}
					className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-orange-500 text-white text-sm font-bold hover:bg-orange-600"
				>
					<FiPlus aria-hidden="true" />
					{t("supply-program:newProgram")}
				</button>
			</header>

			{programs.length === 0 ? (
				<div className="bg-white rounded-2xl border border-gray-200 p-10 text-center">
					<FiShoppingBag className="mx-auto text-3xl text-gray-500" aria-hidden="true" />
					<p className="text-sm font-semibold text-gray-800 mt-3">
						{t("supply-program:list.empty")}
					</p>
				</div>
			) : (
				<div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
					{programs.map((program) => (
						<button
							key={program.id}
							type="button"
							onClick={() => navigate(`/restaurateur/programmes/${program.id}`)}
							className="text-left bg-white rounded-2xl border border-gray-200 p-5 hover:border-orange-300 hover:shadow-md transition"
						>
							<div className="flex items-start justify-between gap-3">
								<h2 className="text-base font-black text-gray-900">{program.name}</h2>
								<span className="text-[11px] font-bold px-2 py-1 rounded-full bg-gray-100 text-gray-700">
									{t(`supply-program:status.${program.status}`)}
								</span>
							</div>
							<p className="text-xs text-gray-700 mt-1">
								{t(`supply-program:rhythm.${program.rhythm}`)} · {program.lineCount}{" "}
								{t("supply-program:list.products")}
							</p>
							<div className="mt-4 grid grid-cols-2 gap-3">
								<div>
									<p className="text-[11px] uppercase tracking-wide text-gray-600">
										{t("supply-program:list.perDelivery")}
									</p>
									<p className="text-sm font-bold text-gray-900">
										{formatPriceForLanguage(
											program.indicativeTotal,
											"FCFA",
											getCurrentLanguage()
										)}
									</p>
								</div>
								<div>
									<p className="text-[11px] uppercase tracking-wide text-gray-600">
										{t("supply-program:list.nextDate")}
									</p>
									<p className="text-sm font-bold text-gray-900 flex items-center gap-1">
										<FiCalendar aria-hidden="true" />
										{program.nextDate
											? new Date(program.nextDate).toLocaleDateString(
													getCurrentLanguage() === "en" ? "en-GB" : "fr-FR",
													{ day: "numeric", month: "short", timeZone: "UTC" }
											  )
											: t("supply-program:list.noDate")}
									</p>
								</div>
							</div>
							<span className="text-xs font-bold text-orange-600 mt-4 inline-block">
								{t("supply-program:list.open")} →
							</span>
						</button>
					))}
				</div>
			)}
		</div>
	);
};

export default ProgramsList;
