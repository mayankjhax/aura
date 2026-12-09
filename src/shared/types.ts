export type ThemeMode = "system" | "light" | "dark";

export type PeriodType = "daily" | "weekly" | "monthly";

export interface TabRule {
  id: string;
  name: string;
  patterns: string;
  limit: number;
  mode: "each" | "group";
  enabled: boolean;
}

export interface TimeRule {
  id: string;
  name: string;
  patterns: string;
  minutes: number;
  period: PeriodType;
  mode: "each" | "group";
  enabled: boolean;
}

export interface ScheduleRule {
  id: string;
  name: string;
  patterns: string;
  days: number[];
  startTime: string;
  endTime: string;
  enabled: boolean;
}

export interface ReminderRule {
  id: string;
  name: string;
  patterns: string;
  intervalMinutes: number;
  breakMinutes: number;
  enabled: boolean;
}

export interface FocusModeSettings {
  enabled: boolean;
  patterns: string;
}

export interface NewTabQuizSettings {
  enabled: boolean;
  geminiApiKey: string;
  model: string;
  topics: string;
}

export interface Settings {
  tabLimits: TabRule[];
  timeLimits: TimeRule[];
  allowedSchedules: ScheduleRule[];
  reminders: ReminderRule[];
  focusMode: FocusModeSettings;
  newTabQuiz: NewTabQuizSettings;
  theme: ThemeMode;
  iconEmoji: string;
  maxTabsPerWindow: number | null;
  maxTabsTotal: number | null;
  singleNewTabOnly: boolean;
}

export interface Todo {
  id: string;
  text: string;
  done: boolean;
  completedSteps?: boolean[];
}

export interface Note {
  id: string;
  body: string;
  pinned: boolean;
  updatedAt: number;
}

export interface ListItem {
  id: string;
  text: string;
}

export interface List {
  id: string;
  title: string;
  items: ListItem[];
  updatedAt: number;
}

export type TagColors = Record<string, string>;

export type DailyHostUsage = Record<string, number>;
export type UsageData = Record<string, DailyHostUsage>;
export type PathUsageData = Record<string, DailyHostUsage>;
export type FocusUsageData = Record<string, number>;

export interface ActiveSession {
  key: string;
  startedAt: number;
  lastTickAt: number;
}

export interface FocusSession {
  startedAt: number;
  lastTickAt: number;
}

export interface ReminderStateItem {
  ruleId: string;
  continuousMs: number;
  lastActiveAt: number;
  inBreak?: boolean;
  breakStartedAt?: number;
}

export type ReminderState = Record<string, ReminderStateItem>;

export interface ParsedPattern {
  host: string;
  path: string;
}
