// Jour 99 — création / modification d'un panier (producteur, vue partagée
// avec l'admin). Les styles et composables viennent de ProgramLayout.
import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FiPackage, FiPlus, FiRefreshCw, FiTrash2, FiUpload } from "react-icons/fi";
import { useNotifications } from "../../../hooks/useNotifications";
import { producerService } from "../../../services";
import { basketService } from "../../../services/basketService";
import { productService } from "../../../services/productService";
import uploadService from "../../../services/uploadService";
import { formatPriceForLanguage } from "../../../utils/priceFormat";
import { getCurrentLanguage } from "../../../utils/i18n";
import { toPlainText } from "../../../utils/textHelpers";
import {
	BackLink,
	BasketPhoto,
	ProgramHeader,
	ProgramPage,
	ProgramSkeleton,
	cardClass,
	inputClass,
	labelClass,
	primaryButtonClass,
	secondaryButtonClass,
	sectionTitleClass,
} from "../restaurateur/ProgramLayout";

const SALE_UNITS = ["kg", "botte", "cagette", "pièce"];
const LEGACY_UNIT_MAP = {
	kg: "kg",
	bunch: "botte",
	botte: "botte",
	box: "cagette",
	caisse: "cagette",
	cagette: "cagette",
	pieces: "pièce",
	pièces: "pièce",
	piece: "pièce",
	"pièce": "pièce",
	unit: "unité",
};
const RHYTHMS = ["daily", "weekly", "biweekly", "monthly"];

// Miroir de backend/utils/basket.js isValidBasketPhoto.
const isValidPhoto = (value) => {
	const photo = String(value || "").trim();
	return !photo || /^https?:\/\/\S+$/i.test(photo) || photo.startsWith("/");
};

// Image principale d’un produit (objets {url, isPrimary} ou chaînes).
const productImageOf = (product) => {
	const images = Array.isArray(product?.images) ? product.images.filter(Boolean) : [];
	const primary = images.find((image) => image?.isPrimary) || images[0];
	if (!primary) return null;
	return typeof primary === "string" ? primary : primary.url || primary.secure_url || null;
};

const idOf = (product) => String(product?._id || product?.id || "");

const unitOf = (product) => {
	if (typeof product?.saleUnit === "string" && SALE_UNITS.includes(product.saleUnit)) {
		return product.saleUnit;
	}
	const raw = typeof product?.unit === "string" ? product.unit.trim().toLowerCase() : "";
	return LEGACY_UNIT_MAP[raw] || raw || "unité";
};

// Le serveur refuse toute unité hors kg / botte / cagette / pièce.
const hasSaleUnit = (product) => SALE_UNITS.includes(unitOf(product));

const minimumOf = (product) => {
	const value = Number(product?.minimumOrderQuantity);
	return Number.isFinite(value) && value > 0 ? value : 0;
};

const conversionOf = (product) => {
	const value = Number(product?.conversionFactor);
	return Number.isFinite(value) && value > 0 ? value : null;
};

const lineFromProduct = (product) => ({
	productId: idOf(product),
	name: toPlainText(product?.name),
	unit: unitOf(product),
	referencePrice: Number(product?.price) || 0,
	quantity: minimumOf(product) || 1,
	minimum: minimumOf(product),
	conversionFactor: conversionOf(product),
	seasonality: product?.seasonality || null,
	image: productImageOf(product),
});

