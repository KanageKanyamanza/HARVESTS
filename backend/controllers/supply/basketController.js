// Jour 98 — routes HTTP des paniers. Le garde-fou est posé sur les routeurs
// (producteur vérifié par `producerRoutes`, acheteur par `basketRoutes`).
const catchAsync = require("../../utils/catchAsync");
const basketService = require("../../services/supply/basketService");

const producerActor = (req) => ({
	kind: "producer",
	id: req.user?._id || req.user?.id,
});

const adminActor = (req) => ({
	kind: "admin",
	id: req.admin?._id || req.admin?.id,
});

const list = catchAsync(async (req, res) => {
	const baskets = await basketService.listOwnBaskets({
		actor: producerActor(req),
		status: req.query?.status,
	});
	res.status(200).json({
		status: "success",
		results: baskets.length,
		data: { baskets },
	});
});

const create = catchAsync(async (req, res) => {
	const basket = await basketService.createBasket({
		actor: producerActor(req),
		payload: req.body || {},
	});
	res.status(201).json({ status: "success", data: { basket } });
});

const detail = catchAsync(async (req, res) => {
	const basket = await basketService.getBasket({
		actor: producerActor(req),
		basketId: req.params.basketId,
	});
	res.status(200).json({ status: "success", data: { basket } });
});

const update = catchAsync(async (req, res) => {
	const basket = await basketService.updateBasket({
		actor: producerActor(req),
		basketId: req.params.basketId,
		payload: req.body || {},
	});
	res.status(200).json({ status: "success", data: { basket } });
});

const setStatus = catchAsync(async (req, res) => {
	const basket = await basketService.setBasketStatus({
		actor: producerActor(req),
		basketId: req.params.basketId,
		status: req.body?.status,
	});
	res.status(200).json({ status: "success", data: { basket } });
});

const duplicate = catchAsync(async (req, res) => {
	const basket = await basketService.duplicateBasket({
		actor: producerActor(req),
		basketId: req.params.basketId,
	});
	res.status(201).json({ status: "success", data: { basket } });
});

// Espace admin : mêmes opérations, acteur `{ kind: "admin" }`.
const adminList = catchAsync(async (req, res) => {
	const baskets = await basketService.listOwnBaskets({
		actor: adminActor(req),
		status: req.query?.status,
	});
	res.status(200).json({
		status: "success",
		results: baskets.length,
		data: { baskets },
	});
});

const adminCreate = catchAsync(async (req, res) => {
	const basket = await basketService.createBasket({
		actor: adminActor(req),
		payload: req.body || {},
	});
	res.status(201).json({ status: "success", data: { basket } });
});

const adminDetail = catchAsync(async (req, res) => {
	const basket = await basketService.getBasket({
		actor: adminActor(req),
		basketId: req.params.basketId,
	});
	res.status(200).json({ status: "success", data: { basket } });
});

const adminUpdate = catchAsync(async (req, res) => {
	const basket = await basketService.updateBasket({
		actor: adminActor(req),
		basketId: req.params.basketId,
		payload: req.body || {},
	});
	res.status(200).json({ status: "success", data: { basket } });
});

const adminSetStatus = catchAsync(async (req, res) => {
	const basket = await basketService.setBasketStatus({
		actor: adminActor(req),
		basketId: req.params.basketId,
		status: req.body?.status,
	});
	res.status(200).json({ status: "success", data: { basket } });
});

const adminDuplicate = catchAsync(async (req, res) => {
	const basket = await basketService.duplicateBasket({
		actor: adminActor(req),
		basketId: req.params.basketId,
	});
	res.status(201).json({ status: "success", data: { basket } });
});

// Suppression d’un panier jamais souscrit (producteur / admin).
const remove = catchAsync(async (req, res) => {
	await basketService.deleteBasket({ actor: producerActor(req), basketId: req.params.basketId });
	res.status(200).json({ status: "success", data: null });
});

const adminRemove = catchAsync(async (req, res) => {
	await basketService.deleteBasket({ actor: adminActor(req), basketId: req.params.basketId });
	res.status(200).json({ status: "success", data: null });
});

// Producteurs ayant au moins un panier publié (filtre du catalogue acheteur).
const listProducers = catchAsync(async (req, res) => {
	const producers = await basketService.listPublishedProducers();
	res.status(200).json({ status: "success", results: producers.length, data: { producers } });
});

// Catalogue acheteur (paniers publiés seulement).
const listPublished = catchAsync(async (req, res) => {
	const baskets = await basketService.listPublishedBaskets({
		filters: req.query || {},
	});
	res.status(200).json({
		status: "success",
		results: baskets.length,
		data: { baskets },
	});
});

const getPublished = catchAsync(async (req, res) => {
	const basket = await basketService.getPublishedBasket({
		basketId: req.params.basketId,
	});
	res.status(200).json({ status: "success", data: { basket } });
});

exports.listOwnBaskets = list;
exports.createBasket = create;
exports.getBasket = detail;
exports.updateBasket = update;
exports.setBasketStatus = setStatus;
exports.duplicateBasket = duplicate;
exports.adminListBaskets = adminList;
exports.adminCreateBasket = adminCreate;
exports.adminGetBasket = adminDetail;
exports.adminUpdateBasket = adminUpdate;
exports.adminSetBasketStatus = adminSetStatus;
exports.adminDuplicateBasket = adminDuplicate;
exports.listPublishedBaskets = listPublished;
exports.listPublishedProducers = listProducers;
exports.deleteBasket = remove;
exports.adminDeleteBasket = adminRemove;
exports.getPublishedBasket = getPublished;
