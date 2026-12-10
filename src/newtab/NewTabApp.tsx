import React, { useCallback, useEffect, useRef, useState } from "react";
import type { NewTabQuizSettings, Settings } from "../shared/types";
import { DEFAULT_SETTINGS, getSettings } from "../shared/storage";
import { applyThemeMode } from "../shared/theme";
import {
  DEFAULT_GEMINI_MODEL,
  type ChatMessage,
  type GeneratedQuestion,
  askGeminiChat,
  generateQuestionWithGemini,
  parseQuizTopics,
  pickRandomTopic
} from "../shared/quiz";
import { createUUID } from "../shared/uuid";
import { Icon } from "../components/common/Icon";
import { RichMarkdown } from "../components/common/RichMarkdown";
import { useSciFiLoadingStream, useSciFiTypewriter } from "./useSciFiTypewriter";
import { NotepadPanel } from "./NotepadPanel";

type ViewState =
  | "initializing"
  | "disabled"
  | "unconfigured"
  | "standby"
  | "loading"
  | "ready"
  | "error";

const OPTION_KEYS = ["01.", "02.", "03.", "04."] as const;
const STANDBY_SECONDS = 5;

function checkTabIsForeground(): Promise<boolean> {
  if (typeof document !== "undefined") {
    if (document.visibilityState !== "visible" || !document.hasFocus()) {
      return Promise.resolve(false);
    }
  }

  if (typeof chrome === "undefined" || !chrome.tabs?.getCurrent) {
    return Promise.resolve(
      typeof document === "undefined"
        ? true
        : document.visibilityState === "visible" && document.hasFocus()
    );
  }

  return new Promise<boolean>((resolve) => {
    try {
      chrome.tabs.getCurrent((tab) => {
        if (chrome.runtime?.lastError || !tab) {
          resolve(
            typeof document === "undefined"
              ? true
              : document.visibilityState === "visible" && document.hasFocus()
          );
          return;
        }
        if (!tab.active) {
          resolve(false);
          return;
        }
        if (tab.windowId == null || !chrome.windows?.get) {
          resolve(typeof document === "undefined" ? true : document.hasFocus());
          return;
        }
        chrome.windows.get(tab.windowId, (win) => {
          if (chrome.runtime?.lastError || !win) {
            resolve(false);
            return;
          }
          resolve(
            Boolean(win.focused) &&
              (typeof document === "undefined" ? true : document.hasFocus())
          );
        });
      });
    } catch {
      resolve(false);
    }
  });
}

const BlockCursor: React.FC = () => (
  <span className="scifi-block-cursor" aria-hidden="true">
    █
  </span>
);

interface TopicControlProps {
  currentTopic: string;
  pinnedTopic: string | null;
  topics: string[];
  onPinTopic: (topic: string | null) => void;
  onOpenChange?: (open: boolean) => void;
}

