export const seasonalityBadgeClass = (status) => {
	if (status === "peak") return "bg-emerald-100 text-emerald-800 border-emerald-300";
	if (status === "year_round") return "bg-emerald-50 text-emerald-700 border-emerald-200";
	if (status === "end_of_season") return "bg-amber-100 text-amber-800 border-amber-300";
	return "bg-gray-100 text-gray-600 border-gray-300";
};
