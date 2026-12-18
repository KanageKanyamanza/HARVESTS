// Mise en page commune des écrans « Mes programmes », alignée sur les autres
// pages restaurateur (DishesManagement, AddDish, DishDetail) : fond à halos,
// sur-titre orange, titre en dégradé, cartes translucides.
import React from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FiArrowLeft, FiLock, FiPackage } from "react-icons/fi";
import CloudinaryImage from "../../../components/common/CloudinaryImage";

export const inputClass =
	"w-full px-4 py-2.5 bg-gray-50/70 border border-gray-200 rounded-xl text-sm font-medium text-gray-900 focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 transition-all";
export const labelClass = "block text-xs font-semibold text-gray-500 mb-2";
export const cardClass =
	"bg-white/70 backdrop-blur-xl rounded-[1.5rem] border border-white/60 shadow-sm p-5 md:p-6 space-y-5";
export const sectionTitleClass = "text-base font-[900] text-gray-900 tracking-tight";
export const primaryButtonClass =
	"inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl text-xs font-black uppercase tracking-widest text-white bg-gray-900 hover:bg-orange-600 transition-all shadow-sm disabled:opacity-50 disabled:hover:bg-gray-900";
export const secondaryButtonClass =
	"inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl text-xs font-black uppercase tracking-widest text-gray-700 bg-white border border-gray-200 hover:border-orange-400 hover:text-orange-600 transition-all shadow-sm disabled:opacity-50";

export function ProgramPage({ children }) {
	return (
		// `.dashboard-page` impose overflow-hidden, qui désactive `position: sticky`
		// (récapitulatifs latéraux). `clip` coupe le débordement horizontal sans
		// créer de conteneur de défilement ; les halos ont leur propre rognage.
		<div className="dashboard-page bg-harvests-light/20" style={{ overflow: "visible", overflowX: "clip" }}>
			<div className="absolute top-0 left-0 w-full h-full pointer-events-none overflow-hidden">
				<div className="absolute top-[-10%] right-[-10%] w-[50%] h-[50%] bg-orange-100/30 rounded-full blur-[120px]"></div>
				<div className="absolute bottom-[-10%] left-[20%] w-[40%] h-[40%] bg-amber-50/30 rounded-full blur-[120px]"></div>
			</div>
			<div className="dashboard-container space-y-8">{children}</div>
		</div>
	);
}

export function ProgramHeader({ eyebrow, title, highlight, subtitle, actions }) {
	return (
		<div className="flex flex-col md:flex-row md:items-end justify-between gap-6 animate-fade-in-down">
			<div className="min-w-0">
				<div className="flex items-center gap-2 text-orange-600 font-black text-[9px] uppercase tracking-widest mb-2">
					<div className="w-5 h-[2px] bg-orange-600"></div>
					<span>{eyebrow}</span>
				</div>
				<h1 className="text-3xl font-[1000] text-gray-900 tracking-tighter leading-none mb-2">
					{title}
					{highlight && (
						<>
							{" "}
							<span className="text-transparent bg-clip-text bg-gradient-to-r from-orange-600 to-amber-500">
								{highlight}
							</span>
						</>
					)}
				</h1>
				{subtitle && <p className="text-xs text-gray-500 font-medium max-w-xl">{subtitle}</p>}
			</div>
			{actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
		</div>
	);
}

export function BackLink({ onClick, children }) {
	return (
		<button
			type="button"
			onClick={onClick}
			className="group inline-flex items-center text-[10px] font-black uppercase tracking-widest text-gray-600 hover:text-orange-600 transition-colors"
		>
			<FiArrowLeft className="h-4 w-4 mr-2 group-hover:-translate-x-1 transition-transform" aria-hidden="true" />
			{children}
		</button>
	);
}

/** Squelette de chargement aux couleurs des autres pages. */
export function ProgramSkeleton() {
	return (
		<div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3 animate-pulse" aria-busy="true">
			{[0, 1, 2].map((key) => (
				<div key={key} className="h-44 rounded-[1.5rem] bg-white/60 border border-white/60" />
			))}
		</div>
	);
}

export function ProgramLocked() {
	const { t } = useTranslation("supply-program");
	const navigate = useNavigate();
	return (
		<div className="bg-white/70 backdrop-blur-xl border border-orange-100 rounded-3xl p-12 text-center animate-fade-in-up">
			<div className="w-20 h-20 bg-orange-50 rounded-full flex items-center justify-center mx-auto mb-4">
				<FiLock className="h-9 w-9 text-orange-500" aria-hidden="true" />
			</div>
			<h3 className="text-lg font-black text-gray-900 mb-2">{t("locked.title")}</h3>
			<p className="text-gray-500 text-sm max-w-md mx-auto mb-6">{t("locked.text")}</p>
			<button type="button" onClick={() => navigate("/pricing")} className={primaryButtonClass}>
				{t("locked.cta")}
			</button>
		</div>
	);
}

export function ProgramLockedPage() {
	const { t } = useTranslation("supply-program");
	return (
		<ProgramPage>
			<ProgramHeader
				eyebrow={t("eyebrow")}
				title={t("titleStart")}
				highlight={t("titleHighlight")}
				subtitle={t("subtitle")}
			/>
			<ProgramLocked />
		</ProgramPage>
	);
}

export function BasketPhoto({ src, alt, className = "", imgClassName = "", iconClassName = "h-10 w-10" }) {
	return (
		<div className={`relative overflow-hidden bg-gradient-to-br from-orange-50 via-amber-50 to-orange-100 ${className}`}>
			{src ? (
				<CloudinaryImage src={src} alt={alt} className={`w-full h-full object-cover ${imgClassName}`} />
			) : (
				<div className="w-full h-full flex items-center justify-center">
					<FiPackage className={`${iconClassName} text-orange-200`} aria-hidden="true" />
				</div>
			)}
		</div>
	);
}

export function SellerLine({ name, className = "" }) {
	const initial = (name || "?").trim().charAt(0).toUpperCase() || "?";
	return (
		<div className={`flex items-center gap-2 min-w-0 ${className}`}>
			<span className="w-6 h-6 rounded-full bg-orange-100 text-orange-700 flex items-center justify-center text-[10px] font-black shrink-0" aria-hidden="true">
				{initial}
			</span>
			<span className="text-xs font-semibold text-gray-600 truncate">{name}</span>
		</div>
	);
}
