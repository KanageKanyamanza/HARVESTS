// Jour 95 — création d'un programme depuis un modèle ou depuis le marché.
import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FiPlus, FiTrash2 } from "react-icons/fi";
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
	inputClass,
	labelClass,
	primaryButtonClass,
	sectionTitleClass,
} from "./ProgramLayout";
import { isPlanRequired, useProgramBase } from "./useProgramBase";

const RHYTHMS = ["daily", "weekly", "biweekly", "monthly"];
const WEEKDAYS = [
	"monday",
	"tuesday",
	"wednesday",
	"thursday",
	"friday",
	"saturday",
	"sunday",
];

// Les quatre modèles du prototype (Jour 109) sont déjà utilisables comme point
// de départ : ils remplissent le rythme et suggèrent des produits du marché.
const TEMPLATES = [
	{ id: "essentiels", rhythm: "weekly", days: ["monday", "thursday"] },
	{ id: "petitDejeuner", rhythm: "daily", days: [] },
	{ id: "barAJus", rhythm: "biweekly", days: ["tuesday"] },
	{ id: "fruitsBureau", rhythm: "weekly", days: ["friday"] },
];


const ProgramCreate = () => {
	const { t } = useTranslation(["supply-program", "common"]);
	const navigate = useNavigate();
	const [searchParams] = useSearchParams();
	const programBase = useProgramBase();
	const { showError, showSuccess } = useNotifications();
	const [products, setProducts] = useState([]);
	const [search, setSearch] = useState("");
	const [form, setForm] = useState({
		name: "",
		rhythm: "weekly",
		deliveryDays: ["monday"],
		monthlyDay: 1,
		start: "05:00",
		end: "08:00",
		street: "",
		city: "",
		region: "",
	});
	const [lines, setLines] = useState([]);
	const [saving, setSaving] = useState(false);
	// "checking" | "ok" | "locked" : un compte gratuit ne voit pas le formulaire.
	const [access, setAccess] = useState("checking");

	useEffect(() => {
		let active = true;
		supplyProgramService
			.list()
			.then(() => active && setAccess("ok"))
			.catch((error) => active && setAccess(isPlanRequired(error) ? "locked" : "ok"));
		return () => {
			active = false;
		};
	}, []);

	useEffect(() => {
		let active = true;
		// Catalogue du marché professionnel : uniquement les produits qu'un
		// programme accepte (unité kg / botte / cagette / pièce, en vente), avec
		// leur minimum de commande.
		supplyProgramService
			.market({ limit: 50 })
			.then((response) => {
				const list = response?.data?.data?.products || [];
				if (active) {
					setProducts(list.filter((product) => product.eligible).map((product) => ({ ...product, _id: product.id })));
				}
			})
			.catch(() => {
				if (active) showError(t("supply-program:create.loadError"));
			});
		return () => {
			active = false;
		};
	}, [showError, t]);

	// Jour 97 — « ajouter au programme » depuis le marché : le produit et la
	// quantité arrivent par l'URL, la ligne est préremplie une seule fois.
	useEffect(() => {
		const productId = searchParams.get("product");
		if (!productId) return undefined;
		let active = true;
		supplyProgramService
			.marketProduct(productId)
			.then((response) => {
				const product = response?.data?.data?.product;
				if (!active || !product) return;
				const requested = Number(searchParams.get("quantity"));
				const minimum = Number(product.minimumOrderQuantity) || 0;
				const quantity = Math.max(
					Number.isFinite(requested) && requested > 0 ? requested : minimum,
					minimum,
					0.1
				);
				setLines((previous) =>
					previous.some((line) => String(line.product) === String(product.id))
						? previous
						: [
								...previous,
								{
									product: product.id,
									label: toPlainText(product.name, ""),
									quantity,
									minimum: Number(product.minimumOrderQuantity) || 0,
									unit: product.unit,
									referencePrice: Number(product.price || 0),
								},
						  ]
				);
			})
			.catch(() => {
				/* Le formulaire reste utilisable sans le produit prérempli. */
			});
		return () => {
			active = false;
		};
	}, [searchParams]);

	const matched = useMemo(() => {
		const term = search.trim().toLowerCase();
		return products
			.filter((product) => {
				if (!term) return true;
				const label = toPlainText(product.name, "").toLowerCase();
				return label.includes(term);
			})
			.filter((product) => !lines.some((line) => line.product === product._id))
			.slice(0, 12);
	}, [products, search, lines]);

	const indicativeTotal = lines.reduce(
		(total, line) => total + Number(line.quantity || 0) * Number(line.referencePrice || 0),
		0
	);
	const nextDate = useMemo(() => {
		const today = new Date();
		for (let offset = 1; offset <= 14; offset += 1) {
			const date = new Date(today.getTime() + offset * 86400000);
			const day = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"][date.getUTCDay()];
			if (form.rhythm === "daily") return date;
			if (form.deliveryDays.includes(day)) return date;
			if (form.rhythm === "monthly" && date.getUTCDate() === Number(form.monthlyDay)) return date;
		}
		return null;
	}, [form.rhythm, form.deliveryDays, form.monthlyDay]);

	const applyTemplate = (template) => {
		setForm((previous) => ({
			...previous,
			name: t(`supply-program:create.templates.${template.id}`),
			rhythm: template.rhythm,
			deliveryDays: template.days,
		}));
	};

	const addLine = (product) => {
		setLines((previous) => [
			...previous,
			{
				product: product._id,
				label: toPlainText(product.name, ""),
				// Le serveur refuse une quantité sous le minimum : on part du minimum.
				quantity: Math.max(Number(product.minimumOrderQuantity) || 0, 1),
				minimum: Number(product.minimumOrderQuantity) || 0,
				unit: product.unit || "kg",
				referencePrice: Number(product.price || 0),
			},
		]);
	};

	const submit = async (event) => {
		event.preventDefault();
		if (lines.length === 0) {
			showError(t("supply-program:create.missingProduct"));
			return;
		}
		const tooLow = lines.find((line) => !(Number(line.quantity) > 0) || Number(line.quantity) < Number(line.minimum || 0));
		if (tooLow) {
			showError(
				t("supply-program:create.belowMinimum", {
					product: tooLow.label,
					quantity: tooLow.minimum || 0.1,
					unit: tooLow.unit,
				})
			);
			return;
		}
		setSaving(true);
		try {
			await supplyProgramService.create({
				name: form.name,
				rhythm: form.rhythm,
				deliveryDays: form.deliveryDays,
				monthlyDay: form.rhythm === "monthly" ? Number(form.monthlyDay) : undefined,
				deliveryWindow: { start: form.start, end: form.end },
				deliveryAddress: {
					street: form.street,
					city: form.city,
					region: form.region,
				},
				lines: lines.map(({ label: _label, minimum: _minimum, ...line }) => line),
			});
			showSuccess(t("supply-program:saved"));
			navigate(programBase);
		} catch (error) {
			if (isPlanRequired(error)) return setAccess("locked");
			showError(error.response?.data?.message || t("supply-program:create.saveError"));
		} finally {
			setSaving(false);
		}
	};

	if (access === "locked") return <ProgramLockedPage />;
	if (access === "checking") {
		return (
			<ProgramPage>
				<ProgramSkeleton />
			</ProgramPage>
		);
	}

	return (
		<ProgramPage>
			<BackLink onClick={() => navigate(programBase)}>
				{t("supply-program:backToPrograms")}
			</BackLink>
			<ProgramHeader
				eyebrow={t("supply-program:eyebrow")}
				title={t("supply-program:create.titleStart")}
				highlight={t("supply-program:create.titleHighlight")}
				subtitle={t("supply-program:create.intro")}
			/>

			<form onSubmit={submit} className="grid gap-6 lg:grid-cols-3 animate-fade-in-up">
				<div className="lg:col-span-2 space-y-6">
					<section className={cardClass}>
						<h2 className={sectionTitleClass}>
							{t("supply-program:create.fromTemplate")}
						</h2>
						<p className="text-xs text-gray-700">{t("supply-program:create.templateHint")}</p>
						<div className="grid gap-2 sm:grid-cols-2">
							{TEMPLATES.map((template) => (
								<button
									key={template.id}
									type="button"
									onClick={() => applyTemplate(template)}
									className="text-left px-4 py-3 rounded-2xl border border-gray-100 bg-gray-50/70 text-sm font-bold text-gray-800 hover:border-orange-300 hover:bg-orange-50 transition-all"
								>
									{t(`supply-program:create.templates.${template.id}`)}
								</button>
							))}
						</div>
					</section>

					<section className={cardClass}>
						<h2 className={sectionTitleClass}>{t("supply-program:create.settings")}</h2>
						<div>
							<label className={labelClass} htmlFor="program-name">
								{t("supply-program:create.name")}
							</label>
							<input
								id="program-name"
								className={inputClass}
								value={form.name}
								placeholder={t("supply-program:create.namePlaceholder")}
								onChange={(event) => setForm({ ...form, name: event.target.value })}
								required
							/>
						</div>
						<div className="grid gap-4 sm:grid-cols-2">
							<div>
								<label className={labelClass} htmlFor="program-rhythm">
									{t("supply-program:create.rhythm")}
								</label>
								<select
									id="program-rhythm"
									className={inputClass}
									value={form.rhythm}
									onChange={(event) => setForm({ ...form, rhythm: event.target.value })}
								>
									{RHYTHMS.map((rhythm) => (
										<option key={rhythm} value={rhythm}>
											{t(`supply-program:rhythm.${rhythm}`)}
										</option>
									))}
								</select>
							</div>
							{form.rhythm === "monthly" && (
								<div>
									<label className={labelClass} htmlFor="program-monthly-day">
										{t("supply-program:create.monthlyDay")}
									</label>
									<input
										id="program-monthly-day"
										type="number"
										min="1"
										max="28"
										className={inputClass}
										value={form.monthlyDay}
										onChange={(event) =>
											setForm({ ...form, monthlyDay: Number(event.target.value) })
										}
									/>
								</div>
							)}
						</div>
						{(form.rhythm === "weekly" || form.rhythm === "biweekly") && (
							<fieldset>
								<legend className={labelClass}>{t("supply-program:create.deliveryDays")}</legend>
								<div className="flex flex-wrap gap-2">
									{WEEKDAYS.map((day) => {
										const checked = form.deliveryDays.includes(day);
										return (
											<label
												key={day}
												className={`px-3 py-1.5 rounded-full border text-xs font-bold cursor-pointer ${
													checked
														? "bg-orange-500 text-white border-orange-500"
														: "bg-white text-gray-700 border-gray-300"
												}`}
											>
												<input
													type="checkbox"
													className="sr-only"
													checked={checked}
													onChange={() =>
														setForm({
															...form,
															deliveryDays: checked
																? form.deliveryDays.filter((item) => item !== day)
																: [...form.deliveryDays, day],
														})
													}
												/>
												{t(`supply-program:days.${day}`)}
											</label>
										);
									})}
								</div>
							</fieldset>
						)}
						<div className="grid grid-cols-2 gap-4">
							<div>
								<label className={labelClass} htmlFor="program-start">
									{t("supply-program:create.start")}
								</label>
								<input
									id="program-start"
									type="time"
									className={inputClass}
									value={form.start}
									onChange={(event) => setForm({ ...form, start: event.target.value })}
									required
								/>
							</div>
							<div>
								<label className={labelClass} htmlFor="program-end">
									{t("supply-program:create.end")}
								</label>
								<input
									id="program-end"
									type="time"
									className={inputClass}
									value={form.end}
									onChange={(event) => setForm({ ...form, end: event.target.value })}
									required
								/>
							</div>
						</div>
						<div className="grid gap-4 sm:grid-cols-3">
							{["street", "city", "region"].map((field) => (
								<div key={field}>
									<label className={labelClass} htmlFor={`program-${field}`}>
										{t(`supply-program:create.${field}`)}
									</label>
									<input
										id={`program-${field}`}
										className={inputClass}
										value={form[field]}
										onChange={(event) => setForm({ ...form, [field]: event.target.value })}
										required
									/>
								</div>
							))}
						</div>
					</section>

					<section className={cardClass}>
						<h2 className={sectionTitleClass}>
							{t("supply-program:create.fromMarket")}
						</h2>
						<p className="text-xs text-gray-700">{t("supply-program:create.marketHint")}</p>
						<input
							className={inputClass}
							value={search}
							placeholder={t("supply-program:create.search")}
							onChange={(event) => setSearch(event.target.value)}
						/>
						<div className="space-y-2 max-h-64 overflow-y-auto">
							{matched.length === 0 && (
								<p className="text-sm text-gray-700">{t("supply-program:create.noMatch")}</p>
							)}
							{matched.map((product) => (
								<div
									key={product._id}
									className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-gray-50/70 border border-gray-100"
								>
									<div className="min-w-0">
										<p className="text-sm font-bold text-gray-900 truncate">
											{toPlainText(product.name, "")}
										</p>
										<p className="text-xs text-gray-700">
											{formatPriceForLanguage(
												Number(product.price || 0),
												"FCFA",
												getCurrentLanguage()
											)}
										</p>
									</div>
									<button
										type="button"
										onClick={() => addLine(product)}
										className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-orange-50 text-[10px] font-black uppercase tracking-wider text-orange-700 hover:bg-orange-100 transition-colors"
									>
										<FiPlus aria-hidden="true" />
										{t("supply-program:create.add")}
									</button>
								</div>
							))}
						</div>
						<div className="space-y-2">
							<h3 className="text-[10px] font-black text-gray-600 uppercase tracking-widest">
								{t("supply-program:create.products")}
							</h3>
							{lines.length === 0 && (
								<p className="text-sm text-gray-700">{t("supply-program:create.noProduct")}</p>
							)}
							{lines.map((line) => (
								<div key={line.product} className="flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-orange-50/50 border border-orange-100/70">
									<span className="flex-1 text-sm text-gray-900 truncate">{line.label}</span>
									<input
										type="number"
										min={line.minimum || 0.1}
										step="0.1"
										className="w-20 px-3 py-1.5 bg-white border border-gray-200 rounded-xl text-sm font-bold text-right focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500"
										aria-label={t("supply-program:create.quantity")}
										value={line.quantity}
										onChange={(event) =>
											setLines((previous) =>
												previous.map((item) =>
													item.product === line.product
														? { ...item, quantity: Number(event.target.value) }
														: item
												)
											)
										}
									/>
									<span className="text-xs text-gray-700">
										{line.unit}
										{line.minimum > 0 && (
											<span className="block text-[10px] text-gray-500">
												{t("supply-program:create.minimumShort", { quantity: line.minimum, unit: line.unit })}
											</span>
										)}
									</span>
									<button
										type="button"
										onClick={() =>
											setLines((previous) =>
												previous.filter((item) => item.product !== line.product)
											)
										}
										className="text-gray-600 hover:text-red-600"
										aria-label={t("supply-program:create.remove")}
									>
										<FiTrash2 aria-hidden="true" />
									</button>
								</div>
							))}
						</div>
					</section>
				</div>

				<aside className={`${cardClass} h-fit lg:sticky lg:top-24`}>
					<h2 className={sectionTitleClass}>
						{t("supply-program:create.summary")}
					</h2>
					<dl className="mt-4 space-y-3">
						<div>
							<dt className="text-[10px] font-black text-gray-600 uppercase tracking-widest">
								{t("supply-program:create.perDelivery")}
							</dt>
							<dd className="text-2xl font-[1000] text-gray-900 tracking-tight mt-1">
								{formatPriceForLanguage(indicativeTotal, "FCFA", getCurrentLanguage())}
							</dd>
						</div>
						<div>
							<dt className="text-[10px] font-black text-gray-600 uppercase tracking-widest">
								{t("supply-program:create.nextDate")}
							</dt>
							<dd className="text-sm font-bold text-gray-900 mt-1">
								{nextDate
									? nextDate.toLocaleDateString(
											getCurrentLanguage() === "en" ? "en-GB" : "fr-FR",
											{ day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }
									  )
									: "—"}
							</dd>
						</div>
					</dl>
					<p className="text-[11px] text-gray-600 mt-4">
						{t("supply-program:create.productsHint")}
					</p>
					<button
						type="submit"
						disabled={saving}
						className={`${primaryButtonClass} w-full mt-5`}
					>
						{t("supply-program:create.submit")}
					</button>
				</aside>
			</form>
		</ProgramPage>
	);
};

export default ProgramCreate;
