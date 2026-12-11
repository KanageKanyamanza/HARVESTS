// Jour 97 — contrôleur du marché professionnel.
// Le garde-fou B2B/programmes est posé sur le routeur (restaurateurRoutes) :
// un compte gratuit reçoit 403 avant d'atteindre ces fonctions.
const catchAsync = require("../../utils/catchAsync");
const { isTestViewer } = require("../../utils/testAccounts");
const marketService = require("../../services/restaurateur/restaurateurMarketService");

exports.listMarketProducts = catchAsync(async (req, res) => {
	const result = await marketService.listMarketProducts({
		query: req.query || {},
		isTestView: isTestViewer(req),
	});
	res.status(200).json({
		status: "success",
		results: result.products.length,
		total: result.total,
		data: result,
	});
});

exports.getMarketProduct = catchAsync(async (req, res) => {
	const result = await marketService.getMarketProduct({
		productId: req.params.productId,
		isTestView: isTestViewer(req),
	});
	res.status(200).json({
		status: "success",
		data: { product: result.product },
	});
});
