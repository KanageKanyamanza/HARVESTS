import React from "react";
import { Check, Trash2, Clock } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
	getNotificationIcon,
	getNotificationColor,
	formatNotificationDate,
	getNotificationCategoryLabel,
} from "../../utils/notificationHelpers";

const CATEGORY_BADGE = {
	success: "bg-emerald-50 text-emerald-700",
	warning: "bg-amber-50 text-amber-700",
	error: "bg-rose-50 text-rose-700",
};

/** Notification en vue mobile : ligne compacte, non lue = fond vert pâle + point. */
const NotificationCard = ({ notification, isSelected, onToggleSelect, onMarkAsRead, onDelete }) => {
	const { t } = useTranslation("common");
	const unread = !notification.read;
	const ref =
		notification.data?.orderId ?
			t("notificationCenter.orderRef", {
				number: notification.data.orderNumber || notification.data.orderId?.slice(-8),
			})
		: notification.data?.productId ?
			t("notificationCenter.productRef", {
				name: notification.data.productName || notification.data.productId,
			})
		:	null;

	return (
		<div
			className={`rounded-2xl p-3 transition-colors ${
				isSelected ? "bg-emerald-50 ring-1 ring-emerald-200"
				: unread ? "bg-emerald-50/50"
				: "bg-white"
			}`}
		>
			<div className="flex items-start gap-3">
				<label className="relative mt-0.5 flex shrink-0 items-center">
					<input
						type="checkbox"
						checked={isSelected}
						onChange={onToggleSelect}
						aria-label={notification.title}
						className="peer h-4 w-4 cursor-pointer appearance-none rounded-md border-2 border-gray-300 bg-white transition-all checked:border-emerald-500 checked:bg-emerald-500"
					/>
					<Check className="pointer-events-none absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 text-white opacity-0 peer-checked:opacity-100" />
				</label>

				<div
					className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${getNotificationColor(
						notification.type,
						notification.category,
					)}`}
				>
					<div className="scale-75">{getNotificationIcon(notification.type, notification.category)}</div>
				</div>

				<div className="min-w-0 flex-1">
					<div className="flex items-start justify-between gap-2">
						<h3
							className={`text-sm leading-snug ${
								unread ? "font-bold text-gray-900" : "font-semibold text-gray-700"
							}`}
						>
							{notification.title}
							{unread && (
								<span
									className="ml-1.5 inline-block h-2 w-2 rounded-full bg-emerald-500 align-middle"
									aria-hidden="true"
								/>
							)}
						</h3>
						<div className="-mr-1 -mt-1 flex shrink-0 items-center">
							{unread && (
								<button
									type="button"
									onClick={onMarkAsRead}
									className="rounded-lg p-1.5 text-gray-500 transition-colors hover:bg-emerald-100 hover:text-emerald-700"
									title={t("notificationCenter.markReadShort")}
									aria-label={t("notificationCenter.markReadShort")}
								>
									<Check className="h-4 w-4" />
								</button>
							)}
							<button
								type="button"
								onClick={onDelete}
								className="rounded-lg p-1.5 text-gray-500 transition-colors hover:bg-rose-50 hover:text-rose-600"
								title={t("notificationCenter.delete")}
								aria-label={t("notificationCenter.delete")}
							>
								<Trash2 className="h-4 w-4" />
							</button>
						</div>
					</div>

					<p className="mt-0.5 line-clamp-2 text-[13px] text-gray-600">{notification.message}</p>
					{ref && <p className="mt-1 truncate text-xs text-gray-500">{ref}</p>}

					<div className="mt-2 flex items-center gap-2 text-xs text-gray-500">
						<span
							className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
								CATEGORY_BADGE[notification.category] || "bg-gray-100 text-gray-700"
							}`}
						>
							{getNotificationCategoryLabel(notification.category)}
						</span>
						<span className="flex items-center">
							<Clock className="mr-1 h-3 w-3" />
							{formatNotificationDate(notification.timestamp)}
						</span>
					</div>
				</div>
			</div>
		</div>
	);
};

export default NotificationCard;
