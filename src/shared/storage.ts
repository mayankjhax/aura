import type {
  Settings,
  UsageData,
  PathUsageData,
  Todo,
  Note,
  List,
  TagColors,
  FocusUsageData,
  FocusSession,
  ReminderState
} from "./types";
import { applyThemeMode } from "./theme";
import { migrateLegacyIds } from "./uuid";

export const STORAGE_KEYS = {
  SETTINGS: "focusGuardSettings",
  USAGE: "focusGuardUsage",
  PATH_USAGE: "focusGuardPathUsage",
  ACTIVE: "focusGuardActiveSession",
  TODOS: "focusGuardTodos",
  TAG_COLORS: "focusGuardTagColors",
  NOTES: "focusGuardNotes",
  NOTEPAD: "focusGuardNotepad",
  LISTS: "focusGuardLists",
  FOCUS_USAGE: "focusGuardFocusUsage",
  FOCUS_SESSION: "focusGuardFocusSession",
  REMINDER_STATE: "focusGuardReminderState"
} as const;

export const DEFAULT_SETTINGS: Settings = {
  tabLimits: [],
  timeLimits: [],
  allowedSchedules: [],
  reminders: [],
  focusMode: {
    enabled: false,
    patterns: ""
  },
  newTabQuiz: {
    enabled: true,
    geminiApiKey: "",
    model: "gemini-2.5-flash",
    topics: ""
  },
  theme: "system",
  iconEmoji: "",
  maxTabsPerWindow: null,
  maxTabsTotal: null,
  singleNewTabOnly: false
};

export async function getStorageItem<T>(key: string, fallback: T): Promise<T> {
  if (typeof chrome !== "undefined" && chrome.storage?.local) {
    try {
      const stored = await chrome.storage.local.get(key);
      return stored[key] !== undefined ? (stored[key] as T) : fallback;
    } catch {
      return fallback;
    }
  }
  try {
    const raw = localStorage.getItem(key);
    return raw !== null ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export async function setStorageItem<T>(key: string, value: T): Promise<void> {
  if (typeof chrome !== "undefined" && chrome.storage?.local) {
    try {
      await chrome.storage.local.set({ [key]: value });
      return;
    } catch {}
  }
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export async function getSettings(): Promise<Settings> {
  const stored = (await getStorageItem<Partial<Settings>>(STORAGE_KEYS.SETTINGS, {})) || {};
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    focusMode: {
      ...DEFAULT_SETTINGS.focusMode,
      ...(stored.focusMode || {})
    },
    newTabQuiz: {
      ...DEFAULT_SETTINGS.newTabQuiz,
      ...(stored.newTabQuiz || {})
    }
  };
}

export async function saveSettings(settings: Settings): Promise<void> {
  await setStorageItem(STORAGE_KEYS.SETTINGS, settings);
}

export async function getUsage(): Promise<UsageData> {
  return (await getStorageItem<UsageData>(STORAGE_KEYS.USAGE, {})) || {};
}

export async function saveUsage(usage: UsageData): Promise<void> {
  await setStorageItem(STORAGE_KEYS.USAGE, usage);
}

export async function getPathUsage(): Promise<PathUsageData> {
  return (await getStorageItem<PathUsageData>(STORAGE_KEYS.PATH_USAGE, {})) || {};
}

export async function savePathUsage(usage: PathUsageData): Promise<void> {
  await setStorageItem(STORAGE_KEYS.PATH_USAGE, usage);
}

export async function getTodos(): Promise<Todo[]> {
  return (await getStorageItem<Todo[]>(STORAGE_KEYS.TODOS, [])) || [];
}

export async function saveTodos(todos: Todo[]): Promise<void> {
  await setStorageItem(STORAGE_KEYS.TODOS, todos);
}

export async function getTagColors(): Promise<TagColors> {
  return (await getStorageItem<TagColors>(STORAGE_KEYS.TAG_COLORS, {})) || {};
}

export async function saveTagColors(tagColors: TagColors): Promise<void> {
  await setStorageItem(STORAGE_KEYS.TAG_COLORS, tagColors);
}

export async function getNotes(): Promise<Note[]> {
  return (await getStorageItem<Note[]>(STORAGE_KEYS.NOTES, [])) || [];
}

export async function saveNotes(notes: Note[]): Promise<void> {
  await setStorageItem(STORAGE_KEYS.NOTES, notes);
}

export async function getNotepad(): Promise<string> {
  const value = await getStorageItem<string>(STORAGE_KEYS.NOTEPAD, "");
  return typeof value === "string" ? value : "";
}

export async function saveNotepad(content: string): Promise<void> {
  await setStorageItem(STORAGE_KEYS.NOTEPAD, content);
}

export async function getLists(): Promise<List[]> {
  return (await getStorageItem<List[]>(STORAGE_KEYS.LISTS, [])) || [];
}

export async function saveLists(lists: List[]): Promise<void> {
  await setStorageItem(STORAGE_KEYS.LISTS, lists);
}

export async function getFocusUsage(): Promise<FocusUsageData> {
  return (await getStorageItem<FocusUsageData>(STORAGE_KEYS.FOCUS_USAGE, {})) || {};
}

export async function saveFocusUsage(usage: FocusUsageData): Promise<void> {
  await setStorageItem(STORAGE_KEYS.FOCUS_USAGE, usage);
}

export async function getFocusSession(): Promise<FocusSession | null> {
  return await getStorageItem<FocusSession | null>(STORAGE_KEYS.FOCUS_SESSION, null);
}

export async function saveFocusSession(session: FocusSession | null): Promise<void> {
  await setStorageItem(STORAGE_KEYS.FOCUS_SESSION, session);
}

export async function getReminderState(): Promise<ReminderState> {
  return (await getStorageItem<ReminderState>(STORAGE_KEYS.REMINDER_STATE, {})) || {};
}

export async function saveReminderState(state: ReminderState): Promise<void> {
  await setStorageItem(STORAGE_KEYS.REMINDER_STATE, state);
}

export async function applyStoredTheme(): Promise<void> {
  const settings = await getSettings();
  applyThemeMode(settings.theme || "system");
}

/**
 * Checks all stored rules, todos, notes, and lists, and migrates legacy non-UUID
 * IDs to standard UUID v4s. Persists any migrated values back to storage.
 */
export async function runStorageUuidMigration(): Promise<void> {
  const [settings, todos, notes, lists, reminderState] = await Promise.all([
    getSettings(),
    getTodos(),
    getNotes(),
    getLists(),
    getReminderState()
  ]);

  const result = migrateLegacyIds(settings, todos, notes, lists, reminderState);
  if (result.hasChanged) {
    await Promise.all([
      saveSettings(result.settings),
      saveTodos(result.todos),
      saveNotes(result.notes),
      saveLists(result.lists),
      saveReminderState(result.reminderState)
    ]);
  }
}
