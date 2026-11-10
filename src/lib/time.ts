/** 時間顯示（台灣格式）：首頁右上角與會議室底部列左側。 */

const timeFormat = new Intl.DateTimeFormat("zh-TW", { hour: "numeric", minute: "2-digit" });
const dateFormat = new Intl.DateTimeFormat("zh-TW", { month: "long", day: "numeric" });
const weekdayFormat = new Intl.DateTimeFormat("zh-TW", { weekday: "short" });

/** 例：下午4:01 */
export function formatTime(date: Date): string {
  return timeFormat.format(date);
}

/** 例：下午4:01 • 11月10日 週二 */
export function formatTimeAndDate(date: Date): string {
  return `${formatTime(date)} • ${dateFormat.format(date)} ${weekdayFormat.format(date)}`;
}
