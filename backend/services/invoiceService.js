const PDFDocument = require("pdfkit");
const path = require("path");
const fs = require("fs");
const Order = require("../models/Order");
const User = require("../models/User");
const AppError = require("../utils/appError");
const { toPlainText } = require("../utils/localization");

// Identifiants légaux de Harvests (mêmes valeurs que le pied de page du site)
const HARVESTS_LEGAL = {
	rccm: "SN.DKR.2026.B.1650",
	ninea: "012753069",
};

/**
 * Service pour générer des factures PDF
 */

/**
 * Générer une facture PDF pour une commande
 * @param {String} orderId - ID de la commande
 * @param {Object} user - Utilisateur qui demande la facture
 * @param {String} targetCurrency - Devise cible (ex: EUR)
 * @param {Number} exchangeRate - Taux de change (ex: 655.957)
 * @returns {Promise<Buffer>} - Buffer du PDF
 */
async function generateInvoicePDF(
	orderId,
	user,
	targetCurrency = "XAF",
	exchangeRate = 1
) {
	try {
		// Récupérer la commande avec toutes les informations nécessaires
		const order = await Order.findById(orderId)
			.populate("buyer", "firstName lastName email phone address")
			.populate(
				"seller",
				"farmName companyName firstName lastName email phone address"
			)
			.populate("items.productSnapshot.producer", "farmName firstName lastName")
			.populate(
				"items.productSnapshot.transformer",
				"companyName firstName lastName"
			)
			.populate(
				"items.productSnapshot.restaurateur",
				"restaurantName firstName lastName"
			);

		if (!order) {
			throw new AppError("Commande non trouvée", 404);
		}

		// Vérifier que l'utilisateur a le droit de voir cette facture
		const buyerId = order.buyer?._id?.toString() || order.buyer?.toString();
		const sellerId = order.seller?._id?.toString() || order.seller?.toString();
		const userId = user._id.toString();
		const isAdmin = user.role === "admin";

		if (!isAdmin && buyerId !== userId && sellerId !== userId) {
			// Vérifier si l'utilisateur est un vendeur d'un des articles
			const isItemSeller = order.items?.some((item) => {
				const itemSellerId = item.seller?.toString();
				return itemSellerId === userId;
			});

			if (!isItemSeller) {
				throw new AppError(
					"Vous n'avez pas le droit de voir cette facture",
					403
				);
			}
		}

		// Créer le document PDF
		const doc = new PDFDocument({
			size: "A4",
			margins: { top: 50, bottom: 50, left: 50, right: 50 },
		});

		// Collecter les données du PDF dans un buffer
		const buffers = [];
		doc.on("data", buffers.push.bind(buffers));

		// Essayer de charger le logo
		let logoPath = null;
		const possibleLogoPaths = [
			path.join(__dirname, "../../frontend/src/assets/logo.png"),
			path.join(__dirname, "../../frontend/public/logo.png"),
			path.join(__dirname, "../../frontend/src/assets/logo.jpg"),
			path.join(__dirname, "../../frontend/public/logo.jpg"),
		];

		for (const logo of possibleLogoPaths) {
			if (fs.existsSync(logo)) {
				logoPath = logo;
				break;
			}
		}

		// ---------- Mise en page ----------
		const C = {
			green: "#15803d",
			greenDark: "#14532d",
			greenSoft: "#f0fdf4",
			ink: "#111827",
			muted: "#6b7280",
			line: "#e5e7eb",
			zebra: "#f9fafb",
		};
		const L = 50; // marge gauche
		const R = 545; // bord droit
		const W = R - L;
		const money = (v) => formatCurrency(v, targetCurrency, exchangeRate);

		// Bandeau de couleur
		doc.rect(0, 0, doc.page.width, 8).fill(C.green);

		// En-tête : logo + identité Harvests à gauche
		const headerY = 40;
		if (logoPath) {
			try {
				doc.image(logoPath, L, headerY, { fit: [48, 48] });
			} catch (error) {
				console.warn("Impossible de charger le logo:", error.message);
			}
		}
		const companyX = logoPath ? L + 60 : L;
		doc.fillColor(C.ink).fontSize(18).font("Helvetica-Bold").text("HARVESTS", companyX, headerY + 2);
		doc
			.fillColor(C.muted)
			.fontSize(8.5)
			.font("Helvetica")
			.text("Plateforme de vente de produits agricoles", companyX, headerY + 24)
			.text("Dakar, Sénégal · contact@harvests.site · +221 78 834 69 69", companyX, headerY + 36)
			.text(`RCCM : ${HARVESTS_LEGAL.rccm} · NINEA : ${HARVESTS_LEGAL.ninea}`, companyX, headerY + 48);

		// Titre et références à droite
		const invoiceNumber =
			order.invoiceNumber ||
			order.orderNumber ||
			`INV-${order._id.toString().substring(0, 8).toUpperCase()}`;
		const invoiceDate = order.createdAt || new Date();
		doc.fillColor(C.green).fontSize(24).font("Helvetica-Bold").text("FACTURE", 340, headerY, { width: R - 340, align: "right" });

		let refY = headerY + 34;
		const refLine = (label, value) => {
			doc.fontSize(8).font("Helvetica").fillColor(C.muted).text(label, 345, refY, { width: 60, align: "right" });
			doc.font("Helvetica-Bold").fillColor(C.ink).text(String(value), 410, refY, { width: R - 410, align: "right" });
			refY += 13;
		};
		refLine("Facture N°", invoiceNumber);
		refLine("Date", formatDate(invoiceDate));
		if (order.orderNumber && order.orderNumber !== invoiceNumber) refLine("Commande N°", order.orderNumber);

		let yPos = Math.max(refY, headerY + 60) + 18;
		doc.moveTo(L, yPos).lineTo(R, yPos).lineWidth(0.8).strokeColor(C.line).stroke();
		yPos += 18;

		// ---------- Parties (client / vendeur) ----------
		const buyer = order.buyer;
		const buyerLines = [];
		let buyerName = "Client";
		if (buyer) {
			buyerName =
				buyer.firstName && buyer.lastName ?
					`${buyer.firstName} ${buyer.lastName}`
				:	buyer.farmName || buyer.companyName || buyer.restaurantName || "Client";
			if (buyer.email) buyerLines.push(buyer.email);
			if (buyer.phone) buyerLines.push(buyer.phone);
			const address = buyer.address || order.delivery?.deliveryAddress || order.billingAddress;
			if (address) {
				if (address.street) buyerLines.push(address.street);
				const city = [address.postalCode, address.city].filter(Boolean).join(" ");
				const cityRegion = [city, address.region].filter(Boolean);
				// Évite « dakar, dakar »
				const uniq = cityRegion.filter((v, i, a) => a.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === i);
				if (uniq.length) buyerLines.push(uniq.join(", "));
				if (address.country) buyerLines.push(address.country);
			}
		}

		const seller = order.seller;
		const showSeller = seller && seller._id?.toString() !== buyer?._id?.toString();
		const sellerLines = [];
		let sellerName = "Vendeur";
		if (showSeller) {
			sellerName =
				seller.farmName ||
				seller.companyName ||
				seller.restaurantName ||
				(seller.firstName && seller.lastName ? `${seller.firstName} ${seller.lastName}` : "Vendeur");
			if (seller.email) sellerLines.push(seller.email);
			if (seller.phone) sellerLines.push(seller.phone);
		}

		const boxGap = 15;
		const boxW = (W - boxGap) / 2;
		const pad = 12;
		const boxHeight = (name, lines) => {
			doc.fontSize(10.5).font("Helvetica-Bold");
			let h = pad + 14 + doc.heightOfString(name, { width: boxW - 2 * pad }) + 4;
			doc.fontSize(9).font("Helvetica");
			lines.forEach((l) => (h += doc.heightOfString(l, { width: boxW - 2 * pad }) + 2));
			return h + pad;
		};
		const drawBox = (x, title, name, lines, h) => {
			doc.roundedRect(x, yPos, boxW, h, 6).fill(C.zebra);
			let y = yPos + pad;
			doc.fillColor(C.green).fontSize(7.5).font("Helvetica-Bold").text(title, x + pad, y, { characterSpacing: 1 });
			y += 14;
			doc.fillColor(C.ink).fontSize(10.5).font("Helvetica-Bold").text(name, x + pad, y, { width: boxW - 2 * pad });
			y += doc.heightOfString(name, { width: boxW - 2 * pad }) + 4;
			doc.fillColor(C.muted).fontSize(9).font("Helvetica");
			lines.forEach((l) => {
				doc.text(l, x + pad, y, { width: boxW - 2 * pad });
				y += doc.heightOfString(l, { width: boxW - 2 * pad }) + 2;
			});
		};
		const partiesH = Math.max(
			boxHeight(buyerName, buyerLines),
			showSeller ? boxHeight(sellerName, sellerLines) : 0,
		);
		drawBox(L, "FACTURÉ À", buyerName, buyerLines, partiesH);
		if (showSeller) drawBox(L + boxW + boxGap, "VENDEUR", sellerName, sellerLines, partiesH);
		yPos += partiesH + 28;

		// ---------- Tableau des articles ----------
		const cols = [
			{ key: "name", label: "Article", x: L, w: 235, align: "left" },
			{ key: "qty", label: "Qté", x: L + 235, w: 70, align: "right" },
			{ key: "unit", label: "Prix unitaire", x: L + 305, w: 95, align: "right" },
			{ key: "total", label: "Total", x: L + 400, w: W - 400, align: "right" },
		];
		const cellPad = 8;
		const drawTableHeader = () => {
			doc.rect(L, yPos, W, 22).fill(C.greenDark);
			doc.fillColor("#ffffff").fontSize(8).font("Helvetica-Bold");
			cols.forEach((c) =>
				doc.text(c.label.toUpperCase(), c.x + cellPad, yPos + 7.5, {
					width: c.w - 2 * cellPad,
					align: c.align,
					characterSpacing: 0.6,
				}),
			);
			yPos += 22;
		};
		drawTableHeader();

		(order.items || []).forEach((item, index) => {
			const productName = toPlainText(item.productSnapshot?.name || item.name, "Produit");
			const quantity = item.quantity || 1;
			const unitPrice = item.unitPrice || item.price || 0;
			const totalPrice = item.totalPrice || quantity * unitPrice;
			const unit = item.productSnapshot?.unit || item.unit || "unité";
			const cells = {
				name: productName,
				qty: `${quantity} ${unit}`,
				unit: money(unitPrice),
				total: money(totalPrice),
			};
			doc.fontSize(9).font("Helvetica");
			const rowH =
				Math.max(...cols.map((c) => doc.heightOfString(cells[c.key], { width: c.w - 2 * cellPad }))) + 14;
			if (yPos + rowH > doc.page.height - 110) {
				doc.addPage();
				yPos = 50;
				drawTableHeader();
			}
			if (index % 2 === 1) doc.rect(L, yPos, W, rowH).fill(C.zebra);
			cols.forEach((c) => {
				doc
					.fillColor(C.ink)
					.font(c.key === "name" || c.key === "total" ? "Helvetica-Bold" : "Helvetica")
					.fontSize(9)
					.text(cells[c.key], c.x + cellPad, yPos + 7, { width: c.w - 2 * cellPad, align: c.align });
			});
			yPos += rowH;
			doc.moveTo(L, yPos).lineTo(R, yPos).lineWidth(0.5).strokeColor(C.line).stroke();
		});

		yPos += 18;
		if (yPos > doc.page.height - 230) {
			doc.addPage();
			yPos = 50;
		}

		// ---------- Paiement (gauche) et totaux (droite) ----------
		const blockY = yPos;
		const paymentMethod = order.payment?.method || "Non spécifié";
		const paymentStatus = order.payment?.status || "pending";
		const paymentMethodLabels = {
			cash: "Espèces",
			"cash-on-delivery": "Paiement à la livraison",
			paypal: "PayPal",
			mobile_money: "Mobile Money (AfriBaPay)",
			stripe: "Carte bancaire",
			wave: "Wave",
			"orange-money": "Orange Money",
		};
		doc.fillColor(C.green).fontSize(7.5).font("Helvetica-Bold").text("PAIEMENT", L, blockY, { characterSpacing: 1 });
		doc
			.fillColor(C.ink)
			.fontSize(10)
			.font("Helvetica-Bold")
			.text(paymentMethodLabels[paymentMethod] || paymentMethod, L, blockY + 14, { width: 220 });
		const statusLabel = getPaymentStatusLabel(paymentStatus);
		const isPaid = ["paid", "succeeded", "completed", "success"].includes(paymentStatus);
		doc.fontSize(8).font("Helvetica-Bold");
		const badgeW = doc.widthOfString(statusLabel) + 16;
		const badgeY = blockY + 32;
		doc.roundedRect(L, badgeY, badgeW, 16, 8).fill(isPaid ? "#dcfce7" : "#fef3c7");
		doc.fillColor(isPaid ? C.greenDark : "#92400e").text(statusLabel, L + 8, badgeY + 4.5);

		const totalsX = 315;
		const totalsW = R - totalsX;
		let ty = blockY;
		const totalRow = (label, value, opts = {}) => {
			doc.fontSize(9.5).font(opts.bold ? "Helvetica-Bold" : "Helvetica").fillColor(C.muted);
			doc.text(label, totalsX, ty, { width: totalsW / 2, align: "left" });
			doc.fillColor(C.ink).text(value, totalsX + totalsW / 2, ty, { width: totalsW / 2, align: "right" });
			ty += 18;
		};
		if (order.subtotal !== undefined && order.subtotal !== null) totalRow("Sous-total", money(order.subtotal));
		// Livraison facturée par le livreur : ligne affichée seulement si un montant existe
		if (order.deliveryFee > 0) totalRow("Frais de livraison", money(order.deliveryFee));
		if (order.taxes && order.taxes > 0) totalRow("TVA", money(order.taxes));
		if (order.discount && order.discount > 0) totalRow("Remise", `-${money(order.discount)}`, { bold: true });

		ty += 4;
		doc.roundedRect(totalsX, ty, totalsW, 34, 6).fill(C.green);
		doc.fillColor("#ffffff").fontSize(9).font("Helvetica-Bold").text("TOTAL", totalsX + 12, ty + 12.5, { characterSpacing: 1 });
		doc.fontSize(14).text(money(order.total), totalsX + 60, ty + 10, { width: totalsW - 72, align: "right" });
		ty += 34;

		yPos = Math.max(ty, badgeY + 16) + 28;

		// Notes
		if (order.buyerNotes) {
			doc.fillColor(C.green).fontSize(7.5).font("Helvetica-Bold").text("NOTES", L, yPos, { characterSpacing: 1 });
			yPos += 14;
			doc.fillColor(C.ink).fontSize(9).font("Helvetica").text(order.buyerNotes, L, yPos, { width: W });
		}

		// Pied de page : sous la marge basse, sans quoi PDFKit ajoute des pages vides
		doc.page.margins.bottom = 0;
		const pageHeight = doc.page.height;
		const footY = pageHeight - 70;
		doc.moveTo(L, footY).lineTo(R, footY).lineWidth(0.5).strokeColor(C.line).stroke();
		doc
			.fillColor(C.ink)
			.fontSize(9)
			.font("Helvetica-Bold")
			.text("Merci pour votre confiance !", L, footY + 10, { width: W, align: "center", lineBreak: false });
		doc
			.fillColor(C.muted)
			.fontSize(7.5)
			.font("Helvetica")
			.text(
				`Harvests · RCCM ${HARVESTS_LEGAL.rccm} · NINEA ${HARVESTS_LEGAL.ninea} · Facture générée automatiquement le ${formatDate(new Date())}`,
				L,
				footY + 24,
				{ width: W, align: "center", lineBreak: false },
			);

		// Finaliser le PDF et retourner une promesse
		return new Promise((resolve, reject) => {
			doc.on("end", () => {
				const pdfBuffer = Buffer.concat(buffers);
				resolve(pdfBuffer);
			});
			doc.on("error", reject);
			doc.end();
		});
	} catch (error) {
		throw error;
	}
}

