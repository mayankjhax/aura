import type { PeriodType } from "./types";

export const PERIODS = {
  DAILY: "daily" as PeriodType,
  WEEKLY: "weekly" as PeriodType,
  MONTHLY: "monthly" as PeriodType
};

export function toDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function todayKey(date: Date = new Date()): string {
  return toDateKey(date);
}

export function getPeriodStart(period: PeriodType, date: Date = new Date()): string {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());

  if (period === PERIODS.WEEKLY) {
    const day = start.getDay();
    const daysSinceMonday = day === 0 ? 6 : day - 1;
    start.setDate(start.getDate() - daysSinceMonday);
  }

  if (period === PERIODS.MONTHLY) {
    start.setDate(1);
  }

  return toDateKey(start);
}

export function timeToMinutes(value: string | undefined): number | null {
  const match = String(value || "").match(/^(\d{2}):(\d{2})$/);
  if (!match) return null;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;

  return hours * 60 + minutes;
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

export function addElapsedByDay(
  usage: Record<string, number>,
  startedAt: number,
  endedAt: number
): Record<string, number> {
  let cursor = Number(startedAt);
  const end = Number(endedAt);

  while (cursor < end) {
    const cursorDate = new Date(cursor);
    const nextDay = new Date(
      cursorDate.getFullYear(),
      cursorDate.getMonth(),
      cursorDate.getDate() + 1
    ).getTime();
    const segmentEnd = Math.min(end, nextDay);
    const day = todayKey(cursorDate);

    usage[day] = (usage[day] || 0) + Math.max(0, segmentEnd - cursor);
    cursor = segmentEnd;
  }

  return usage;
}

export function getSevenDateKeys(weekOffset = 0): string[] {
  const now = new Date();
  const targetEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() - weekOffset * 7);

  const keys: string[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(targetEnd.getFullYear(), targetEnd.getMonth(), targetEnd.getDate() - i);
    keys.push(toDateKey(d));
  }
  return keys;
}

export function formatWeekRangeLabel(days: string[], weekOffset: number): string {
  if (weekOffset === 0) return "This week";

  if (!days.length) return "7 days";
  const startParts = days[0].split("-").map(Number);
  const endParts = days[days.length - 1].split("-").map(Number);
  const startDate = new Date(startParts[0], startParts[1] - 1, startParts[2]);
  const endDate = new Date(endParts[0], endParts[1] - 1, endParts[2]);

  const opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };
  return `${startDate.toLocaleDateString("en-US", opts)} – ${endDate.toLocaleDateString("en-US", opts)}`;
}
