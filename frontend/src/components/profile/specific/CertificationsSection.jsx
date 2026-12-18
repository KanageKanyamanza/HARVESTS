import React from "react";
import { useTranslation } from "react-i18next";
import {
	Award,
	Plus,
	Trash2,
	Calendar,
	FileText,
	ExternalLink,
} from "lucide-react";
import DocumentUpload from "../../common/DocumentUpload";
import { openDocument } from "../../../utils/documentAccess";
import { useNotifications } from "../../../hooks/useNotifications";

const CertificationsSection = ({
	certifications = [],
	onInputChange,
	editing = true,
}) => {
	const { t } = useTranslation("public");
	const { showError } = useNotifications();
	if (!editing && (!certifications || certifications.length === 0)) return null;

	const handleAdd = () => {
		const newCerts = [
			...certifications,
			{
				name: "",
				issuedBy: "",
				validUntil: "",
				certificateNumber: "",
				document: "",
			},
		];
		onInputChange({
			target: { name: "certifications", value: newCerts, type: "custom" },
		});
	};

	const handleRemove = (index) => {
		const newCerts = certifications.filter((_, i) => i !== index);
		onInputChange({
			target: { name: "certifications", value: newCerts, type: "custom" },
		});
	};

	const handleChange = (index, field, value) => {
		const newCerts = [...certifications];
		newCerts[index] = { ...newCerts[index], [field]: value };
		onInputChange({
			target: { name: "certifications", value: newCerts, type: "custom" },
		});
	};

	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<p className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider mb-1">
						{t("vendorProfile.certificationsSection.kicker")}
					</p>
					<h3 className="text-base md:text-lg font-[1000] text-gray-900 tracking-tight flex items-center gap-2">
						<Award className="h-5 w-5 text-emerald-600 shrink-0" />
						{t("vendorProfile.certificationsSection.manageTitle")}
					</h3>
				</div>
				{editing && (
					<button
						type="button"
						onClick={handleAdd}
						className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-gray-900 text-white rounded-xl text-xs font-bold whitespace-nowrap hover:bg-emerald-600 transition-colors active:scale-95"
					>
						<Plus className="h-4 w-4" />
						{t("vendorProfile.certificationsSection.addLabel")}
					</button>
				)}
			</div>

			{!editing && certifications.length === 0 && (
				<div className="bg-gray-50/50 rounded-[2rem] p-12 text-center border border-dashed border-gray-200">
					<Award className="h-12 w-12 text-gray-200 mx-auto mb-4" />
					<p className="text-gray-400 font-bold text-sm uppercase tracking-widest">
						{t("vendorProfile.certificationsSection.emptyDisplay")}
					</p>
				</div>
			)}

			<div className="grid grid-cols-1 md:grid-cols-2 gap-3">
				{certifications.map((cert, index) => (
					<div
						key={index}
						className="bg-gray-50/70 rounded-2xl relative"
					>
						

						{editing && (
							<button
								type="button"
								onClick={() => handleRemove(index)}
								className="absolute top-3 right-3 w-8 h-8 bg-white text-gray-500 rounded-lg flex items-center justify-center hover:bg-rose-50 hover:text-rose-500 transition-all"
								title={t("vendorProfile.certificationsSection.remove")}
							>
								<Trash2 className="h-4 w-4" />
							</button>
						)}

						<div className="p-4 md:p-5 space-y-4">
							{/* Nom du label */}
							<div>
								<label className="block text-[11px] font-bold text-gray-600 uppercase tracking-wider mb-1.5">
									{t("vendorProfile.certificationsSection.nameLabel")}
								</label>
								{editing ?
									<input
										type="text"
										value={cert.name || ""}
										onChange={(e) =>
											handleChange(index, "name", e.target.value)
										}
										placeholder={t("vendorProfile.certificationsSection.namePlaceholder")}
										className="w-full bg-gray-50/50 px-2 py-2 border-2 border-transparent rounded-2xl text-gray-900 font-bold focus:bg-white focus:outline-none focus:ring-4 focus:ring-emerald-500/5 focus:border-emerald-500 transition-all placeholder-gray-300 shadow-inner"
									/>
								:	<div className="flex items-center gap-3">
										<div className="w-10 h-10 bg-emerald-50 rounded-xl flex items-center justify-center text-emerald-600">
											<Award className="h-5 w-5" />
										</div>
										<h4 className="text-lg font-[1000] text-gray-900 tracking-tight">
											{cert.name}
										</h4>
									</div>
								}
							</div>

							<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
								{/* Organisme */}
								<div>
									<label className="block text-[11px] font-bold text-gray-600 uppercase tracking-wider mb-1.5">
										{t("vendorProfile.certificationsSection.issuedByLabel")}
									</label>
									{editing ?
										<input
											type="text"
											value={cert.issuedBy || ""}
											onChange={(e) =>
												handleChange(index, "issuedBy", e.target.value)
											}
											placeholder={t("vendorProfile.certificationsSection.issuedByPlaceholder")}
											className="w-full bg-white px-4 py-2.5 pr-10 border border-gray-200 rounded-xl text-sm font-semibold text-gray-900 focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all placeholder:font-normal"
										/>
									:	<p className="text-sm font-bold text-gray-600 ml-2">
											{cert.issuedBy}
										</p>
									}
								</div>

								{/* Date validité */}
								<div>
									<label className="block text-[11px] font-bold text-gray-600 uppercase tracking-wider mb-1.5">
										{t("vendorProfile.certificationsSection.expiryLabel")}
									</label>
									{editing ?
										<div className="relative">
											<input
												type="date"
												value={
													cert.validUntil ?
														new Date(cert.validUntil)
															.toISOString()
															.split("T")[0]
													:	""
												}
												onChange={(e) =>
													handleChange(index, "validUntil", e.target.value)
												}
												className="w-full bg-white px-4 py-2.5 pr-10 border border-gray-200 rounded-xl text-sm font-semibold text-gray-900 focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all placeholder:font-normal appearance-none"
											/>
											<Calendar className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-300 pointer-events-none" />
										</div>
									:	<div className="flex items-center gap-2 text-sm font-bold text-gray-600 ml-2">
											<Calendar className="h-4 w-4 text-emerald-500" />
											{cert.validUntil ?
												new Date(cert.validUntil).toLocaleDateString()
											:	t("vendorProfile.certificationsSection.notSpecified")}
										</div>
									}
								</div>
							</div>

							{/* Document Preuve */}
							<div>
								<label className="block text-[11px] font-bold text-gray-600 uppercase tracking-wider mb-1.5">
									{t("vendorProfile.certificationsSection.documentLabel")}
								</label>
								{editing ?
									<div>
										<DocumentUpload
											currentFile={cert.document}
											onFileChange={(url) =>
												handleChange(index, "document", url)
											}
											onFileRemove={() => handleChange(index, "document", "")}
											label={null}
										/>
									</div>
								: cert.document ?
									<button
										type="button"
										// Document protégé : lien temporaire demandé au serveur (Jour 59)
										onClick={() =>
											openDocument(cert.document).catch(() => showError(t("common:documentUpload.openError")))
										}
										className="inline-flex items-center gap-3 px-2 py-3 bg-emerald-50 text-emerald-700 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-emerald-100 hover:shadow-md transition-all group"
									>
										<FileText className="h-4 w-4 transition-transform group-hover:scale-110" />
										{t("vendorProfile.certificationsSection.viewDocument")}
										<ExternalLink className="h-3 w-3" />
									</button>
								:	<span className="text-[10px] font-black text-gray-300 uppercase tracking-widest italic ml-2">
										{t("vendorProfile.certificationsSection.noDocument")}
									</span>
								}
							</div>
						</div>
					</div>
				))}
			</div>
		</div>
	);
};

export default CertificationsSection;
