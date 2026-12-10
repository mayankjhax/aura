import React, { useState, useEffect, useCallback } from "react";
import type {
  Settings,
  UsageData,
  PathUsageData,
  FocusUsageData,
  Todo,
  Note,
  List,
  TagColors,
  ThemeMode
} from "../shared/types";
import {
  getSettings,
  saveSettings,
  getUsage,
  getPathUsage,
  getFocusUsage,
  getTodos,
  saveTodos,
  getNotes,
  saveNotes,
  getLists,
  saveLists,
  getTagColors,
  saveTagColors,
  runStorageUuidMigration,
  DEFAULT_SETTINGS
} from "../shared/storage";
import { applyThemeMode } from "../shared/theme";
import { FocusPanel } from "../components/focus/FocusPanel";
import { StatsPanel } from "../components/stats/StatsPanel";
import { RulesPanel } from "../components/rules/RulesPanel";
import { SettingsPanel } from "../components/settings/SettingsPanel";
import { Icon } from "../components/common/Icon";

type TabId = "focus" | "stats" | "rules" | "settings";

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>(() => {
    try {
      const hash = location.hash.replace("#", "") as TabId;
      if (["focus", "stats", "rules", "settings"].includes(hash)) return hash;
      const stored = localStorage.getItem("aura_active_tab") as TabId;
      if (["focus", "stats", "rules", "settings"].includes(stored)) return stored;
    } catch {}
    return "focus";
  });

  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [usage, setUsage] = useState<UsageData>({});
  const [pathUsage, setPathUsage] = useState<PathUsageData>({});
  const [focusUsage, setFocusUsage] = useState<FocusUsageData>({});
  const [todos, setTodos] = useState<Todo[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [lists, setLists] = useState<List[]>([]);
  const [tagColors, setTagColors] = useState<TagColors>({});
  const [resolvedTheme, setResolvedTheme] = useState<"dark" | "light">("light");
  const [articleQuizBusy, setArticleQuizBusy] = useState(false);
  const [articleQuizStatus, setArticleQuizStatus] = useState<{
    text: string;
    isError: boolean;
    needsApiKey?: boolean;
  } | null>(null);

  // Load data and run UUID migration on start
  const loadData = useCallback(async () => {
    await runStorageUuidMigration();

    const [
      loadedSettings,
      loadedUsage,
      loadedPathUsage,
      loadedFocusUsage,
      loadedTodos,
      loadedNotes,
      loadedLists,
      loadedTagColors
    ] = await Promise.all([
      getSettings(),
      getUsage(),
      getPathUsage(),
      getFocusUsage(),
      getTodos(),
      getNotes(),
      getLists(),
      getTagColors()
    ]);

    setSettings(loadedSettings);
    setUsage(loadedUsage);
    setPathUsage(loadedPathUsage);
    setFocusUsage(loadedFocusUsage);
    setTodos(loadedTodos);
    setNotes(loadedNotes);
    setLists(loadedLists);
    setTagColors(loadedTagColors);

    applyThemeMode(loadedSettings.theme || "system");
  }, []);

  useEffect(() => {
    loadData();

    const cleanups: Array<() => void> = [];

    // Listen for storage changes from background or other tabs
    if (typeof chrome !== "undefined" && chrome.storage?.onChanged) {
      const listener = () => {
        loadData();
      };
      chrome.storage.onChanged.addListener(listener);
      cleanups.push(() => chrome.storage.onChanged.removeListener(listener));
    }

    // Allow other extension pages (like New Tab) to switch the active sidebar tab
    if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
      const msgListener = (message: { type?: string; tab?: TabId }) => {
        if (
          message?.type === "AURA_SWITCH_PANEL_TAB" &&
          message.tab &&
          ["focus", "stats", "rules", "settings"].includes(message.tab)
        ) {
          setActiveTab(message.tab);
          try {
            localStorage.setItem("aura_active_tab", message.tab);
            history.replaceState(null, "", `#${message.tab}`);
          } catch {}
        }
      };
      chrome.runtime.onMessage.addListener(msgListener);
      cleanups.push(() => chrome.runtime.onMessage.removeListener(msgListener));
    }

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [loadData]);

  // Theme resolution tracking
  useEffect(() => {
    const updateTheme = () => {
      const pref = settings.theme || "system";
      const isDark =
        pref === "dark" ||
        (pref === "system" &&
          typeof matchMedia !== "undefined" &&
          matchMedia("(prefers-color-scheme: dark)").matches);
      setResolvedTheme(isDark ? "dark" : "light");
      applyThemeMode(pref);
    };

    updateTheme();

    if (typeof matchMedia !== "undefined") {
      const media = matchMedia("(prefers-color-scheme: dark)");
      media.addEventListener("change", updateTheme);
      return () => media.removeEventListener("change", updateTheme);
    }
  }, [settings.theme]);

  const handleTabChange = (tabId: TabId) => {
    setActiveTab(tabId);
    try {
      localStorage.setItem("aura_active_tab", tabId);
      history.replaceState(null, "", `#${tabId}`);
    } catch {}
  };

  const handleUpdateSettings = async (nextSettings: Settings) => {
    setSettings(nextSettings);
    await saveSettings(nextSettings);
    if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ type: "FOCUS_GUARD_ENFORCE" }).catch(() => {});
    }
  };

  const handleUpdateFocusMode = async (nextFocusMode: Settings["focusMode"]) => {
    const nextSettings = { ...settings, focusMode: nextFocusMode };
    setSettings(nextSettings);
    await saveSettings(nextSettings);
    if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ type: "FOCUS_GUARD_ENFORCE" }).catch(() => {});
    }
  };

  const handleFlushFocus = async () => {
    if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
      await chrome.runtime.sendMessage({ type: "FOCUS_GUARD_FOCUS_FLUSH" }).catch(() => {});
      const nextFocusUsage = await getFocusUsage();
      setFocusUsage(nextFocusUsage);
    }
  };

  const handleUpdateTodos = async (nextTodos: Todo[]) => {
    setTodos(nextTodos);
    await saveTodos(nextTodos);
  };

  const handleUpdateNotes = async (nextNotes: Note[]) => {
    setNotes(nextNotes);
    await saveNotes(nextNotes);
  };

  const handleUpdateLists = async (nextLists: List[]) => {
    setLists(nextLists);
    await saveLists(nextLists);
  };

  const handleUpdateTagColors = async (nextTagColors: TagColors) => {
    setTagColors(nextTagColors);
    await saveTagColors(nextTagColors);
  };

  const handleUpdateIcon = async (emoji: string) => {
    if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
      await chrome.runtime.sendMessage({ type: "FOCUS_GUARD_UPDATE_ICON", emoji }).catch(() => {});
    }
  };

  useEffect(() => {
    if (!articleQuizStatus || articleQuizStatus.isError) return;
    const timer = window.setTimeout(() => setArticleQuizStatus(null), 3500);
    return () => window.clearTimeout(timer);
  }, [articleQuizStatus]);

  const handleStartArticleQuiz = async () => {
    if (articleQuizBusy) return;

    if (!settings.newTabQuiz?.geminiApiKey?.trim()) {
      setArticleQuizStatus({
        text: "Add your Gemini API key in Settings first.",
        isError: true,
        needsApiKey: true
      });
      return;
    }

    if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
      setArticleQuizStatus({
        text: "Available when running inside the Aura extension.",
        isError: true
      });
      return;
    }

    setArticleQuizBusy(true);
    setArticleQuizStatus(null);
    try {
      const response = (await chrome.runtime.sendMessage({
        type: "AURA_TRIGGER_ARTICLE_QUIZ_ACTIVE_TAB"
      })) as { ok?: boolean; error?: string } | undefined;

      if (response?.ok) {
        setArticleQuizStatus({
          text: "Quiz started on the current page.",
          isError: false
        });
      } else {
        setArticleQuizStatus({
          text: response?.error || "Could not start article quiz on this tab.",
          isError: true
        });
      }
    } catch {
      setArticleQuizStatus({
        text: "Could not reach the active tab. Try refreshing the page.",
        isError: true
      });
    } finally {
      setArticleQuizBusy(false);
    }
  };

  return (
    <div className="app-layout">
      <div className="sticky-tabs-container">
        <nav className="tab-nav" aria-label="Aura navigation">
          <button
            type="button"
            id="tabBtnFocus"
            className={`tab-btn ${activeTab === "focus" ? "active" : ""}`}
            onClick={() => handleTabChange("focus")}
            role="tab"
            aria-selected={activeTab === "focus"}
          >
            <Icon name="center_focus_strong" className="tab-btn-icon" />
            <span>Focus</span>
          </button>
          <button
            type="button"
            id="tabBtnStats"
            className={`tab-btn ${activeTab === "stats" ? "active" : ""}`}
            onClick={() => handleTabChange("stats")}
            role="tab"
            aria-selected={activeTab === "stats"}
          >
            <Icon name="insights" className="tab-btn-icon" />
            <span>Stats</span>
          </button>
          <button
            type="button"
            id="tabBtnRules"
            className={`tab-btn ${activeTab === "rules" ? "active" : ""}`}
            onClick={() => handleTabChange("rules")}
            role="tab"
            aria-selected={activeTab === "rules"}
          >
            <Icon name="tune" className="tab-btn-icon" />
            <span>Rules</span>
          </button>
          <button
            type="button"
            id="tabBtnSettings"
            className={`tab-btn ${activeTab === "settings" ? "active" : ""}`}
            onClick={() => handleTabChange("settings")}
            role="tab"
            aria-selected={activeTab === "settings"}
          >
            <Icon name="settings" className="tab-btn-icon" />
            <span>Settings</span>
          </button>
        </nav>
      </div>

      <main>
        {activeTab === "focus" && (
          <>
            <section className="article-quiz-bar" aria-label="Article reading quiz">
              <div className="article-quiz-bar-row">
                <div className="article-quiz-bar-info">
                  <Icon name="quiz" className="article-quiz-bar-icon" />
                  <div className="article-quiz-bar-copy">
                    <strong>Article quiz</strong>
                    <span>Pre-read prompts &amp; popup quiz</span>
                  </div>
                </div>
                <button
                  type="button"
                  id="startArticleQuizBtn"
                  className="article-quiz-trigger-btn"
                  onClick={handleStartArticleQuiz}
                  disabled={articleQuizBusy}
                >
                  {articleQuizBusy ? "Starting…" : "Quiz this page"}
                </button>
              </div>
              {articleQuizStatus && (
                <div className={`article-quiz-status ${articleQuizStatus.isError ? "error" : ""}`}>
                  <span>{articleQuizStatus.text}</span>
                  {articleQuizStatus.needsApiKey && (
                    <button
                      type="button"
                      className="secondary-button article-quiz-settings-btn"
                      onClick={() => {
                        setArticleQuizStatus(null);
                        handleTabChange("settings");
                      }}
                    >
                      Open Settings
                    </button>
                  )}
                </div>
              )}
            </section>

            <FocusPanel
              focusMode={settings.focusMode}
              focusUsage={focusUsage}
              theme={resolvedTheme}
              todos={todos}
              notes={notes}
              lists={lists}
              tagColors={tagColors}
              onUpdateFocusMode={handleUpdateFocusMode}
              onUpdateTodos={handleUpdateTodos}
              onUpdateNotes={handleUpdateNotes}
              onUpdateLists={handleUpdateLists}
              onUpdateTagColors={handleUpdateTagColors}
              onFlushFocus={handleFlushFocus}
            />
          </>
        )}

        {activeTab === "stats" && (
          <StatsPanel usage={usage} pathUsage={pathUsage} theme={resolvedTheme} />
        )}

        {activeTab === "rules" && (
          <RulesPanel settings={settings} onUpdateSettings={handleUpdateSettings} />
        )}

        {activeTab === "settings" && (
          <SettingsPanel
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            onUpdateIcon={handleUpdateIcon}
          />
        )}
      </main>
    </div>
  );
};
