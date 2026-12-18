import React, { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
	ShieldCheck,
	Save,
	Info,
	CheckCircle2,
	Clock,
	ArrowRight,
} from "lucide-react";
import { useAuth } from "../../../hooks/useAuth";
import { useNotifications } from "../../../hooks/useNotifications";

import DocumentsSection from "../../../components/profile/specific/DocumentsSection";
import CertificationsSection from "../../../components/profile/specific/CertificationsSection";
import {
	producerService,
	transformerService,
	restaurateurService,
	exporterService,
	transporterService,
	commonService,
} from "../../../services";
import DashboardPageSkeleton from "../../../components/common/DashboardPageSkeleton";

const DocumentsPage = () => {
	const { t } = useTranslation("common");
	const { showSuccess, showError } = useNotifications();
	const { user, isAuthenticated, refreshUser, setUser, updateProfile } =
		useAuth();
	const [saving, setSaving] = useState(false);
	const [documents, setDocuments] = useState({});
	const [certifications, setCertifications] = useState([]);

	useEffect(() => {
		if (user) {
			setDocuments(user.documents || {});
			setCertifications(user.certifications || []);
		}
	}, [user]);

	const handleDocumentChange = (e) => {
		const { value } = e.target;
		setDocuments(value);
	};

	const handleCertificationChange = (e) => {
		const { value } = e.target;
		setCertifications(value);
	};

	const handleSave = async () => {
		try {
			setSaving(true);
			const updateData = {
				documents,
				certifications,
			};

			let response;
			// Select appropriate service based on user type
			if (user?.userType === "restaurateur") {
				response = await restaurateurService.updateMyProfile(updateData);
			} else if (user?.userType === "producer") {
				response = await producerService.updateProfile(updateData);
			} else if (user?.userType === "transformer") {
				response = await transformerService.updateProfile(updateData);
			} else if (user?.userType === "exporter") {
				response = await exporterService.updateProfile(updateData);
			} else if (user?.userType === "transporter") {
				response = await transporterService.updateProfile(updateData);
			} else {
				response = await commonService.updateCommonProfile(updateData);
			}

			const updatedUser =
				response.data?.data?.restaurateur ||
				response.data?.data?.transformer ||
				response.data?.data?.producer ||
				response.data?.data?.consumer ||
				response.data?.data?.exporter ||
				response.data?.data?.transporter ||
				response.data?.data?.user ||
				response.data?.user;

			if (updatedUser) {
				if (setUser) setUser(updatedUser);
				else if (updateProfile) await updateProfile(updatedUser);
				else if (refreshUser) await refreshUser();
			} else if (refreshUser) {
				await refreshUser();
			}

			showSuccess(t("documentsPage.saved"));
		} catch (error) {
			console.error("Erreur sauvegarde:", error);
			showError(error.response?.data?.message || t("documentsPage.saveError"));
		} finally {
			setSaving(false);
		}
	};

	const getDocTypes = () => {
		switch (user?.userType) {
			case "producer":
				return ["businessLicense", "taxId"];
			case "restaurateur":
				return ["businessLicense", "taxId", "healthPermit", "firePermit"];
			case "transporter":
				return [
					"businessLicense",
					"taxId",
					"transportLicense",
					"insuranceCertificate",
				];
			case "transformer":
				return ["businessLicense", "taxId", "healthPermit"];
			case "exporter":
				return ["businessLicense", "taxId"];
			default:
				return [];
		}
	};

	const activeDocTypes = getDocTypes();

	// Session en cours de restauration : gabarit grisé plutôt qu'un spinner
	if (!isAuthenticated || !user) return <DashboardPageSkeleton />;

	return (
		<div className="dashboard-page bg-harvests-light/20">
			{/* Background radial glows */}
			<div className="absolute top-0 left-0 w-full h-full pointer-events-none overflow-hidden ">
				<div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] bg-emerald-100/30 rounded-full blur-[120px]"></div>
				<div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-blue-100/20 rounded-full blur-[100px]"></div>
			</div>

			<div className="dashboard-container space-y-6 pb-28">
				{/* Header Section */}
				<div className="flex flex-col md:flex-row md:items-end justify-between gap-4 animate-fade-in-down">
					<div className="space-y-2">
						<div className="flex items-center gap-2 text-emerald-600 font-black text-[9px] uppercase tracking-widest mb-2">
							<div className="w-5 h-[2px] bg-emerald-600 rounded-full"></div>
							<span>{t("documentsPage.eyebrow")}</span>
						</div>
						<h1 className="text-2xl sm:text-3xl font-[1000] text-gray-900 tracking-tighter leading-none mb-2">
							{t("documentsPage.titleStart")}{" "}
							<span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-600 to-teal-500">
								{t("documentsPage.titleHighlight")}
							</span>
						</h1>
						<p className="text-xs text-gray-500 font-medium max-w-xl">
							{t("documentsPage.subtitle")}
						</p>
					</div>

					<div className="bg-white/70 px-4 py-3 rounded-2xl shadow-sm flex items-center gap-3 self-start md:self-auto">
						<div className="w-10 h-10 bg-emerald-50 rounded-xl flex items-center justify-center text-emerald-600">
							<ShieldCheck className="h-5 w-5" />
						</div>
						<div>
							<p className="text-[10px] font-black text-gray-600 uppercase tracking-widest">
								{t("documentsPage.profileStatus")}
							</p>
							<div className="flex items-center gap-2">
								<span className="text-base font-[1000] text-gray-900 tracking-tight">
									{user.isApproved ? t("documentsPage.verified") : t("documentsPage.pending")}
								</span>
								{user.isApproved ?
									<CheckCircle2 className="h-4 w-4 text-emerald-500" />
								:	<Clock className="h-4 w-4 text-amber-500" />}
							</div>
						</div>
					</div>
				</div>

				{/* Info Alert */}
				<div className="bg-blue-50 rounded-2xl p-4 md:p-5 text-blue-900 animate-fade-in-up delay-100">
					<div className="flex gap-3 items-start">
						<div className="w-9 h-9 bg-white rounded-xl flex items-center justify-center shrink-0 text-blue-600 shadow-sm">
							<Info className="h-4 w-4" />
						</div>
						<div className="space-y-1">
							<h3 className="text-sm font-[900] tracking-tight">
								{t("documentsPage.privacyTitle")}
							</h3>
							<p className="text-blue-900/80 text-xs leading-relaxed max-w-2xl">
								{t("documentsPage.privacyText")}
							</p>
						</div>
					</div>
				</div>

				<div className="grid grid-cols-1 gap-6">
					{/* Documents Section */}
					{activeDocTypes.length > 0 && (
						<div className="space-y-3 animate-fade-in-up delay-200">
							<div className="flex items-center gap-3 px-1">
																<h2 className="text-base font-[1000] text-gray-900 tracking-tight">
									{t("documentsPage.documentsTitle")}
								</h2>
							</div>
							<div className="bg-white/70 rounded-2xl p-3 md:p-5 shadow-sm">
								<DocumentsSection
									documents={documents}
									onInputChange={handleDocumentChange}
									editing={true}
									docTypes={activeDocTypes}
								/>
							</div>
						</div>
					)}

					{/* Certifications Section */}
					<div className="space-y-3 animate-fade-in-up delay-300">
						<div className="flex items-center gap-3 px-1">
														<h2 className="text-base font-[1000] text-gray-900 tracking-tight">
								{t("documentsPage.certificationsTitle")}
							</h2>
						</div>
						<div className="bg-white/70 rounded-2xl p-3 md:p-5 shadow-sm">
							<CertificationsSection
								certifications={certifications}
								onInputChange={handleCertificationChange}
								editing={true}
							/>
						</div>
					</div>
				</div>

				{/* Fixed Save Bar */}
				<div className="fixed bottom-4 md:bottom-6 left-0 right-0 z-50 px-4 pointer-events-none lg:pl-72">
					<div className="max-w-5xl mx-auto flex justify-center md:justify-end">
						<button
							onClick={handleSave}
							disabled={saving}
							className={`pointer-events-auto group relative flex w-full md:w-auto items-center justify-center gap-2 px-6 py-3.5 rounded-2xl text-white font-bold text-sm shadow-xl transition-all active:scale-95 ${
								saving ?
									"bg-gray-400 cursor-not-allowed"
								:	"bg-gray-900 hover:bg-emerald-600 hover:shadow-emerald-200"
							}`}
						>
							{saving ?
								<>
									<div className="w-4 h-4 border-2 border-white/20 border-t-white rounded-full animate-spin"></div>
									{t("documentsPage.saving")}
								</>
							:	<>
									<Save className="h-4 w-4" />
									{t("documentsPage.save")}
									<ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
								</>
							}
						</button>
					</div>
				</div>
			</div>
		</div>
	);
};

export default DocumentsPage;
