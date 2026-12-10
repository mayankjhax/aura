import React, { useState, useRef, useEffect } from "react";
import type {
  Settings,
  ThemeMode,
  TabRule,
  TimeRule,
  ScheduleRule,
  ReminderRule,
  NewTabQuizSettings
} from "../../shared/types";
import { EmojiPicker } from "./EmojiPicker";
import { ToggleSwitch } from "../common/ToggleSwitch";
import { Icon } from "../common/Icon";
import { todayKey } from "../../shared/time";
import { createUUID, isUUID } from "../../shared/uuid";
import { parseTabLimitInput } from "../../shared/patterns";
import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODEL_PRESETS,
  parseQuizTopics
} from "../../shared/quiz";

interface SettingsPanelProps {
  settings: Settings;
  onUpdateSettings: (next: Settings) => void;
  onUpdateIcon: (emoji: string) => Promise<void>;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  settings,
  onUpdateSettings,
  onUpdateIcon
}) => {
  const [backupStatus, setBackupStatus] = useState<string>("");
  const [isError, setIsError] = useState<boolean>(false);
  const [showApiKey, setShowApiKey] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const quizSettings: NewTabQuizSettings = {
    enabled: settings.newTabQuiz?.enabled ?? true,
    geminiApiKey: settings.newTabQuiz?.geminiApiKey ?? "",
    model: settings.newTabQuiz?.model || DEFAULT_GEMINI_MODEL,
    topics: settings.newTabQuiz?.topics ?? ""
  };

  const [quizDraft, setQuizDraft] = useState<NewTabQuizSettings>(quizSettings);
  const saveQuizTimerRef = useRef<number | null>(null);
  const lastSavedQuizSigRef = useRef<string>(JSON.stringify(quizSettings));

  useEffect(() => {
    const incomingSig = JSON.stringify(quizSettings);
    if (incomingSig !== lastSavedQuizSigRef.current) {
      lastSavedQuizSigRef.current = incomingSig;
      setQuizDraft(quizSettings);
    }
  }, [
    quizSettings.enabled,
    quizSettings.geminiApiKey,
    quizSettings.model,
    quizSettings.topics
  ]);

  useEffect(() => {
    return () => {
      if (saveQuizTimerRef.current !== null) {
        window.clearTimeout(saveQuizTimerRef.current);
      }
    };
  }, []);

  const parsedTopics = parseQuizTopics(quizDraft.topics);

  const commitQuiz = (nextQuiz: NewTabQuizSettings) => {
    if (saveQuizTimerRef.current !== null) {
      window.clearTimeout(saveQuizTimerRef.current);
      saveQuizTimerRef.current = null;
    }
    lastSavedQuizSigRef.current = JSON.stringify(nextQuiz);
    onUpdateSettings({
      ...settings,
      newTabQuiz: nextQuiz
    });
  };

  const handleUpdateQuiz = (patch: Partial<NewTabQuizSettings>, immediate = false) => {
    const nextQuiz: NewTabQuizSettings = {
      ...quizDraft,
      ...patch
    };
    setQuizDraft(nextQuiz);

    if (immediate) {
      commitQuiz(nextQuiz);
      return;
    }

    if (saveQuizTimerRef.current !== null) {
      window.clearTimeout(saveQuizTimerRef.current);
    }
    saveQuizTimerRef.current = window.setTimeout(() => {
      commitQuiz(nextQuiz);
    }, 200);
  };

  const handleThemeChange = (newTheme: ThemeMode) => {
    onUpdateSettings({
      ...settings,
      theme: newTheme
    });
  };

  const handleEmojiSelect = async (emoji: string) => {
    onUpdateSettings({
      ...settings,
      iconEmoji: emoji
    });
    await onUpdateIcon(emoji);
  };

  const handleExport = () => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      theme: settings.theme || "system",
      iconEmoji: settings.iconEmoji ?? "",
      maxTabsPerWindow: settings.maxTabsPerWindow ?? null,
      maxTabsTotal: settings.maxTabsTotal ?? null,
      singleNewTabOnly: Boolean(settings.singleNewTabOnly),
      tabLimits: settings.tabLimits || [],
      timeLimits: settings.timeLimits || [],
      allowedSchedules: settings.allowedSchedules || [],
      reminders: settings.reminders || [],
      newTabQuiz: {
        enabled: quizSettings.enabled,
        model: quizSettings.model,
        topics: quizSettings.topics
      }
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `aura-rules-${todayKey()}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    setIsError(false);
    setBackupStatus("Rules exported. Usage data and API keys were not included.");
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const imported = JSON.parse(await file.text());
      const tabLimits: TabRule[] = (Array.isArray(imported.tabLimits) ? imported.tabLimits : []).map(
        (r: Partial<TabRule>) => ({
          id: isUUID(r.id) ? (r.id as string) : createUUID(),
          name: String(r.name || "").trim() || "Imported rule",
          patterns: String(r.patterns || "").trim(),
          limit: Math.max(1, parseInt(String(r.limit || 1), 10) || 1),
          mode: r.mode === "each" ? "each" : "group",
          enabled: r.enabled !== false
        })
      );

      const timeLimits: TimeRule[] = (Array.isArray(imported.timeLimits) ? imported.timeLimits : []).map(
        (r: Partial<TimeRule>) => ({
          id: isUUID(r.id) ? (r.id as string) : createUUID(),
          name: String(r.name || "").trim() || "Imported rule",
          patterns: String(r.patterns || "").trim(),
          minutes: Math.max(1, parseInt(String(r.minutes || 30), 10) || 1),
          period: (["daily", "weekly", "monthly"].includes(String(r.period)) ? r.period : "daily") as any,
          mode: r.mode === "group" ? "group" : "each",
          enabled: r.enabled !== false
        })
      );

      const allowedSchedules: ScheduleRule[] = (
        Array.isArray(imported.allowedSchedules) ? imported.allowedSchedules : []
      ).map((r: Partial<ScheduleRule>) => ({
        id: isUUID(r.id) ? (r.id as string) : createUUID(),
        name: String(r.name || "").trim() || "Imported rule",
        patterns: String(r.patterns || "").trim(),
        days: Array.isArray(r.days) ? r.days.map(Number) : [1, 2, 3, 4, 5],
        startTime: String(r.startTime || "09:00"),
        endTime: String(r.endTime || "17:00"),
        enabled: r.enabled !== false
      }));

      const reminders: ReminderRule[] = (Array.isArray(imported.reminders) ? imported.reminders : []).map(
        (r: Partial<ReminderRule>) => ({
          id: isUUID(r.id) ? (r.id as string) : createUUID(),
          name: String(r.name || "").trim() || "Imported rule",
          patterns: String(r.patterns || "").trim(),
          intervalMinutes: Math.max(1, parseInt(String(r.intervalMinutes || 20), 10) || 1),
          breakMinutes: Math.max(1, parseInt(String(r.breakMinutes || 5), 10) || 1),
          enabled: r.enabled !== false
        })
      );

      const nextSettings: Settings = {
        ...settings,
        tabLimits,
        timeLimits,
        allowedSchedules,
        reminders
      };

      if ("maxTabsPerWindow" in imported) {
        nextSettings.maxTabsPerWindow = parseTabLimitInput(imported.maxTabsPerWindow);
      }
      if ("maxTabsTotal" in imported) {
        nextSettings.maxTabsTotal = parseTabLimitInput(imported.maxTabsTotal);
      }
      if ("singleNewTabOnly" in imported) {
        nextSettings.singleNewTabOnly = Boolean(imported.singleNewTabOnly);
      }
      if ("iconEmoji" in imported) {
        const emoji = typeof imported.iconEmoji === "string" ? imported.iconEmoji.trim() : "";
        nextSettings.iconEmoji = emoji;
        await onUpdateIcon(emoji);
      }
      if (imported.newTabQuiz && typeof imported.newTabQuiz === "object") {
        nextSettings.newTabQuiz = {
          ...quizSettings,
          enabled:
            typeof imported.newTabQuiz.enabled === "boolean"
              ? imported.newTabQuiz.enabled
              : quizSettings.enabled,
          model:
            typeof imported.newTabQuiz.model === "string" && imported.newTabQuiz.model.trim()
              ? imported.newTabQuiz.model.trim()
              : quizSettings.model,
          topics:
            typeof imported.newTabQuiz.topics === "string"
              ? imported.newTabQuiz.topics
              : quizSettings.topics
        };
      }

      onUpdateSettings(nextSettings);
      setIsError(false);
      setBackupStatus(
        `Imported: ${tabLimits.length} tab, ${timeLimits.length} time, ${allowedSchedules.length} schedule, and ${reminders.length} reminder rules.`
      );
    } catch {
      setIsError(true);
      setBackupStatus("Failed to import rules. Please verify the JSON file.");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>New Tab Quiz</h2>
            <p>Generate one multiple-choice question with Gemini on every new tab.</p>
          </div>
          <ToggleSwitch
            id="newTabQuizEnabled"
            checked={quizDraft.enabled}
            onChange={(enabled) => handleUpdateQuiz({ enabled }, true)}
            ariaLabel="Enable New Tab Quiz"
          />
        </div>

        <div className="utility-grid">
          <div>
            <label htmlFor="geminiApiKey">Gemini API key</label>
            <div className="quiz-secret-row">
              <input
                id="geminiApiKey"
                type={showApiKey ? "text" : "password"}
                placeholder="AIza..."
                autoComplete="off"
                spellCheck={false}
                value={quizDraft.geminiApiKey}
                onChange={(e) => handleUpdateQuiz({ geminiApiKey: e.target.value })}
                onBlur={() => commitQuiz(quizDraft)}
              />
              <button
                type="button"
                className="icon-button quiz-secret-toggle"
                onClick={() => setShowApiKey((prev) => !prev)}
                title={showApiKey ? "Hide API key" : "Show API key"}
                aria-label={showApiKey ? "Hide API key" : "Show API key"}
              >
                <Icon name={showApiKey ? "visibility_off" : "visibility"} />
              </button>
            </div>
            <p className="quiz-field-hint">
              Used for New Tab Quiz and Article Reading Quizzes. Stored locally in your browser only and never exported in rule backups.
            </p>
          </div>

          <label htmlFor="geminiModel">
            Gemini model
            <input
              id="geminiModel"
              type="text"
              list="geminiModelPresets"
              placeholder={DEFAULT_GEMINI_MODEL}
              spellCheck={false}
              value={quizDraft.model}
              onChange={(e) => handleUpdateQuiz({ model: e.target.value })}
              onBlur={() => commitQuiz(quizDraft)}
            />
            <datalist id="geminiModelPresets">
              {GEMINI_MODEL_PRESETS.map((preset) => (
                <option key={preset} value={preset} />
              ))}
            </datalist>
          </label>

          <div>
            <label htmlFor="quizTopics">Topics (comma-separated or one per line)</label>
            <textarea
              id="quizTopics"
              placeholder={"System Design\nTypeScript internals\nDistributed Systems\nLinux networking"}
              value={quizDraft.topics}
              onChange={(e) => handleUpdateQuiz({ topics: e.target.value })}
              onBlur={() => commitQuiz(quizDraft)}
            />
            <p className="quiz-field-hint">
              {parsedTopics.length === 0
                ? "Add at least one topic to generate questions on new tabs."
                : `${parsedTopics.length} ${parsedTopics.length === 1 ? "topic" : "topics"} active — one is chosen at random on each new tab.`}
            </p>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Settings</h2>
            <p>Theme appearance, toolbar icon, and rules backup.</p>
          </div>
        </div>

        <div className="utility-grid">
          <label>
            Appearance
            <select
              id="themeSelect"
              value={settings.theme || "system"}
              onChange={(e) => handleThemeChange(e.target.value as ThemeMode)}
              aria-label="Appearance"
            >
              <option value="system">System default</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>

          <div>
            <label style={{ marginBottom: "0.4rem" }}>Extension toolbar icon</label>
            <EmojiPicker
              currentEmoji={settings.iconEmoji || ""}
              onSelectEmoji={handleEmojiSelect}
            />
          </div>

          <div>
            <label style={{ marginBottom: "0.4rem" }}>Rules backup</label>
            <div className="rules-backup-actions">
              <button type="button" className="secondary-button" onClick={handleExport}>
                Export rules
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => fileInputRef.current?.click()}
              >
                Import rules
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                style={{ display: "none" }}
                onChange={handleImportFile}
              />
            </div>
            {backupStatus && (
              <p className={`rules-backup-status ${isError ? "error" : ""}`}>{backupStatus}</p>
            )}
          </div>
        </div>
      </section>
    </>
  );
};