/** Vue partagée producteur / admin. `catalog` expose search(params) et get(id). */
export function BasketEditorForm({ service, catalog, basePath }) {
	const { t } = useTranslation("basket");
	const { id } = useParams();
	const navigate = useNavigate();
	const { showError, showSuccess } = useNotifications();
	const language = getCurrentLanguage();
	const isEdit = Boolean(id);

	const [basket, setBasket] = useState(null);
	const [form, setForm] = useState({
		name: "",
		description: "",
		photo: "",
		price: "",
		rhythms: ["weekly"],
	});
	const [lines, setLines] = useState([]);
	const [products, setProducts] = useState([]);
	const [query, setQuery] = useState("");
	const [producerFilter, setProducerFilter] = useState("all");
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [uploadingPhoto, setUploadingPhoto] = useState(false);

	// Téléversement de la photo (même circuit Cloudinary que les produits) :
	// le serveur n'accepte qu'une URL http(s) ou un chemin « /… ».
	const handlePhotoFile = async (event) => {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (!file) return;
		if (!uploadService.validateFileType(file)) {
			showError(t("basket:editor.photoTypeError"));
			return;
		}
		if (!uploadService.validateFileSize(file)) {
			showError(t("basket:editor.photoSizeError"));
			return;
		}
		setUploadingPhoto(true);
		try {
			const formData = new FormData();
			formData.append("images", file);
			const response = await uploadService.uploadProductImages(formData);
			const uploaded =
				response?.data?.data?.images?.[0] || response?.data?.images?.[0];
			const url = uploaded?.secure_url || uploaded?.url;
			if (!url) throw new Error("no url");
			setForm((current) => ({ ...current, photo: url }));
		} catch {
			showError(t("basket:editor.photoUploadError"));
		} finally {
			setUploadingPhoto(false);
		}
	};

	useEffect(() => {
		let active = true;
		const enrichLines = async (rawLines) =>
			Promise.all(
				(rawLines || []).map(async (line) => {
					const productId = String(line.product?._id || line.product || "");
					const entry = {
						productId,
						name: toPlainText(line.name),
						unit: line.unit,
						referencePrice: Number(line.referencePrice) || 0,
						quantity: Number(line.quantity) || 1,
						minimum: 0,
						conversionFactor: null,
						seasonality: line.seasonality || null,
					};
					try {
						const product = await catalog.get(productId);
						if (product) {
							entry.minimum = minimumOf(product);
							entry.conversionFactor = conversionOf(product);
							entry.image = productImageOf(product);
							entry.name = toPlainText(product.name) || entry.name;
						}
					} catch {
						// Le détail produit reste optionnel : on garde la ligne telle quelle.
					}
					return entry;
				}),
			);

		const run = async () => {
			setLoading(true);
			try {
				const list = await catalog.search({});
				if (active) setProducts(Array.isArray(list) ? list : []);
			} catch {
				if (active) showError(t("basket:editor.catalogueError"));
			}
			if (id) {
				try {
					const response = await service.get(id);
					const loaded = response?.data?.data?.basket;
					if (!active || !loaded) return;
					setBasket(loaded);
					setForm({
						name: toPlainText(loaded.name),
						description: toPlainText(loaded.description),
						photo: loaded.photo || "",
						price: loaded.price ?? "",
						rhythms:
							Array.isArray(loaded.rhythms) && loaded.rhythms.length > 0
								? loaded.rhythms
								: ["weekly"],
					});
					setLines(await enrichLines(loaded.lines));
				} catch {
					if (active) showError(t("basket:editor.loadError"));
				}
			}
			if (active) setLoading(false);
		};
		run();
		return () => {
			active = false;
		};
	}, [catalog, id, service, showError, t]);

	const readonly = basket?.status === "archived";

	const producerOptions = useMemo(() => {
		if (!catalog.withProducerFilter) return [];
		const seen = new Map();
		products.forEach((product) => {
			const raw = product?.producer;
			const key = String(raw?._id || raw || "");
			if (!key || seen.has(key)) return;
			const label =
				typeof raw === "object"
					? toPlainText(raw.businessName || raw.name || raw.companyName) || key
					: key;
			seen.set(key, label);
		});
		return [...seen].map(([value, label]) => ({ value, label }));
	}, [catalog.withProducerFilter, products]);

	const normalizedQuery = query.trim().toLowerCase();
	const visibleProducts = products.filter((product) => {
		if (
			catalog.withProducerFilter &&
			producerFilter !== "all" &&
			String(product?.producer?._id || product?.producer || "") !== producerFilter
		) {
			return false;
		}
		if (!normalizedQuery) return true;
		const name = toPlainText(product?.name).toLowerCase();
		const category = toPlainText(product?.category).toLowerCase();
		return name.includes(normalizedQuery) || category.includes(normalizedQuery);
	});

	const addLine = (product) => {
		if (!hasSaleUnit(product)) {
			showError(t("basket:editor.unitNotAllowed"));
			return;
		}
		const line = lineFromProduct(product);
		if (
			!line.productId ||
			lines.some((existing) => existing.productId === line.productId)
		) {
			showError(t("basket:editor.alreadyAdded"));
			return;
		}
		setLines((current) => [...current, line]);
	};

	const setQuantity = (index, value) =>
		setLines((current) =>
			current.map((line, position) =>
				position === index ? { ...line, quantity: value } : line,
			),
		);

	const removeLine = (index) =>
		setLines((current) => current.filter((_, position) => position !== index));

	const replaceLine = async (index, substitution) => {
		const productId = String(substitution?.product?._id || substitution?.product || "");
		if (!productId) {
			showError(t("basket:editor.replaceFailed"));
			return;
		}
		let product = null;
		try {
			product = await catalog.get(productId);
		} catch {
			// Sans les infos complètes du produit (minimum, unité, conversion), on
			// garde la ligne telle quelle plutôt que d'envoyer des valeurs fausses.
			showError(t("basket:editor.replaceFailed"));
			return;
		}
		setLines((current) =>
			current.map((line, position) => {
				if (position !== index) return line;
				const minimum = minimumOf(product);
				return {
					...line,
					productId,
					name: toPlainText(product?.name) || toPlainText(substitution.name) || line.name,
					unit: unitOf(product),
					referencePrice: Number(product?.price ?? substitution.price) || 0,
					quantity: minimum || 1,
					minimum,
					conversionFactor: conversionOf(product),
					seasonality: null,
				};
			}),
		);
	};

	const toggleRhythm = (key) =>
		setForm((current) => ({
			...current,
			rhythms: current.rhythms.includes(key)
				? current.rhythms.filter((rhythm) => rhythm !== key)
				: [...current.rhythms, key],
		}));

	const referenceTotal = lines.reduce((sum, line) => {
		const quantity = Number(line.quantity);
		const price = Number(line.referencePrice);
		return sum + (Number.isFinite(quantity) && Number.isFinite(price) ? quantity * price : 0);
	}, 0);
	const canComputeWeight =
		lines.length > 0 && lines.every((line) => line.conversionFactor !== null);
	const totalWeight = canComputeWeight
		? Math.round(
				lines.reduce(
					(sum, line) => sum + Number(line.quantity) * line.conversionFactor,
					0,
				) * 1000,
		  ) / 1000
		: null;

	const handleSave = async (event) => {
		event.preventDefault();
		if (!form.name.trim()) {
			showError(t("basket:editor.nameRequired"));
			return;
		}
		if (form.rhythms.length === 0) {
			showError(t("basket:editor.rhythmsRequired"));
			return;
		}
		if (!isValidPhoto(form.photo)) {
			showError(t("basket:editor.photoInvalid"));
			return;
		}
		const belowMinimum = lines.find(
			(line) =>
				line.minimum > 0 && !(Number(line.quantity) >= line.minimum),
		);
		if (belowMinimum) {
			showError(
				t("basket:editor.belowMinimum", {
					product: belowMinimum.name,
					quantity: belowMinimum.minimum,
					unit: belowMinimum.unit,
				}),
			);
			return;
		}
		setSaving(true);
		try {
			const payload = {
				name: form.name.trim(),
				description: form.description.trim(),
				photo: form.photo.trim(),
				price: Number(form.price) || 0,
				rhythms: form.rhythms,
				lines: lines.map((line) => ({
					product: line.productId,
					quantity: Number(line.quantity),
				})),
			};
			const response = isEdit
				? await service.update(id, payload)
				: await service.create(payload);
			showSuccess(t("basket:saved"));
			const savedId = response?.data?.data?.basket?._id || id;
			navigate(savedId ? `${basePath}/${savedId}` : basePath);
		} catch (error) {
			// Le serveur renvoie un message déjà traduit (ex. minimum, photo).
			const status = error?.response?.status;
			const serverMessage = error?.response?.data?.message;
			showError(
				status >= 400 && status < 500 &&
					typeof serverMessage === "string" && serverMessage.trim()
					? serverMessage
					: t("basket:editor.saveError"),
			);
		} finally {
			setSaving(false);
		}
	};

	if (loading) {
		return (
			<ProgramPage>
				<ProgramSkeleton />
			</ProgramPage>
		);
	}

	const photoSrc = form.photo && isValidPhoto(form.photo) ? form.photo : null;

	return (
		<ProgramPage>
			<BackLink onClick={() => navigate(basePath)}>{t("basket:backToList")}</BackLink>
			<ProgramHeader
				eyebrow={t("basket:eyebrow")}
				title={isEdit ? t("basket:editor.titleEdit") : t("basket:editor.titleNew")}
				subtitle={t("basket:editor.subtitle")}
			/>

			{readonly && (
				<div className="rounded-2xl border border-amber-200 bg-amber-50/70 px-5 py-4 text-sm font-bold text-amber-800">
					{t("basket:editor.archivedReadonly")}
				</div>
			)}

			<form onSubmit={handleSave} className="grid gap-6 lg:grid-cols-3 animate-fade-in-up">
				<div className="lg:col-span-2 space-y-6">
					<section className={cardClass}>
						<h2 className={sectionTitleClass}>{t("basket:editor.settings")}</h2>
						<div className="grid gap-4 md:grid-cols-2">
							<div>
								<label className={labelClass} htmlFor="basket-name">
									{t("basket:editor.name")}
								</label>
								<input
									id="basket-name"
									type="text"
									className={inputClass}
									placeholder={t("basket:editor.namePlaceholder")}
									value={form.name}
									disabled={readonly}
									onChange={(event) => setForm({ ...form, name: event.target.value })}
								/>
							</div>
							<div>
								<label className={labelClass} htmlFor="basket-price">
									{t("basket:editor.price")}
								</label>
								<input
									id="basket-price"
									type="number"
									min="0"
									step="1"
									className={inputClass}
									value={form.price}
									disabled={readonly}
									onChange={(event) => setForm({ ...form, price: event.target.value })}
								/>
							</div>
							<div className="md:col-span-2">
								<label className={labelClass} htmlFor="basket-description">
									{t("basket:editor.description")}
								</label>
								<textarea
									id="basket-description"
									rows="3"
									className={inputClass}
									placeholder={t("basket:editor.descriptionPlaceholder")}
									value={form.description}
									disabled={readonly}
									onChange={(event) => setForm({ ...form, description: event.target.value })}
								/>
							</div>
							<div className="md:col-span-2">
								<label className={labelClass} htmlFor="basket-photo">
									{t("basket:editor.photo")}
								</label>
								<div className="flex flex-wrap items-center gap-4">
									{form.photo && isValidPhoto(form.photo) && (
										<img
											src={uploadService.getImageUrl(form.photo)}
											alt=""
											className="h-20 w-20 rounded-xl object-cover border border-gray-200"
										/>
									)}
									{!readonly && (
										<label className={`${secondaryButtonClass} cursor-pointer`}>
											<FiUpload />
											{uploadingPhoto
												? t("basket:editor.photoUploading")
												: t("basket:editor.photoUpload")}
											<input
												type="file"
												accept="image/jpeg,image/png,image/webp"
												className="sr-only"
												disabled={uploadingPhoto}
												onChange={handlePhotoFile}
											/>
										</label>
									)}
									{!readonly && form.photo && (
										<button
											type="button"
											className="text-xs font-semibold text-red-600 hover:underline"
											onClick={() => setForm({ ...form, photo: "" })}
										>
											{t("basket:editor.photoRemove")}
										</button>
									)}
								</div>
								<input
									id="basket-photo"
									type="text"
									className={`${inputClass} mt-3`}
									placeholder={t("basket:editor.photoPlaceholder")}
									value={form.photo}
									disabled={readonly}
									onChange={(event) => setForm({ ...form, photo: event.target.value })}
								/>
								{form.photo.trim() && !isValidPhoto(form.photo) && (
									<p className="mt-1 text-xs font-semibold text-red-600">
										{t("basket:editor.photoInvalid")}
									</p>
								)}
							</div>
						</div>
						<div>
							<p className={labelClass}>{t("basket:editor.rhythms")}</p>
							<div className="flex flex-wrap gap-2">
								{RHYTHMS.map((rhythm) => {
									const checked = form.rhythms.includes(rhythm);
									return (
										<label
											key={rhythm}
											className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold cursor-pointer transition-colors ${
												checked
													? "border-gray-900 bg-gray-900 text-white"
													: "border-gray-200 bg-white text-gray-600 hover:border-orange-300"
											}`}
										>
											<input
												type="checkbox"
												className="sr-only"
												checked={checked}
												disabled={readonly}
												onChange={() => toggleRhythm(rhythm)}
											/>
											{t(`basket:rhythms.${rhythm}`)}
										</label>
									);
								})}
							</div>
						</div>
					</section>

					{!readonly && (
						<section className={cardClass}>
							<h2 className={sectionTitleClass}>{t("basket:editor.catalogue")}</h2>
							<div className="grid gap-3 md:grid-cols-2">
								<input
									type="search"
									className={inputClass}
									aria-label={t("basket:editor.search")}
									placeholder={t("basket:editor.search")}
									value={query}
									onChange={(event) => setQuery(event.target.value)}
								/>
								{catalog.withProducerFilter && (
									<select
										className={inputClass}
										aria-label={t("basket:editor.producer")}
										value={producerFilter}
										onChange={(event) => setProducerFilter(event.target.value)}
									>
										<option value="all">{t("basket:editor.allProducers")}</option>
										{producerOptions.map((option) => (
											<option key={option.value} value={option.value}>
												{option.label}
											</option>
										))}
									</select>
								)}
							</div>
							{visibleProducts.length === 0 ? (
								<p className="text-sm font-medium text-gray-600">
									{products.length === 0
										? t("basket:editor.noProducts")
										: t("basket:editor.noMatch")}
								</p>
							) : (
								<ul className="max-h-80 overflow-y-auto divide-y divide-gray-100 rounded-2xl border border-gray-100 bg-white/60">
									{visibleProducts.map((product) => (
										<li
											key={idOf(product)}
											className="flex flex-wrap items-center justify-between gap-3 p-3"
										>
											<div className="flex items-center gap-3 min-w-0">
												<BasketPhoto
													src={productImageOf(product)}
													alt={toPlainText(product.name)}
													className="w-12 h-12 rounded-xl shrink-0"
													iconClassName="h-4 w-4"
												/>
												<div className="min-w-0">
													<p className="text-sm font-semibold text-gray-900 truncate">
														{toPlainText(product.name)}
													</p>
													<p className="text-xs text-gray-500">
														{formatPriceForLanguage(product.price || 0, "FCFA", language)}
														{" · "}
														{unitOf(product)}
														{minimumOf(product) > 0 &&
															` · ${t("basket:editor.minimum", {
																quantity: minimumOf(product),
																unit: unitOf(product),
															})}`}
													</p>
													{!hasSaleUnit(product) && (
														<p className="text-[11px] font-semibold text-amber-700">
															{t("basket:editor.unitNotAllowed")}
														</p>
													)}
												</div>
											</div>
											<button
												type="button"
												onClick={() => addLine(product)}
												disabled={readonly || !hasSaleUnit(product)}
												className={`${secondaryButtonClass} disabled:opacity-40 disabled:cursor-not-allowed`}
											>
												<FiPlus className="h-4 w-4" aria-hidden="true" />
												<span>{t("basket:actions.add")}</span>
											</button>
										</li>
									))}
								</ul>
							)}
						</section>
					)}

					<section className={cardClass}>
						<h2 className={sectionTitleClass}>{t("basket:detail.contents")}</h2>
						{lines.length === 0 ? (
							<p className="text-sm font-medium text-gray-600">{t("basket:editor.noLines")}</p>
						) : (
							<ul className="divide-y divide-gray-100">
								{lines.map((line, index) => {
									const season = line.seasonality;
									const substitution = season?.substitutions?.[0];
									return (
										<li key={`${line.productId}-${index}`} className="py-4 space-y-2">
											<div className="flex flex-wrap items-center justify-between gap-3">
												<div className="flex items-center gap-3 min-w-0">
												<BasketPhoto
													src={line.image}
													alt={line.name}
													className="w-12 h-12 rounded-xl shrink-0"
													iconClassName="h-4 w-4"
												/>
												<div className="min-w-0">
													<p className="text-sm font-semibold text-gray-900 truncate">{line.name}</p>
													<p className="text-xs text-gray-500">
														{t("basket:editor.linePrice")} · {formatPriceForLanguage(line.referencePrice, "FCFA", language)}
														{line.minimum > 0 &&
															` · ${t("basket:editor.minimum", { quantity: line.minimum, unit: line.unit })}`}
													</p>
												</div>
												</div>
												<div className="flex shrink-0 items-center gap-2">
													<input
														type="number"
														min={line.minimum || 1}
														step="any"
														disabled={readonly}
														aria-label={`${t("basket:editor.quantity")} ${line.name}`}
														className={`${inputClass.replace("w-full", "")} w-24 text-right`}
														value={line.quantity}
														onChange={(event) => setQuantity(index, event.target.value)}
													/>
													<span className="w-12 text-xs font-semibold text-gray-600">{line.unit}</span>
													{!readonly && (
														<button
															type="button"
															onClick={() => removeLine(index)}
															aria-label={`${t("basket:actions.remove")} ${line.name}`}
															className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-rose-100 bg-white px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 transition-all"
														>
															<FiTrash2 className="h-3.5 w-3.5" aria-hidden="true" />
															{t("basket:actions.remove")}
														</button>
													)}
												</div>
											</div>
											{season?.proposeSubstitution && substitution && !readonly && (
												<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3">
													<div>
														<p className="text-xs font-semibold text-amber-800">
															{t("basket:editor.outOfSeason")}
														</p>
														<p className="text-xs text-amber-800 mt-0.5">
															{substitution.price !== undefined
																? t("basket:editor.substitute", {
																	name: toPlainText(substitution.name) || substitution.product,
																	price: formatPriceForLanguage(substitution.price, "FCFA", language),
																})
																: t("basket:editor.substituteNoPrice", {
																	name: toPlainText(substitution.name) || substitution.product,
																})}
														</p>
													</div>
													<button
														type="button"
														onClick={() => replaceLine(index, substitution)}
														className={secondaryButtonClass}
													>
														<FiRefreshCw className="h-4 w-4" aria-hidden="true" />
														<span>{t("basket:actions.replace")}</span>
													</button>
												</div>
											)}
										</li>
									);
								})}
							</ul>
						)}
					</section>
				</div>

				<aside className="space-y-6 lg:sticky lg:top-24 h-fit">
					<div className="bg-white/70 backdrop-blur-xl rounded-[1.5rem] border border-white/60 shadow-sm overflow-hidden">
						<BasketPhoto
							src={photoSrc}
							alt={form.name || t("basket:editor.titleNew")}
							className="aspect-[4/3]"
							iconClassName="h-10 w-10"
						/>
						<div className="p-5 space-y-4">
							<div>
								<p className="text-[10px] font-black uppercase tracking-widest text-orange-600 mb-1">{t("basket:editor.summary")}</p>
								<h2 className="text-lg font-[900] text-gray-900 tracking-tight">{form.name || t("basket:editor.name")}</h2>
							</div>
							<dl className="space-y-3">
								<div className="flex items-baseline justify-between gap-3">
									<dt className="text-xs font-semibold text-gray-500">{t("basket:list.price")}</dt>
									<dd className="text-xl font-[1000] text-gray-900">{formatPriceForLanguage(Number(form.price) || 0, "FCFA", language)}</dd>
								</div>
								<div className="flex items-baseline justify-between gap-3">
									<dt className="text-xs font-semibold text-gray-500">{t("basket:editor.productsLabel")}</dt>
									<dd className="text-sm font-semibold text-gray-900">{lines.length}</dd>
								</div>
								<div className="flex items-baseline justify-between gap-3">
									<dt className="text-xs font-semibold text-gray-500">{t("basket:editor.indicativeTotal")}</dt>
									<dd className="text-sm font-semibold text-gray-900">{formatPriceForLanguage(referenceTotal, "FCFA", language)}</dd>
								</div>
								<div className="flex items-baseline justify-between gap-3">
									<dt className="text-xs font-semibold text-gray-500">{t("basket:editor.weight")}</dt>
									<dd className="text-sm font-semibold text-gray-900">
										{totalWeight !== null ? t("basket:editor.weightValue", { value: totalWeight }) : t("basket:editor.weightUnavailable")}
									</dd>
								</div>
							</dl>
							{!readonly && (
								<div className="space-y-2 pt-2">
									<button type="submit" disabled={saving} className={`${primaryButtonClass} w-full`}>
										{t("basket:save")}
									</button>
									<button
										type="button"
										onClick={() => navigate(basePath)}
										className={`${secondaryButtonClass} w-full`}
									>
										{t("basket:cancel")}
									</button>
								</div>
							)}
						</div>
					</div>
				</aside>
			</form>
		</ProgramPage>
	);
}

const producerCatalog = {
	search: async (params) => {
		const response = await producerService.getProducts({
			status: "approved",
			limit: 100,
			...params,
		});
		return response?.data?.data?.products || response?.data?.products || response?.data || [];
	},
	get: async (productId) => {
		const response = await productService.getProduct(productId);
		const payload = response?.data;
		return payload?.data?.product || payload?.product || payload || null;
	},
	withProducerFilter: false,
};

const BasketEditor = () => (
	<BasketEditorForm
		service={basketService.producer}
		catalog={producerCatalog}
		basePath="/producer/baskets"
	/>
);

export default BasketEditor;
