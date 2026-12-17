// Jour 100 — abonnement à un panier publié : le client garde le rythme, le
// créneau, l'adresse et le nombre de paniers par livraison, mais pas le contenu.
import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FiCalendar, FiPackage } from "react-icons/fi";
import { useNotifications } from "../../../hooks/useNotifications";
import { basketService } from "../../../services/basketService";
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

const WEEKDAYS = [
	"monday",
	"tuesday",
	"wednesday",
	"thursday",
	"friday",
	"saturday",
	"sunday",
];

const BasketSubscribe = () => {
	const { basketId } = useParams();
	const { t } = useTranslation(["basket", "supply-program", "common"]);
	const navigate = useNavigate();
	const programBase = useProgramBase();
	const { showError, showSuccess } = useNotifications();
	const [basket, setBasket] = useState(null);
	const [form, setForm] = useState({
		basketQuantity: 1,
		rhythm: "weekly",
		deliveryDays: ["monday"],
		monthlyDay: 1,
		start: "05:00",
		end: "08:00",
		street: "",
		city: "",
		region: "",
	});
	const [saving, setSaving] = useState(false);
	const [loading, setLoading] = useState(true);
	const [locked, setLocked] = useState(false);

	useEffect(() => {
		let active = true;
		Promise.all([
			basketService.catalog.get(basketId),
			supplyProgramService.list(),
		])
			.then(([basketResponse]) => {
				if (!active) return;
				const data = basketResponse?.data?.data?.basket;
				if (!data) {
					showError(t("basket:subscribe.loadError"));
					navigate(`${programBase}/nouveau`);
					return;
				}
				setBasket(data);
				setForm((previous) => ({
					...previous,
					rhythm: (data.rhythms || []).includes("weekly")
						? "weekly"
						: data.rhythms?.[0] || "weekly",
				}));
			})
			.catch((error) => {
				if (!active) return;
				if (isPlanRequired(error)) setLocked(true);
				else showError(t("basket:subscribe.loadError"));
			})
			.finally(() => {
				if (active) setLoading(false);
			});
		return () => {
			active = false;
		};
	}, [basketId, navigate, programBase, showError, t]);

	const price = Number(basket?.price || 0) * Number(form.basketQuantity || 1);
	const nextDate = useMemo(() => {
		const today = new Date();
		for (let offset = 1; offset <= 60; offset += 1) {
			const date = new Date(today.getTime() + offset * 86400000);
			const day = [
				"sunday",
				"monday",
				"tuesday",
				"wednesday",
				"thursday",
				"friday",
				"saturday",
			][date.getUTCDay()];
			if (form.rhythm === "daily") return date;
			// Le rythme mensuel est testé avant les jours de semaine : sinon un
			// lundi restant coché afficherait la mauvaise prochaine date.
			if (form.rhythm === "monthly" && date.getUTCDate() === Number(form.monthlyDay)) {
				return date;
			}
			if (form.deliveryDays.includes(day)) return date;
		}
		return null;
	}, [form.rhythm, form.deliveryDays, form.monthlyDay]);

	const submit = async (event) => {
		event.preventDefault();
		setSaving(true);
		try {
			await supplyProgramService.create({
				basket: basket._id,
				basketQuantity: Number(form.basketQuantity),
				rhythm: form.rhythm,
				deliveryDays: form.deliveryDays,
				monthlyDay: form.rhythm === "monthly" ? Number(form.monthlyDay) : undefined,
				deliveryWindow: { start: form.start, end: form.end },
				deliveryAddress: {
					street: form.street,
					city: form.city,
					region: form.region,
				},
			});
			showSuccess(t("basket:subscribe.saved"));
			navigate(programBase);
		} catch (error) {
			if (isPlanRequired(error)) return setLocked(true);
			showError(
				error.response?.data?.message || t("basket:subscribe.saveError")
			);
		} finally {
			setSaving(false);
		}
	};

	if (locked) return <ProgramLockedPage />;
	if (loading) {
		return (
			<ProgramPage>
				<ProgramSkeleton />
			</ProgramPage>
		);
	}

	const language = getCurrentLanguage();

	return (
		<ProgramPage>
			<BackLink onClick={() => navigate(`${programBase}/nouveau`)}>
				{t("basket:catalog.backToCatalog")}
			</BackLink>
			<ProgramHeader
				eyebrow={t("basket:subscribe.eyebrow")}
				title={t("basket:subscribe.titleStart")}
				highlight={t("basket:subscribe.titleHighlight")}
				subtitle={t("basket:subscribe.subtitle")}
			/>

			<form onSubmit={submit} className="grid gap-6 lg:grid-cols-3 animate-fade-in-up">
				<div className="lg:col-span-2 space-y-6">
					<section className={cardClass}>
						<h2 className={sectionTitleClass}>{t("basket:subscribe.basket")}</h2>
						<div className="flex items-start gap-4 rounded-2xl bg-orange-50/60 border border-orange-100/60 p-4">
							<FiPackage className="h-6 w-6 text-orange-500 shrink-0" aria-hidden="true" />
							<div>
								<p className="text-base font-[900] text-gray-900">
									{toPlainText(basket?.name, "")}
								</p>
								<p className="text-xs text-gray-700 mt-1">
									{(basket?.lines || []).length} {t("basket:catalog.products")}
									{basket?.totalWeight != null &&
										` · ${t("basket:catalog.weightValue", {
											value: basket.totalWeight,
										})}`}
								</p>
							</div>
						</div>
						<div>
							<label className={labelClass} htmlFor="basket-quantity">
								{t("basket:subscribe.quantity")}
							</label>
							<input
								id="basket-quantity"
								type="number"
								min="1"
								max="20"
								className={inputClass}
								value={form.basketQuantity}
								onChange={(event) =>
									setForm({ ...form, basketQuantity: Number(event.target.value) })
								}
								required
							/>
						</div>
					</section>

					<section className={cardClass}>
						<h2 className={sectionTitleClass}>{t("supply-program:create.settings")}</h2>
						<div className="grid gap-4 sm:grid-cols-2">
							<div>
								<label className={labelClass} htmlFor="subscribe-rhythm">
									{t("supply-program:create.rhythm")}
								</label>
								<select
									id="subscribe-rhythm"
									className={inputClass}
									value={form.rhythm}
									onChange={(event) => setForm({ ...form, rhythm: event.target.value })}
								>
									{(basket?.rhythms || ["weekly"]).map((rhythm) => (
										<option key={rhythm} value={rhythm}>
											{t(`basket:rhythms.${rhythm}`)}
										</option>
									))}
								</select>
							</div>
							{form.rhythm === "monthly" && (
								<div>
									<label className={labelClass} htmlFor="subscribe-monthly-day">
										{t("supply-program:create.monthlyDay")}
									</label>
									<input
										id="subscribe-monthly-day"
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
								<legend className={labelClass}>
									{t("supply-program:create.deliveryDays")}
								</legend>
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
							{["start", "end"].map((field) => (
								<div key={field}>
									<label className={labelClass} htmlFor={`subscribe-${field}`}>
										{t(`supply-program:create.${field}`)}
									</label>
									<input
										id={`subscribe-${field}`}
										type="time"
										className={inputClass}
										value={form[field]}
										onChange={(event) => setForm({ ...form, [field]: event.target.value })}
										required
									/>
								</div>
							))}
						</div>
						<div className="grid gap-4 sm:grid-cols-3">
							{["street", "city", "region"].map((field) => (
								<div key={field}>
									<label className={labelClass} htmlFor={`subscribe-${field}`}>
										{t(`supply-program:create.${field}`)}
									</label>
									<input
										id={`subscribe-${field}`}
										className={inputClass}
										value={form[field]}
										onChange={(event) =>
											setForm({ ...form, [field]: event.target.value })
										}
										required
									/>
								</div>
							))}
						</div>
					</section>
				</div>

				<aside className={`${cardClass} h-fit lg:sticky lg:top-24`}>
					<h2 className={sectionTitleClass}>{t("supply-program:create.summary")}</h2>
					<dl className="mt-4 space-y-3">
						<div>
							<dt className="text-[10px] font-black text-gray-600 uppercase tracking-widest">
								{t("supply-program:create.perDelivery")}
							</dt>
							<dd className="text-2xl font-[1000] text-gray-900 tracking-tight mt-1">
								{formatPriceForLanguage(price, "FCFA", language)}
							</dd>
						</div>
						<div>
							<dt className="text-[10px] font-black text-gray-600 uppercase tracking-widest">
								{t("supply-program:create.nextDate")}
							</dt>
							<dd className="text-sm font-bold text-gray-900 mt-1 flex items-center gap-1.5">
								<FiCalendar className="h-4 w-4 text-orange-500" aria-hidden="true" />
								{nextDate
									? nextDate.toLocaleDateString(
											language === "en" ? "en-GB" : "fr-FR",
											{
												day: "numeric",
												month: "long",
												year: "numeric",
												timeZone: "UTC",
											}
									  )
									: "—"}
							</dd>
						</div>
					</dl>
					<p className="text-[11px] text-gray-600 mt-4">
						{t("basket:subscribe.contentHint")}
					</p>
					<button
						type="submit"
						disabled={saving}
						className={`${primaryButtonClass} w-full mt-5`}
					>
						{t("basket:subscribe.submit")}
					</button>
				</aside>
			</form>
		</ProgramPage>
	);
};

export default BasketSubscribe;
