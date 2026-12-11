// Jour 95 — liste des programmes d'approvisionnement du restaurateur.
import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FiArrowRight, FiCalendar, FiLock, FiPlus, FiShoppingBag } from "react-icons/fi";
import { useNotifications } from "../../../hooks/useNotifications";
import { supplyProgramService } from "../../../services";
import { formatPriceForLanguage } from "../../../utils/priceFormat";
import { getCurrentLanguage } from "../../../utils/i18n";
import {
	ProgramHeader,
	ProgramPage,
	ProgramSkeleton,
	primaryButtonClass,
} from "./ProgramLayout";
import { useProgramBase } from "./useProgramBase";

const STATUS_BADGE = {
	active: "bg-emerald-50 text-emerald-700 border-emerald-100",
	paused: "bg-amber-50 text-amber-700 border-amber-100",
	cancelled: "bg-gray-100 text-gray-600 border-gray-200",
};

const ProgramsList = () => {
	const { t } = useTranslation(["supply-program", "common"]);
	const navigate = useNavigate();
	const programBase = useProgramBase();
	const { showError } = useNotifications();
	const [programs, setPrograms] = useState([]);
	const [loading, setLoading] = useState(true);
	// 403 : offre gratuite, les programmes demandent un forfait payant.
	const [locked, setLocked] = useState(false);

	useEffect(() => {
		let active = true;
		supplyProgramService
			.list()
			.then((response) => {
				if (active) setPrograms(response?.data?.data?.programs || []);
			})
			.catch((error) => {
				if (!active) return;
				if (error?.response?.status === 403) setLocked(true);
				else showError(t("supply-program:error"));
			})
			.finally(() => {
				if (active) setLoading(false);
			});
		return () => {
			active = false;
		};
	}, [showError, t]);

	const language = getCurrentLanguage();

	return (
		<ProgramPage>
			<ProgramHeader
				eyebrow={t("supply-program:eyebrow")}
				title={t("supply-program:titleStart")}
				highlight={t("supply-program:titleHighlight")}
				subtitle={t("supply-program:subtitle")}
				actions={
					!locked && <button
						type="button"
						onClick={() => navigate(`${programBase}/nouveau`)}
						className={`${primaryButtonClass} hover:-translate-y-1`}
					>
						<FiPlus className="w-4 h-4" aria-hidden="true" />
						{t("supply-program:newProgram")}
					</button>
				}
			/>

			{loading ? (
				<ProgramSkeleton />
			) : locked ? (
				<div className="bg-white/70 backdrop-blur-xl border border-orange-100 rounded-3xl p-12 text-center animate-fade-in-up">
					<div className="w-20 h-20 bg-orange-50 rounded-full flex items-center justify-center mx-auto mb-4">
						<FiLock className="h-9 w-9 text-orange-500" aria-hidden="true" />
					</div>
					<h3 className="text-lg font-black text-gray-900 mb-2">{t("supply-program:locked.title")}</h3>
					<p className="text-gray-500 text-sm max-w-md mx-auto mb-6">{t("supply-program:locked.text")}</p>
					<button type="button" onClick={() => navigate("/pricing")} className={primaryButtonClass}>
						{t("supply-program:locked.cta")}
					</button>
				</div>
			) : programs.length === 0 ? (
				<div className="bg-white/50 backdrop-blur-sm border-2 border-dashed border-gray-200 rounded-3xl p-12 text-center animate-fade-in-up">
					<div className="w-20 h-20 bg-gray-50 rounded-full flex items-center justify-center mx-auto mb-4">
						<FiShoppingBag className="h-10 w-10 text-gray-300" aria-hidden="true" />
					</div>
					<h3 className="text-lg font-black text-gray-900 mb-2">{t("supply-program:list.empty")}</h3>
					<p className="text-gray-500 text-sm max-w-md mx-auto mb-6">{t("supply-program:subtitle")}</p>
					<button
						type="button"
						onClick={() => navigate(`${programBase}/nouveau`)}
						className="inline-flex items-center px-5 py-2.5 bg-orange-50 text-orange-700 font-bold rounded-xl text-xs uppercase tracking-wider hover:bg-orange-100 transition-colors"
					>
						{t("supply-program:newProgram")}
					</button>
				</div>
			) : (
				<div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3 animate-fade-in-up delay-100">
					{programs.map((program) => (
						<button
							key={program.id}
							type="button"
							onClick={() => navigate(`${programBase}/${program.id}`)}
							className="group text-left bg-white/70 backdrop-blur-xl rounded-[1.5rem] border border-white/60 shadow-sm p-6 hover:shadow-xl hover:shadow-orange-100/50 hover:-translate-y-1 transition-all duration-300"
						>
							<div className="flex items-start justify-between gap-3">
								<h2 className="text-lg font-[900] text-gray-900 tracking-tight leading-tight">
									{program.name}
								</h2>
								<span
									className={`shrink-0 text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full border ${
										STATUS_BADGE[program.status] || STATUS_BADGE.cancelled
									}`}
								>
									{t(`supply-program:status.${program.status}`)}
								</span>
							</div>
							<p className="text-xs text-gray-500 font-medium mt-1">
								{t(`supply-program:rhythm.${program.rhythm}`)} · {program.lineCount}{" "}
								{t("supply-program:list.products")}
							</p>
							<div className="mt-5 grid grid-cols-2 gap-3">
								<div className="rounded-2xl bg-orange-50/60 border border-orange-100/60 p-3">
									<p className="text-[10px] font-black uppercase tracking-widest text-gray-600">
										{t("supply-program:list.perDelivery")}
									</p>
									<p className="text-base font-[900] text-gray-900 mt-1">
										{formatPriceForLanguage(program.indicativeTotal, "FCFA", language)}
									</p>
								</div>
								<div className="rounded-2xl bg-gray-50/80 border border-gray-100 p-3">
									<p className="text-[10px] font-black uppercase tracking-widest text-gray-600">
										{t("supply-program:list.nextDate")}
									</p>
									<p className="text-base font-[900] text-gray-900 mt-1 flex items-center gap-1.5">
										<FiCalendar className="h-4 w-4 text-orange-500" aria-hidden="true" />
										{program.nextDate
											? new Date(program.nextDate).toLocaleDateString(
													language === "en" ? "en-GB" : "fr-FR",
													{ day: "numeric", month: "short", timeZone: "UTC" }
											  )
											: t("supply-program:list.noDate")}
									</p>
								</div>
							</div>
							<span className="mt-5 inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-orange-600">
								{t("supply-program:list.open")}
								<FiArrowRight className="h-3.5 w-3.5 group-hover:translate-x-1 transition-transform" aria-hidden="true" />
							</span>
						</button>
					))}
				</div>
			)}
		</ProgramPage>
	);
};

export default ProgramsList;
