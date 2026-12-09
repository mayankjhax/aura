import type { ParsedPattern, PeriodType, ScheduleRule } from "./types";
import { getPeriodStart, toDateKey, timeToMinutes } from "./time";

export function getHost(url: string): string {
  try {
    const parsed = new URL(url);
    if (!parsed.protocol.startsWith("http")) return "";
    return parsed.hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function normalizePath(path: string | undefined): string {
  if (!path || path === "/") return "";
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return normalized.replace(/\/+$/, "").toLowerCase();
}

export function getUsageKey(url: string): string {
  try {
    const parsed = new URL(url);
    if (!parsed.protocol.startsWith("http")) return "";
    const path = normalizePath(parsed.pathname);
    return `${parsed.hostname.toLowerCase()}${path}`;
  } catch {
    return "";
  }
}

export function splitUsageKey(key: string): { host: string; path: string } {
  const safe = String(key || "");
  const slashIndex = safe.indexOf("/");
  if (slashIndex < 0) return { host: safe.toLowerCase(), path: "" };
  return {
    host: safe.slice(0, slashIndex).toLowerCase(),
    path: normalizePath(safe.slice(slashIndex))
  };
}

export function parsePattern(pattern: string): ParsedPattern | null {
  const cleaned = String(pattern || "")
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/[?#].*$/, "");
  if (!cleaned) return null;

  const slashIndex = cleaned.indexOf("/");
  const host = (slashIndex < 0 ? cleaned : cleaned.slice(0, slashIndex)).toLowerCase();
  const path = slashIndex < 0 ? "" : normalizePath(cleaned.slice(slashIndex));
  if (!host) return null;

  return { host, path };
}

export function parsePatterns(patterns: string): ParsedPattern[] {
  return String(patterns || "")
    .split(/[\n,]+/)
    .map(parsePattern)
    .filter((p): p is ParsedPattern => p !== null);
}

export function normalizePatterns(patterns: string): string[] {
  return parsePatterns(patterns).map((pattern) => `${pattern.host}${pattern.path}`);
}

export function hostMatchesPattern(host: string, patternHost: string): boolean {
  if (patternHost === "*") return true;
  if (patternHost.startsWith("*.")) {
    const suffix = patternHost.slice(2);
    return host === suffix || host.endsWith(`.${suffix}`);
  }
  return host === patternHost;
}

export function pathMatchesPattern(path: string, patternPath: string): boolean {
  if (!patternPath) return true;
  return path === patternPath || path.startsWith(`${patternPath}/`);
}

export function hostMatchesPatterns(host: string, patterns: string): boolean {
  if (!host) return false;
  const normalizedHost = host.toLowerCase();

  return parsePatterns(patterns).some(
    (pattern) => !pattern.path && hostMatchesPattern(normalizedHost, pattern.host)
  );
}

export function usageKeyMatchesPatterns(key: string, patterns: string): boolean {
  const target = splitUsageKey(key);
  if (!target.host) return false;

  return parsePatterns(patterns).some((pattern) => {
    return hostMatchesPattern(target.host, pattern.host) && pathMatchesPattern(target.path, pattern.path);
  });
}

export function urlMatchesPatterns(url: string, patterns: string): boolean {
  const key = getUsageKey(url);
  return usageKeyMatchesPatterns(key, patterns);
}

export function getMatchingRuleForUrl<T extends { enabled?: boolean; patterns: string }>(
  url: string,
  rules: T[]
): T | undefined {
  return (rules || []).find(
    (rule) => rule.enabled !== false && urlMatchesPatterns(url, rule.patterns)
  );
}

export function isWithinAllowedSchedule(rule: ScheduleRule, date: Date = new Date()): boolean {
  const days = Array.isArray(rule?.days) ? rule.days.map(Number) : [];
  const startMinutes = timeToMinutes(rule?.startTime);
  const endMinutes = timeToMinutes(rule?.endTime);
  if (!days.length || startMinutes === null || endMinutes === null || startMinutes === endMinutes) {
    return false;
  }

  const currentDay = date.getDay();
  const currentMinutes = date.getHours() * 60 + date.getMinutes();
  const previousDay = (currentDay + 6) % 7;

  if (startMinutes < endMinutes) {
    return days.includes(currentDay) && currentMinutes >= startMinutes && currentMinutes < endMinutes;
  }

  return (
    (days.includes(currentDay) && currentMinutes >= startMinutes) ||
    (days.includes(previousDay) && currentMinutes < endMinutes)
  );
}

export function parseTabLimitInput(value: unknown): number | null {
  const parsed = parseInt(String(value ?? "").trim(), 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function periodUsageForHost(
  usage: Record<string, Record<string, number>>,
  host: string,
  period: PeriodType,
  date: Date = new Date()
): number {
  const startKey = getPeriodStart(period, date);
  const endKey = toDateKey(date);
  let total = 0;

  Object.entries(usage || {}).forEach(([dateKey, hosts]) => {
    if (dateKey >= startKey && dateKey <= endKey) {
      Object.entries(hosts || {}).forEach(([key, ms]) => {
        if (splitUsageKey(key).host === host) total += ms;
      });
    }
  });

  return total;
}

export function periodUsageForPatterns(
  usage: Record<string, Record<string, number>>,
  patterns: string,
  period: PeriodType,
  date: Date = new Date()
): number {
  const startKey = getPeriodStart(period, date);
  const endKey = toDateKey(date);
  let total = 0;

  Object.entries(usage || {}).forEach(([dateKey, hosts]) => {
    if (dateKey < startKey || dateKey > endKey) return;
    Object.entries(hosts || {}).forEach(([host, ms]) => {
      if (usageKeyMatchesPatterns(host, patterns)) total += ms;
    });
  });

  return total;
}

export function periodUsageForParsedPatterns(
  usage: Record<string, Record<string, number>>,
  parsedPatterns: ParsedPattern[],
  period: PeriodType,
  date: Date = new Date(),
  targetHost = ""
): number {
  const startKey = getPeriodStart(period, date);
  const endKey = toDateKey(date);
  let total = 0;

  Object.entries(usage || {}).forEach(([dateKey, hosts]) => {
    if (dateKey < startKey || dateKey > endKey) return;
    Object.entries(hosts || {}).forEach(([key, ms]) => {
      const usageTarget = splitUsageKey(key);
      if (targetHost && usageTarget.host !== targetHost) return;
      const matches = parsedPatterns.some((pattern) => {
        return hostMatchesPattern(usageTarget.host, pattern.host) && pathMatchesPattern(usageTarget.path, pattern.path);
      });
      if (matches) total += ms;
    });
  });

  return total;
}

export function periodUsageForTimeRule(
  hostUsage: Record<string, Record<string, number>>,
  pathUsage: Record<string, Record<string, number>>,
  patterns: string,
  period: PeriodType,
  date: Date = new Date(),
  targetHost = ""
): number {
  const parsed = parsePatterns(patterns);
  const hostOnlyPatterns = parsed.filter((pattern) => !pattern.path);
  const pathPatterns = parsed.filter((pattern) => pattern.path);
  let total = 0;

  if (hostOnlyPatterns.length) {
    total += periodUsageForParsedPatterns(hostUsage, hostOnlyPatterns, period, date, targetHost);
  }

  const uncoveredPathPatterns = pathPatterns.filter((pathPattern) => {
    return !hostOnlyPatterns.some((hostPattern) => hostMatchesPattern(pathPattern.host, hostPattern.host));
  });

  if (uncoveredPathPatterns.length) {
    total += periodUsageForParsedPatterns(pathUsage, uncoveredPathPatterns, period, date, targetHost);
  }

  return total;
}