const TopicControl: React.FC<TopicControlProps> = ({
  currentTopic,
  pinnedTopic,
  topics,
  onPinTopic,
  onOpenChange
}) => {
  const [open, setOpen] = useState(false);
  const [customTopicInput, setCustomTopicInput] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    onOpenChange?.(open);
    return () => {
      onOpenChange?.(false);
    };
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) {
      setCustomTopicInput("");
      return;
    }

    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  if (!currentTopic && topics.length === 0) return null;

  const isCurrentPinned = Boolean(pinnedTopic && pinnedTopic === currentTopic);
  const hasOtherPinned = Boolean(pinnedTopic && pinnedTopic !== currentTopic);
  const isCustomPinned = Boolean(pinnedTopic && !topics.includes(pinnedTopic));

  const handleTogglePinCurrent = () => {
    if (!currentTopic) return;
    if (isCurrentPinned) {
      onPinTopic(null);
    } else {
      onPinTopic(currentTopic);
    }
  };

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customTopicInput.trim();
    if (!trimmed) return;
    const matchedConfigured = topics.find(
      (topic) => topic.toLowerCase() === trimmed.toLowerCase()
    );
    onPinTopic(matchedConfigured ?? trimmed);
    setCustomTopicInput("");
    setOpen(false);
  };

  return (
    <div className="newtab-topic-control" ref={containerRef}>
      <div className={`newtab-topic-chip ${pinnedTopic ? "is-pinned" : ""}`.trim()}>
        <button
          type="button"
          className="newtab-topic-btn"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          aria-haspopup="listbox"
          title="Choose, pin, or enter a custom topic for upcoming questions"
        >
          <span className="newtab-topic-label">{currentTopic || pinnedTopic}</span>
          {hasOtherPinned && (
            <span className="newtab-topic-next">next: {pinnedTopic}</span>
          )}
          <Icon name="expand_more" className={`newtab-topic-chevron ${open ? "is-open" : ""}`} />
        </button>

        {currentTopic && (
          <button
            type="button"
            className={`newtab-topic-pin-btn ${isCurrentPinned ? "is-active" : ""}`.trim()}
            onClick={handleTogglePinCurrent}
            title={
              isCurrentPinned
                ? "Unpin current topic (return to random topics)"
                : `Pin "${currentTopic}" for next questions`
            }
            aria-label={
              isCurrentPinned
                ? `Unpin ${currentTopic}`
                : `Pin ${currentTopic} for next questions`
            }
          >
            <Icon name="push_pin" fill={isCurrentPinned} className="newtab-topic-pin-icon" />
          </button>
        )}
      </div>

      {open && (
        <div className="newtab-topic-menu">
          <div className="newtab-topic-menu-heading">NEXT QUESTION TOPIC</div>

          <div
            className="newtab-topic-menu-list"
            role="listbox"
            aria-label="Pin topic for next questions"
          >
            {topics.length > 0 && (
              <button
                type="button"
                role="option"
                aria-selected={pinnedTopic === null}
                className={`newtab-topic-menu-item ${pinnedTopic === null ? "is-selected" : ""}`.trim()}
                onClick={() => {
                  onPinTopic(null);
                  setOpen(false);
                }}
              >
                <span className="newtab-topic-menu-item-text">Random (all topics)</span>
                {pinnedTopic === null && <Icon name="check" className="newtab-topic-menu-icon" />}
              </button>
            )}

            {isCustomPinned && pinnedTopic && (
              <button
                type="button"
                role="option"
                aria-selected={true}
                className="newtab-topic-menu-item is-selected"
                onClick={() => {
                  setOpen(false);
                }}
              >
                <span className="newtab-topic-menu-item-label">
                  <span className="newtab-topic-menu-item-text">{pinnedTopic}</span>
                  <span className="newtab-topic-custom-badge">custom</span>
                </span>
                <Icon name="push_pin" fill className="newtab-topic-menu-icon" />
              </button>
            )}

            {topics.map((topic) => {
              const selected = pinnedTopic === topic;
              return (
                <button
                  key={topic}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`newtab-topic-menu-item ${selected ? "is-selected" : ""}`.trim()}
                  onClick={() => {
                    onPinTopic(topic);
                    setOpen(false);
                  }}
                >
                  <span className="newtab-topic-menu-item-text">{topic}</span>
                  {selected && (
                    <Icon name="push_pin" fill className="newtab-topic-menu-icon" />
                  )}
                </button>
              );
            })}
          </div>

          <div className="newtab-topic-menu-divider" role="separator" />

          <form className="newtab-topic-custom-form" onSubmit={handleCustomSubmit}>
            <input
              type="text"
              className="newtab-topic-custom-input"
              placeholder="Custom topic..."
              aria-label="Custom topic for this tab"
              value={customTopicInput}
              onChange={(e) => setCustomTopicInput(e.target.value)}
              maxLength={120}
            />
            <button
              type="submit"
              className="newtab-topic-custom-submit"
              disabled={!customTopicInput.trim()}
              title="Use custom topic for this tab"
              aria-label="Use custom topic"
            >
              <Icon name="check" className="newtab-topic-menu-icon" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

interface OptionRowProps {
  index: number;
  text: string;
  active: boolean;
  delayMs: number;
  instant: boolean;
  isWrong: boolean;
  isCorrect: boolean;
  solved: boolean;
  onSelect: (index: number) => void;
}

const OptionRow: React.FC<OptionRowProps> = ({
  index,
  text,
  active,
  delayMs,
  instant,
  isWrong,
  isCorrect,
  solved,
  onSelect
}) => {
  const { displayText, isTyping } = useSciFiTypewriter({
    text,
    active: active && Boolean(text),
    charsPerSecond: 85,
    delayMs,
    scrambleTail: 2,
    instant
  });

  const isDisabled = solved || isWrong;
  const isMuted = solved && !isCorrect && !isWrong;
  const stateClass = [
    isCorrect ? "is-correct" : "",
    isWrong ? "is-wrong" : "",
    isMuted ? "is-muted" : ""
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      type="button"
      className={`newtab-option ${stateClass}`.trim()}
      disabled={isDisabled}
      onClick={() => onSelect(index)}
      aria-label={`Option ${index + 1}: ${text}`}
    >
      <span className="newtab-option-index" aria-hidden="true">
        {OPTION_KEYS[index]}
      </span>
      <span className="newtab-option-text">
        {displayText ? <RichMarkdown inline>{displayText}</RichMarkdown> : "\u00A0"}
        {isTyping && <BlockCursor />}
      </span>
      <span className="newtab-option-status" aria-hidden="true">
        {isWrong && <Icon name="close" />}
        {isCorrect && <Icon name="check" />}
      </span>
    </button>
  );
};

interface ExplanationBoxProps {
  explanation: string;
}

const ExplanationBox: React.FC<ExplanationBoxProps> = ({ explanation }) => {
  const { displayText, isTyping } = useSciFiTypewriter({
    text: explanation,
    active: Boolean(explanation),
    charsPerSecond: 90,
    delayMs: 60,
    scrambleTail: 2
  });

  return (
    <div className="newtab-explanation" role="status" aria-live="polite">
      <div className="newtab-explanation-header">
        <Icon name="check_circle" className="newtab-explanation-icon" />
        <span>VERIFIED // EXPLANATION</span>
      </div>
      <div className={`newtab-explanation-body ${isTyping ? "is-typing" : ""}`.trim()}>
        {displayText ? <RichMarkdown>{displayText}</RichMarkdown> : null}
        {isTyping && <BlockCursor />}
      </div>
    </div>
  );
};

interface ChatAssistantMessageProps {
  text: string;
  animate: boolean;
}

const ChatAssistantMessage: React.FC<ChatAssistantMessageProps> = ({ text, animate }) => {
  const { displayText, isTyping } = useSciFiTypewriter({
    text,
    active: Boolean(text),
    charsPerSecond: 140,
    delayMs: 0,
    scrambleTail: 0,
    instant: !animate
  });

  return (
    <div className={`newtab-chat-answer ${isTyping ? "is-typing" : ""}`.trim()}>
      {displayText ? <RichMarkdown>{displayText}</RichMarkdown> : null}
      {isTyping && <BlockCursor />}
    </div>
  );
};

export const NewTabApp: React.FC = () => {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [viewState, setViewState] = useState<ViewState>("initializing");
  const [activeTopic, setActiveTopic] = useState<string>("");
  const [pinnedTopic, setPinnedTopic] = useState<string | null>(null);
  const [standbySecondsLeft, setStandbySecondsLeft] = useState<number>(STANDBY_SECONDS);
  const [standbyPaused, setStandbyPaused] = useState<boolean>(false);
  const [standbyManualPaused, setStandbyManualPaused] = useState<boolean>(false);
  const [question, setQuestion] = useState<GeneratedQuestion | null>(null);
  const [wrongIndices, setWrongIndices] = useState<number[]>([]);
  const [solved, setSolved] = useState<boolean>(false);
  const [skipAnimation, setSkipAnimation] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>("");

  // Inline doubt / query chat state (ephemeral, stays in same view)
  const [chatInput, setChatInput] = useState<string>("");
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatLoading, setChatLoading] = useState<boolean>(false);
  const [chatError, setChatError] = useState<string>("");
  const [latestAssistantId, setLatestAssistantId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const chatMessagesEndRef = useRef<HTMLDivElement | null>(null);
  const currentWindowIdRef = useRef<number | null>(null);
  const viewStateRef = useRef<ViewState>("initializing");
  const pinnedTopicRef = useRef<string | null>(null);
  const pinnedTopicIsCustomRef = useRef<boolean>(false);
  const topicMenuOpenRef = useRef<boolean>(false);
  const activeTopicRef = useRef<string>("");
  const settingsRef = useRef<Settings>(DEFAULT_SETTINGS);
  const quizConfigSigRef = useRef<string>("");

  viewStateRef.current = viewState;
  pinnedTopicRef.current = pinnedTopic;
  activeTopicRef.current = activeTopic;
  settingsRef.current = settings;

  // Cache current windowId on mount so chrome.sidePanel.open() can run synchronously in a user gesture
  useEffect(() => {
    if (typeof chrome === "undefined") return;
    chrome.tabs?.getCurrent?.((tab) => {
      if (tab?.windowId != null) {
        currentWindowIdRef.current = tab.windowId;
      }
    });
    chrome.windows?.getCurrent?.((win) => {
      if (win?.id != null) {
        currentWindowIdRef.current = win.id;
      }
    });
  }, []);

  const openSettings = useCallback(() => {
    try {
      localStorage.setItem("aura_active_tab", "settings");
    } catch {}

    if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
      chrome.runtime
        .sendMessage({ type: "AURA_SWITCH_PANEL_TAB", tab: "settings" })
        .catch(() => {});
    }

    if (
      typeof chrome !== "undefined" &&
      chrome.sidePanel?.open &&
      currentWindowIdRef.current != null
    ) {
      chrome.sidePanel
        .open({ windowId: currentWindowIdRef.current })
        .catch(() => {
          chrome.runtime?.openOptionsPage?.();
        });
      return;
    }

    try {
      if (typeof chrome !== "undefined" && chrome.runtime?.openOptionsPage) {
        chrome.runtime.openOptionsPage();
        return;
      }
    } catch {}
    window.open("options.html#settings", "_blank", "noopener,noreferrer");
  }, []);

  const resolveTopicForGeneration = useCallback(
    (topics: string[], explicitTopic?: string): string => {
      const trimmedExplicit = explicitTopic?.trim();
      if (trimmedExplicit) {
        return trimmedExplicit;
      }
      const trimmedPinned = pinnedTopicRef.current?.trim();
      if (trimmedPinned) {
        return trimmedPinned;
      }
      return topics.length > 0 ? pickRandomTopic(topics) : "";
    },
    []
  );

  const fetchNewQuestion = useCallback(
    async (quiz: NewTabQuizSettings, explicitTopic?: string) => {
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }

      if (!quiz.enabled) {
        setQuestion(null);
        setErrorMessage("");
        setViewState("disabled");
        return;
      }

      const topics = parseQuizTopics(quiz.topics);
      const chosenTopic = resolveTopicForGeneration(topics, explicitTopic);
      if (!quiz.geminiApiKey.trim() || !chosenTopic) {
        setQuestion(null);
        setErrorMessage("");
        setViewState("unconfigured");
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;

      setActiveTopic(chosenTopic);
      setStandbyManualPaused(false);
      setQuestion(null);
      setWrongIndices([]);
      setSolved(false);
      setSkipAnimation(false);
      setErrorMessage("");
      setViewState("loading");

      try {
        const generated = await generateQuestionWithGemini({
          apiKey: quiz.geminiApiKey,
          model: quiz.model || DEFAULT_GEMINI_MODEL,
          topic: chosenTopic,
          signal: controller.signal
        });

        if (controller.signal.aborted) return;

        setQuestion(generated);
        setViewState("ready");
      } catch (err) {
        if (controller.signal.aborted) return;
        const msg =
          err instanceof Error ? err.message : "Failed to generate question. Please try again.";
        setErrorMessage(msg);
        setViewState("error");
      }
    },
    [resolveTopicForGeneration]
  );

  const enterStandbyOrConfigure = useCallback(
    (quiz: NewTabQuizSettings) => {
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }

      if (!quiz.enabled) {
        setQuestion(null);
        setErrorMessage("");
        setViewState("disabled");
        return;
      }

      const topics = parseQuizTopics(quiz.topics);
      const initialTopic = resolveTopicForGeneration(topics);
      if (!quiz.geminiApiKey.trim() || !initialTopic) {
        setQuestion(null);
        setErrorMessage("");
        setViewState("unconfigured");
        return;
      }

      setActiveTopic(initialTopic);
      setQuestion(null);
      setWrongIndices([]);
      setSolved(false);
      setErrorMessage("");
      setStandbySecondsLeft(STANDBY_SECONDS);
      setStandbyManualPaused(false);
      setViewState("standby");
    },
    [resolveTopicForGeneration]
  );

  useEffect(() => {
    let mounted = true;

    const loadInitial = async () => {
      const loaded = await getSettings();
      if (!mounted) return;
      setSettings(loaded);
      applyThemeMode(loaded.theme || "system");

      const quiz = loaded.newTabQuiz;
      quizConfigSigRef.current = JSON.stringify(quiz);
      enterStandbyOrConfigure(quiz);
    };

    loadInitial();

    const handleStorageChange = async () => {
      const loaded = await getSettings();
      if (!mounted) return;
      setSettings(loaded);
      applyThemeMode(loaded.theme || "system");

      // Clear pinned topic if it was a configured topic removed from Settings
      const updatedTopics = parseQuizTopics(loaded.newTabQuiz.topics);
      if (pinnedTopicRef.current) {
        if (updatedTopics.includes(pinnedTopicRef.current)) {
          pinnedTopicIsCustomRef.current = false;
        } else if (!pinnedTopicIsCustomRef.current) {
          setPinnedTopic(null);
        }
      }

      const nextSig = JSON.stringify(loaded.newTabQuiz);
      const quizChanged = nextSig !== quizConfigSigRef.current;
      quizConfigSigRef.current = nextSig;

      if (!quizChanged) return;

      if (!loaded.newTabQuiz.enabled) {
        enterStandbyOrConfigure(loaded.newTabQuiz);
      } else if (
        viewStateRef.current === "disabled" ||
        viewStateRef.current === "unconfigured" ||
        viewStateRef.current === "error"
      ) {
        fetchNewQuestion(loaded.newTabQuiz);
      }
    };

    if (typeof chrome !== "undefined" && chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener(handleStorageChange);
    }

    return () => {
      mounted = false;
      if (abortRef.current) {
        abortRef.current.abort();
      }
      if (chatAbortRef.current) {
        chatAbortRef.current.abort();
      }
      if (typeof chrome !== "undefined" && chrome.storage?.onChanged) {
        chrome.storage.onChanged.removeListener(handleStorageChange);
      }
    };
  }, [enterStandbyOrConfigure, fetchNewQuestion]);

  // Standby countdown before first Gemini call on new tab open:
  // - Stays paused whenever the URL bar has focus (!document.hasFocus()),
  //   whenever another tab/window/app is active, or when manually paused.
  // - Resets to 5s on pause and starts a fresh 5s countdown once page has focus.
  useEffect(() => {
    if (viewState !== "standby") return;

    if (standbyManualPaused) {
      setStandbySecondsLeft(STANDBY_SECONDS);
      setStandbyPaused(true);
      return;
    }

    let cancelled = false;
    let isForeground = false;
    let secondsLeft = STANDBY_SECONDS;
    let timerId: number | null = null;

    const clearTimer = () => {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
    };

    const stopAndReset = () => {
      clearTimer();
      isForeground = false;
      secondsLeft = STANDBY_SECONDS;
      setStandbySecondsLeft(STANDBY_SECONDS);
      setStandbyPaused(true);
    };

    const startFreshCountdown = () => {
      clearTimer();
      isForeground = true;
      secondsLeft = STANDBY_SECONDS;
      setStandbySecondsLeft(STANDBY_SECONDS);
      setStandbyPaused(false);

      timerId = window.setInterval(async () => {
        if (topicMenuOpenRef.current) return;
        const stillForeground = await checkTabIsForeground();
        if (cancelled || topicMenuOpenRef.current) return;

        if (!stillForeground) {
          stopAndReset();
          return;
        }

        secondsLeft -= 1;
        if (secondsLeft <= 0) {
          clearTimer();
          if (viewStateRef.current === "standby") {
            setStandbySecondsLeft(0);
            fetchNewQuestion(settingsRef.current.newTabQuiz, activeTopicRef.current);
          }
          return;
        }

        setStandbySecondsLeft(secondsLeft);
      }, 1000);
    };

    const syncForegroundState = async () => {
      const fg = await checkTabIsForeground();
      if (cancelled) return;

      if (fg) {
        if (!isForeground) {
          startFreshCountdown();
        }
      } else {
        stopAndReset();
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") {
        stopAndReset();
      } else {
        void syncForegroundState();
      }
    };

    const handleWindowBlur = () => {
      stopAndReset();
    };

    const handleChromeFocusOrTabChange = () => {
      void syncForegroundState();
    };

    void syncForegroundState();

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("blur", handleWindowBlur);
    window.addEventListener("focus", handleChromeFocusOrTabChange);

    if (typeof chrome !== "undefined") {
      chrome.windows?.onFocusChanged?.addListener(handleChromeFocusOrTabChange);
      chrome.tabs?.onActivated?.addListener(handleChromeFocusOrTabChange);
    }

    return () => {
      cancelled = true;
      clearTimer();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("blur", handleWindowBlur);
      window.removeEventListener("focus", handleChromeFocusOrTabChange);
      if (typeof chrome !== "undefined") {
        chrome.windows?.onFocusChanged?.removeListener(handleChromeFocusOrTabChange);
        chrome.tabs?.onActivated?.removeListener(handleChromeFocusOrTabChange);
      }
    };
  }, [viewState, standbyManualPaused, fetchNewQuestion]);

  // Keep system theme preference synced live
  useEffect(() => {
    if (typeof matchMedia === "undefined") return;
    const media = matchMedia("(prefers-color-scheme: dark)");
    const listener = () => applyThemeMode(settings.theme || "system");
    media.addEventListener("change", listener);
    return () => media.removeEventListener("change", listener);
  }, [settings.theme]);

  // Scroll chat thread into view when new messages arrive
  useEffect(() => {
    if (chatMessages.length > 0 || chatLoading) {
      chatMessagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [chatMessages, chatLoading]);

  const handleTopicMenuOpenChange = useCallback((isOpen: boolean) => {
    topicMenuOpenRef.current = isOpen;
  }, []);

  const handlePinTopic = useCallback((topic: string | null) => {
    const trimmed = topic?.trim() || null;
    const configuredTopics = parseQuizTopics(settingsRef.current.newTabQuiz.topics);
    pinnedTopicIsCustomRef.current = Boolean(trimmed && !configuredTopics.includes(trimmed));
    setPinnedTopic(trimmed);

    if (viewStateRef.current === "standby") {
      if (trimmed) {
        setActiveTopic(trimmed);
      } else if (
        configuredTopics.length > 0 &&
        !configuredTopics.includes(activeTopicRef.current)
      ) {
        setActiveTopic(pickRandomTopic(configuredTopics));
      }
    }
  }, []);

  const handleSelectOption = useCallback(
    (index: number) => {
      if (!question || solved) return;
      if (wrongIndices.includes(index)) return;

      setSkipAnimation(true);

      if (index === question.correctIndex) {
        setSolved(true);
      } else {
        setWrongIndices((prev) => (prev.includes(index) ? prev : [...prev, index]));
      }
    },
    [question, solved, wrongIndices]
  );

  const handleChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed || chatLoading) return;

    if (chatAbortRef.current) {
      chatAbortRef.current.abort();
    }
    const controller = new AbortController();
    chatAbortRef.current = controller;

    const userMsg: ChatMessage = {
      id: createUUID(),
      role: "user",
      text: trimmed
    };

    const prevHistory = chatMessages;
    setChatMessages((prev) => [...prev, userMsg]);
    setChatInput("");
    setChatError("");
    setChatLoading(true);

    try {
      const replyText = await askGeminiChat({
        apiKey: settings.newTabQuiz.geminiApiKey,
        model: settings.newTabQuiz.model || DEFAULT_GEMINI_MODEL,
        history: prevHistory,
        prompt: trimmed,
        quizContext: question
          ? {
              topic: question.topic,
              question: question.question,
              options: question.options,
              solved,
              explanation: solved ? question.explanation : undefined
            }
          : null,
        signal: controller.signal
      });

      if (controller.signal.aborted) return;

      const assistantId = createUUID();
      const assistantMsg: ChatMessage = {
        id: assistantId,
        role: "assistant",
        text: replyText
      };
      setLatestAssistantId(assistantId);
      setChatMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      if (controller.signal.aborted) return;
      const msg = err instanceof Error ? err.message : "Could not get a response from Gemini.";
      setChatError(msg);
    } finally {
      if (!controller.signal.aborted) {
        setChatLoading(false);
      }
    }
  };

  const handleClearChat = () => {
    if (chatAbortRef.current) {
      chatAbortRef.current.abort();
      chatAbortRef.current = null;
    }
    setChatMessages([]);
    setChatError("");
    setChatLoading(false);
    setLatestAssistantId(null);
  };

  // Passive keyboard shortcuts (only when user focuses the page; never steals omnibox focus)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;

      if (viewState === "ready" && !solved) {
        const digit = parseInt(e.key, 10);
        if (digit >= 1 && digit <= 4) {
          e.preventDefault();
          handleSelectOption(digit - 1);
        }
      } else if (
        (viewState === "ready" && solved && (e.key === "Enter" || e.key.toLowerCase() === "n")) ||
        (viewState === "error" && e.key === "Enter") ||
        (viewState === "standby" && e.key === "Enter")
      ) {
        e.preventDefault();
        fetchNewQuestion(
          settings.newTabQuiz,
          viewState === "standby" ? activeTopicRef.current : undefined
        );
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [viewState, solved, handleSelectOption, fetchNewQuestion, settings.newTabQuiz]);

  const loadingStream = useSciFiLoadingStream(viewState === "loading", activeTopic);

  const questionTyping = useSciFiTypewriter({
    text: question?.question || "",
    active: viewState === "ready" && Boolean(question?.question),
    charsPerSecond: 50,
    delayMs: 0,
    scrambleTail: 2,
    instant: skipAnimation
  });

  const optionsActive = viewState === "ready" && (questionTyping.isDone || skipAnimation);

  const allTopics = parseQuizTopics(settings.newTabQuiz.topics);
  const hasApiKey = Boolean(settings.newTabQuiz.geminiApiKey.trim());
  const missingKey = !hasApiKey;
  const missingTopics = allTopics.length === 0;

  if (viewState === "initializing") {
    return <div className="newtab-shell" />;
  }

  if (viewState === "disabled") {
    return (
      <div className="newtab-shell newtab-shell-minimal">
        <div className="newtab-topbar">
          <button
            type="button"
            className="icon-button newtab-action-btn"
            onClick={openSettings}
            title="Aura Settings"
            aria-label="Open Aura Settings"
          >
            <Icon name="settings" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="newtab-shell">
      <header className="newtab-topbar">
        <div className="newtab-brand">
          <span className="newtab-brand-dot" aria-hidden="true" />
          <span>AURA</span>
        </div>

        <div className="newtab-topbar-actions">
          {(viewState === "ready" ||
            viewState === "error" ||
            viewState === "loading" ||
            viewState === "standby") && (
            <button
              type="button"
              className="icon-button newtab-action-btn"
              onClick={() => fetchNewQuestion(settings.newTabQuiz)}
              title="Generate another question"
              aria-label="Generate another question"
            >
              <Icon name="refresh" className={viewState === "loading" ? "scifi-spin" : ""} />
            </button>
          )}
          <button
            type="button"
            className="icon-button newtab-action-btn"
            onClick={openSettings}
            title="Aura Settings"
            aria-label="Open Aura Settings"
          >
            <Icon name="settings" />
          </button>
        </div>
      </header>

      <main className="newtab-main">
        <div className="newtab-workspace">
          <NotepadPanel />

          <div className="newtab-stack">
            {viewState === "unconfigured" && (
              <section className="newtab-card newtab-setup-card">
                <div className="newtab-meta-row">
                  <span className="newtab-status-pill">
                    <span className="scifi-pulse-dot idle" aria-hidden="true" />
                    SETUP REQUIRED
                  </span>
                </div>
                <h1 className="newtab-setup-title">Configure your New Tab quiz</h1>
                <p className="newtab-setup-copy">
                  {missingKey && missingTopics
                    ? "Add your Google Gemini API key and at least one topic in Aura Settings to generate a fresh question on every new tab."
                    : missingKey
                      ? "Add your Google Gemini API key in Aura Settings to start generating questions."
                      : "Add at least one topic in Aura Settings so Aura knows what to quiz you on."}
                </p>
                <div className="newtab-card-actions">
                  <button type="button" onClick={openSettings}>
                    Open Aura Settings
                  </button>
                </div>
              </section>
            )}

            {viewState === "standby" && (
              <section className="newtab-card newtab-standby-card" aria-live="polite">
                <div className="newtab-meta-row">
                  <span className="newtab-status-pill">
                    <span
                      className={`scifi-pulse-dot ${standbyPaused ? "idle" : ""}`.trim()}
                      aria-hidden="true"
                    />
                    {standbyManualPaused
                      ? "PAUSED // MANUAL"
                      : standbyPaused
                        ? `PAUSED // ${standbySecondsLeft}S`
                        : `STANDBY // ${standbySecondsLeft}S`}
                  </span>
                  <TopicControl
                    currentTopic={activeTopic}
                    pinnedTopic={pinnedTopic}
                    topics={allTopics}
                    onPinTopic={handlePinTopic}
                    onOpenChange={handleTopicMenuOpenChange}
                  />
                </div>

                <div className="newtab-standby-body">
                  <p className="newtab-standby-text">
                    {standbyManualPaused
                      ? "Quiz generation paused."
                      : standbyPaused
                        ? `Paused while page unfocused (${standbySecondsLeft}s)...`
                        : `Generating question in ${standbySecondsLeft}s...`}
                    {!standbyPaused && !standbyManualPaused && <BlockCursor />}
                  </p>
                  <div className="newtab-standby-actions">
                    <button
                      type="button"
                      className="secondary-button newtab-standby-btn"
                      onClick={() => setStandbyManualPaused((prev) => !prev)}
                    >
                      {standbyManualPaused ? "Resume" : "Pause"}
                    </button>
                    <button
                      type="button"
                      className="secondary-button newtab-standby-btn"
                      onClick={() => fetchNewQuestion(settings.newTabQuiz, activeTopic)}
                    >
                      Generate now
                    </button>
                  </div>
                </div>
              </section>
            )}

            {viewState === "loading" && (
              <section
                className="newtab-card newtab-card-loading"
                aria-busy="true"
                aria-live="polite"
              >
                <div className="scifi-scanline-layer" aria-hidden="true">
                  <div className="scifi-scanline" />
                </div>

                <div className="newtab-meta-row">
                  <span className="newtab-status-pill generating">
                    <span className="scifi-pulse-dot" aria-hidden="true" />
                    {loadingStream.statusLine}
                    <BlockCursor />
                  </span>
                  <TopicControl
                    currentTopic={activeTopic}
                    pinnedTopic={pinnedTopic}
                    topics={allTopics}
                    onPinTopic={handlePinTopic}
                    onOpenChange={handleTopicMenuOpenChange}
                  />
                </div>

                <div className="newtab-question-area newtab-cipher-block" aria-hidden="true">
                  <div className="scifi-cipher-line">
                    {loadingStream.primaryLine}
                    <BlockCursor />
                  </div>
                  {loadingStream.secondaryLine && (
                    <div className="scifi-cipher-line muted">{loadingStream.secondaryLine}</div>
                  )}
                </div>

                <div className="newtab-options" aria-hidden="true">
                  {loadingStream.optionStreams.map((stream, idx) => (
                    <div key={OPTION_KEYS[idx]} className="newtab-option newtab-option-skeleton">
                      <span className="newtab-option-index">{OPTION_KEYS[idx]}</span>
                      <span className="newtab-option-text scifi-cipher-text">{stream}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {viewState === "error" && (
              <section className="newtab-card newtab-setup-card" role="alert">
                <div className="newtab-meta-row">
                  <span className="newtab-status-pill error">
                    <span className="scifi-pulse-dot error" aria-hidden="true" />
                    TRANSMISSION INTERRUPTED
                  </span>
                  <TopicControl
                    currentTopic={activeTopic}
                    pinnedTopic={pinnedTopic}
                    topics={allTopics}
                    onPinTopic={handlePinTopic}
                    onOpenChange={handleTopicMenuOpenChange}
                  />
                </div>
                <h1 className="newtab-setup-title">Couldn&apos;t generate a question</h1>
                <p className="newtab-setup-copy">{errorMessage}</p>
                <div className="newtab-card-actions">
                  <button type="button" onClick={() => fetchNewQuestion(settings.newTabQuiz)}>
                    Try again
                  </button>
                  <button type="button" className="secondary-button" onClick={openSettings}>
                    Open Settings
                  </button>
                </div>
              </section>
            )}

            {viewState === "ready" && question && (
              <section className="newtab-card">
                <div className="newtab-meta-row">
                  <span className={`newtab-status-pill ${solved ? "solved" : ""}`}>
                    <span
                      className={`scifi-pulse-dot ${solved ? "solved" : "ready"}`}
                      aria-hidden="true"
                    />
                    {solved
                      ? "SIGNAL LOCKED"
                      : questionTyping.isDone
                        ? "AWAITING RESPONSE"
                        : "DECODING QUERY"}
                  </span>
                  <TopicControl
                    currentTopic={question.topic}
                    pinnedTopic={pinnedTopic}
                    topics={allTopics}
                    onPinTopic={handlePinTopic}
                  />
                </div>

                <div
                  className={`newtab-question ${questionTyping.isTyping || !questionTyping.displayText ? "is-typing" : ""}`.trim()}
                  role="heading"
                  aria-level={1}
                >
                  {questionTyping.displayText ? (
                    <RichMarkdown>{questionTyping.displayText}</RichMarkdown>
                  ) : null}
                  {(questionTyping.isTyping || !questionTyping.displayText) && <BlockCursor />}
                </div>

                <div className="newtab-options" role="group" aria-label="Answer options">
                  {question.options.map((optionText, idx) => (
                    <OptionRow
                      key={`${question.question}-${idx}`}
                      index={idx}
                      text={optionText}
                      active={optionsActive}
                      delayMs={idx * 140}
                      instant={skipAnimation}
                      isWrong={wrongIndices.includes(idx)}
                      isCorrect={solved && idx === question.correctIndex}
                      solved={solved}
                      onSelect={handleSelectOption}
                    />
                  ))}
                </div>

                {solved && (
                  <>
                    <ExplanationBox explanation={question.explanation} />
                    <div className="newtab-footer-row">
                      <span className="newtab-footer-hint">
                        {wrongIndices.length === 0
                          ? "First try."
                          : `Solved after ${wrongIndices.length} wrong ${wrongIndices.length === 1 ? "attempt" : "attempts"}.`}
                      </span>
                      <button
                        type="button"
                        className="secondary-button newtab-next-btn"
                        onClick={() => fetchNewQuestion(settings.newTabQuiz)}
                      >
                        <Icon name="refresh" className="newtab-btn-icon" />
                        <span>
                          {pinnedTopic ? `Next (${pinnedTopic})` : "Next question"}
                        </span>
                      </button>
                    </div>
                  </>
                )}
              </section>
            )}

            {hasApiKey && (
              <section className="newtab-chat-panel" aria-label="Ask a doubt or query">
                {(chatMessages.length > 0 || chatLoading || chatError) && (
                  <div className="newtab-chat-thread" aria-live="polite">
                    <div className="newtab-chat-thread-header">
                      <span>TERMINAL // QUERY LOG</span>
                      <button
                        type="button"
                        className="newtab-chat-clear-btn"
                        onClick={handleClearChat}
                      >
                        Clear
                      </button>
                    </div>

                    <div className="newtab-chat-messages">
                      {chatMessages.map((msg) => (
                        <div
                          key={msg.id}
                          className={`newtab-chat-msg ${msg.role === "user" ? "is-user" : "is-assistant"}`}
                        >
                          {msg.role === "user" ? (
                            <div className="newtab-chat-user-line">
                              <span className="newtab-chat-caret" aria-hidden="true">
                                &gt;
                              </span>
                              <span>{msg.text}</span>
                            </div>
                          ) : (
                            <ChatAssistantMessage
                              text={msg.text}
                              animate={msg.id === latestAssistantId}
                            />
                          )}
                        </div>
                      ))}

                      {chatLoading && (
                        <div className="newtab-chat-msg is-loading">
                          <span className="newtab-chat-loading-text">
                            DECODING RESPONSE...
                            <BlockCursor />
                          </span>
                        </div>
                      )}

                      {chatError && (
                        <div className="newtab-chat-msg is-error" role="alert">
                          {chatError}
                        </div>
                      )}

                      <div ref={chatMessagesEndRef} />
                    </div>
                  </div>
                )}

                <form className="newtab-chat-form" onSubmit={handleChatSubmit}>
                  <span className="newtab-chat-prompt" aria-hidden="true">
                    &gt;_
                  </span>
                  <input
                    type="text"
                    className="newtab-chat-input"
                    placeholder="Ask any doubt about this question or anything you don't know..."
                    aria-label="Ask a doubt or query"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="newtab-chat-send-btn"
                    disabled={!chatInput.trim() || chatLoading}
                    title="Ask Gemini"
                    aria-label="Send query"
                  >
                    <Icon name={chatLoading ? "more_horiz" : "arrow_upward"} />
                  </button>
                </form>
              </section>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