/**
 * Formater une date en français
 */
function formatDate(date) {
	if (!date) return "";
	const d = new Date(date);
	const months = [
		"janvier",
		"février",
		"mars",
		"avril",
		"mai",
		"juin",
		"juillet",
		"août",
		"septembre",
		"octobre",
		"novembre",
		"décembre",
	];
	return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

/**
 * Formater une devise
 */
function isFcfa(currency) {
	return ["XAF", "XOF", "FCFA"].includes(currency);
}

function formatCurrency(amount, currency = "XAF", exchangeRate = 1) {
	if (!amount)
		return `0 ${currency === "XAF" || currency === "FCFA" ? "FCFA" : currency}`;

	// Convertir si nécessaire
	let convertedAmount = amount;
	if (exchangeRate && exchangeRate !== 1) {
		convertedAmount = amount / exchangeRate;
	}

	// Formater le nombre
	const formattedAmount = new Intl.NumberFormat("fr-FR", {
		style: "currency",
		currency: currency === "FCFA" ? "XOF" : currency,
		minimumFractionDigits: isFcfa(currency) ? 0 : 2,
		maximumFractionDigits: isFcfa(currency) ? 0 : 2,
	})
		.format(convertedAmount)
		// Helvetica (PDFKit) n'a pas les espaces insécables : « 800 F /CFA » sinon
		.replace(/[  ]/g, " ");

	// Ajustements spécifiques pour FCFA/XOF si nécessaire, sinon retourner format standard
	if (isFcfa(currency)) {
		return formattedAmount.replace("XOF", "FCFA").replace("F CFA", "FCFA");
	}

	return formattedAmount;
}

/**
 * Obtenir le libellé du statut de paiement
 */
function getPaymentStatusLabel(status) {
	const labels = {
		pending: "En attente",
		paid: "Payé",
		succeeded: "Payé",
		completed: "Payé",
		success: "Payé",
		processing: "En cours",
		failed: "Échoué",
		refunded: "Remboursé",
		cancelled: "Annulé",
	};
	return labels[status] || status;
}

module.exports = {
	generateInvoicePDF,
};
