import { format, formatDistance, isSameDay, subDays } from "date-fns";
import { ja } from "date-fns/locale";
import { browser } from "$app/environment";

const JAPAN_OFFSET_MINUTES = 9 * 60;
const DAY_MS = 24 * 60 * 60 * 1000;

function inDisplayZone(date: Date): Date {
  if (browser) return date;
  return new Date(date.getTime() + (JAPAN_OFFSET_MINUTES + date.getTimezoneOffset()) * 60 * 1000);
}

export function formatDate(dateString: string): string {
  const date = inDisplayZone(new Date(dateString));
  const now = inDisplayZone(new Date());

  if (isSameDay(date, now)) return `今日 ${format(date, "HH:mm")}`;
  if (isSameDay(date, subDays(now, 1))) return `昨日 ${format(date, "HH:mm")}`;
  if (now.getTime() - date.getTime() < 7 * DAY_MS) return formatDistance(date, now, { addSuffix: true, locale: ja });
  return format(date, "yyyy/MM/dd", { locale: ja });
}

export function formatDateFull(dateString: string): string {
  return format(inDisplayZone(new Date(dateString)), "yyyy年M月d日 HH:mm", { locale: ja });
}
