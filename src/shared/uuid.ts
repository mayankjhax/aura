import type { Settings, Todo, Note, List, ReminderState } from "./types";

/**
 * Generate a standard RFC 4122 v4 UUID.
 * Uses native Web Crypto API crypto.randomUUID() supported in modern browsers and Node.
 */
export function createUUID(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  // Fallback RFC 4122 v4 generator
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const random = (Math.random() * 16) | 0;
    const value = char === "x" ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

/**
 * Alias for creating new rule and entity IDs with UUID
 */
export const createRuleId = createUUID;

/**
 * Checks if a string conforms to the standard UUID v4 format.
 */
export function isUUID(value: unknown): boolean {
  if (typeof value !== "string") return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

/**
 * Migration helper to convert any legacy `${Date.now()}-${random}` IDs
 * in settings and workspace items into standard UUIDs.
 */
export function migrateLegacyIds(
  settings: Settings,
  todos: Todo[],
  notes: Note[],
  lists: List[],
  reminderState: ReminderState = {}
): {
  settings: Settings;
  todos: Todo[];
  notes: Note[];
  lists: List[];
  reminderState: ReminderState;
  hasChanged: boolean;
} {
  let hasChanged = false;
  const nextSettings: Settings = { ...settings };
  const nextReminderState: ReminderState = { ...reminderState };

  // Migrate Tab Rules
  if (Array.isArray(nextSettings.tabLimits)) {
    nextSettings.tabLimits = nextSettings.tabLimits.map((rule) => {
      if (!isUUID(rule.id)) {
        hasChanged = true;
        return { ...rule, id: createUUID() };
      }
      return rule;
    });
  }

  // Migrate Time Rules
  if (Array.isArray(nextSettings.timeLimits)) {
    nextSettings.timeLimits = nextSettings.timeLimits.map((rule) => {
      if (!isUUID(rule.id)) {
        hasChanged = true;
        return { ...rule, id: createUUID() };
      }
      return rule;
    });
  }

  // Migrate Allowed Schedules
  if (Array.isArray(nextSettings.allowedSchedules)) {
    nextSettings.allowedSchedules = nextSettings.allowedSchedules.map((rule) => {
      if (!isUUID(rule.id)) {
        hasChanged = true;
        return { ...rule, id: createUUID() };
      }
      return rule;
    });
  }

  // Migrate Reminders and rekey reminderState
  if (Array.isArray(nextSettings.reminders)) {
    nextSettings.reminders = nextSettings.reminders.map((rule) => {
      if (!isUUID(rule.id)) {
        hasChanged = true;
        const newId = createUUID();
        if (nextReminderState[rule.id]) {
          nextReminderState[newId] = {
            ...nextReminderState[rule.id],
            ruleId: newId
          };
          delete nextReminderState[rule.id];
        }
        return { ...rule, id: newId };
      }
      return rule;
    });
  }

  // Migrate Todos
  const nextTodos = todos.map((todo) => {
    if (!isUUID(todo.id)) {
      hasChanged = true;
      return { ...todo, id: createUUID() };
    }
    return todo;
  });

  // Migrate Notes
  const nextNotes = notes.map((note) => {
    if (!isUUID(note.id)) {
      hasChanged = true;
      return { ...note, id: createUUID() };
    }
    return note;
  });

  // Migrate Lists and inner ListItems
  const nextLists = lists.map((list) => {
    let listChanged = false;
    let listId = list.id;
    if (!isUUID(listId)) {
      hasChanged = true;
      listChanged = true;
      listId = createUUID();
    }

    const nextItems = (list.items || []).map((item) => {
      if (!isUUID(item.id)) {
        hasChanged = true;
        listChanged = true;
        return { ...item, id: createUUID() };
      }
      return item;
    });

    return listChanged ? { ...list, id: listId, items: nextItems } : list;
  });

  return {
    settings: nextSettings,
    todos: nextTodos,
    notes: nextNotes,
    lists: nextLists,
    reminderState: nextReminderState,
    hasChanged
  };
}
