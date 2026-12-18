import React from "react";
import { useTranslation } from "react-i18next";
import { FileText, CheckCircle2, Clock, AlertCircle } from "lucide-react";
import DocumentUpload from "../../common/DocumentUpload";

const STATUS = {
	verified: {
		className: "bg-emerald-50 text-emerald-700",
		Icon: CheckCircle2,
		key: "documentsPage.docVerified",
	},
	review: {
		className: "bg-amber-50 text-amber-700",
		Icon: Clock,
		key: "documentsPage.underReview",
	},
	missing: {
		className: "bg-gray-100 text-gray-600",
		Icon: AlertCircle,
		key: "documentsPage.toProvide",
	},
};

const labelClass = "block text-[11px] font-bold text-gray-600 uppercase tracking-wider mb-1.5";

const DocumentsSection = ({
	documents = {},
	onInputChange,
	docTypes = ["businessLicense", "taxId"],
	editing = true,
}) => {
	const { t } = useTranslation("common");
	if (!editing) return null;

	const handleDocChange = (type, field, value) => {
		const currentDoc = documents[type] || {};
		const updatedDoc = { ...currentDoc, [field]: value };
		const newDocuments = { ...documents, [type]: updatedDoc };

		onInputChange({
			target: { name: "documents", value: newDocuments, type: "custom" },
		});
	};

	return (
		<div className="space-y-3">
			{docTypes.map((type) => {
				const doc = documents[type] || {};
				const status =
					doc.isVerified ? STATUS.verified
					: doc.document ? STATUS.review
					: STATUS.missing;
				const { Icon } = status;
				return (
					<div key={type} className="rounded-2xl bg-gray-50/70 p-4 md:p-5">
						<div className="flex items-start justify-between gap-3 mb-4">
							<div className="flex items-center gap-3 min-w-0">
								<div className="w-9 h-9 shrink-0 bg-white rounded-xl flex items-center justify-center text-emerald-600 shadow-sm">
									<FileText className="h-4 w-4" />
								</div>
								<div className="min-w-0">
									<h4 className="text-sm md:text-base font-[900] text-gray-900 tracking-tight leading-snug">
										{t(`documentsPage.docTypes.${type}`, { defaultValue: type })}
									</h4>
									<p className="text-[11px] font-semibold text-gray-500">
										{t("documentsPage.required")}
									</p>
								</div>
							</div>
							<span
								className={`inline-flex shrink-0 items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold ${status.className}`}
							>
								<Icon className="h-3.5 w-3.5" />
								{t(status.key)}
							</span>
						</div>

						<div className="grid grid-cols-1 md:grid-cols-2 gap-4">
							<div>
								<label htmlFor={`doc-number-${type}`} className={labelClass}>
									{t("documentsPage.number")}
								</label>
								<input
									id={`doc-number-${type}`}
									type="text"
									className="w-full bg-white px-4 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-900 font-semibold focus:outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all placeholder:font-normal"
									placeholder={t(`documentsPage.numberPlaceholders.${type}`, {
										defaultValue: t("documentsPage.numberPlaceholder"),
									})}
									value={doc.number || ""}
									onChange={(e) => handleDocChange(type, "number", e.target.value)}
								/>
							</div>

							<div>
								<span className={labelClass}>{t("documentsPage.scan")}</span>
								<DocumentUpload
									currentFile={doc.document}
									onFileChange={(url) => handleDocChange(type, "document", url)}
									onFileRemove={() => handleDocChange(type, "document", "")}
									label={null}
								/>
							</div>
						</div>
					</div>
				);
			})}
		</div>
	);
};

export default DocumentsSection;
