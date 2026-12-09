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
import { useSciFiLoadingStream, useSciFiTypewriter } from "./useSciFiTypewriter";
import { NotepadPanel } from "./NotepadPanel";

type ViewState = "initializing" | "disabled" | "unconfigured" | "loading" | "ready" | "error";

const OPTION_KEYS = ["01", "02", "03", "04"] as const;

const BlockCursor: React.FC = () => (
  <span className="scifi-block-cursor" aria-hidden="true">
    █
  </span>
);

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
  const stateClass = isCorrect ? "is-correct" : isWrong ? "is-wrong" : "";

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
        {displayText || "\u00A0"}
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
      <p className="newtab-explanation-body">
        {displayText}
        {isTyping && <BlockCursor />}
      </p>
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
    charsPerSecond: 95,
    delayMs: 0,
    scrambleTail: 2,
    instant: !animate
  });

  return (
    <div className="newtab-chat-answer">
      {displayText}
      {isTyping && <BlockCursor />}
    </div>
  );
};

export const NewTabApp: React.FC = () => {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [viewState, setViewState] = useState<ViewState>("initializing");
  const [activeTopic, setActiveTopic] = useState<string>("");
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
  const quizConfigSigRef = useRef<string>("");

  viewStateRef.current = viewState;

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

  const fetchNewQuestion = useCallback(async (quiz: NewTabQuizSettings) => {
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
    if (!quiz.geminiApiKey.trim() || topics.length === 0) {
      setQuestion(null);
      setErrorMessage("");
      setViewState("unconfigured");
      return;
    }

    const chosenTopic = pickRandomTopic(topics);
    const controller = new AbortController();
    abortRef.current = controller;

    setActiveTopic(chosenTopic);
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
  }, []);

  useEffect(() => {
    let mounted = true;

    const loadInitial = async () => {
      const loaded = await getSettings();
      if (!mounted) return;
      setSettings(loaded);
      applyThemeMode(loaded.theme || "system");

      const quiz = loaded.newTabQuiz;
      quizConfigSigRef.current = JSON.stringify(quiz);
      fetchNewQuestion(quiz);
    };

    loadInitial();

    const handleStorageChange = async () => {
      const loaded = await getSettings();
      if (!mounted) return;
      setSettings(loaded);
      applyThemeMode(loaded.theme || "system");

      const nextSig = JSON.stringify(loaded.newTabQuiz);
      const quizChanged = nextSig !== quizConfigSigRef.current;
      quizConfigSigRef.current = nextSig;

      if (!quizChanged) return;

      if (!loaded.newTabQuiz.enabled) {
        fetchNewQuestion(loaded.newTabQuiz);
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
  }, [fetchNewQuestion]);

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
        (viewState === "error" && e.key === "Enter")
      ) {
        e.preventDefault();
        fetchNewQuestion(settings.newTabQuiz);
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

  const hasApiKey = Boolean(settings.newTabQuiz.geminiApiKey.trim());
  const missingKey = !hasApiKey;
  const missingTopics = parseQuizTopics(settings.newTabQuiz.topics).length === 0;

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
          {(viewState === "ready" || viewState === "error" || viewState === "loading") && (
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

          {viewState === "loading" && (
            <section
              className="newtab-card newtab-card-loading"
              aria-busy="true"
              aria-live="polite"
            >
              <div className="scifi-scanline" aria-hidden="true" />

              <div className="newtab-meta-row">
                <span className="newtab-status-pill generating">
                  <span className="scifi-pulse-dot" aria-hidden="true" />
                  {loadingStream.statusLine}
                  <BlockCursor />
                </span>
                {activeTopic && <span className="newtab-topic-chip">{activeTopic}</span>}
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
                {activeTopic && <span className="newtab-topic-chip">{activeTopic}</span>}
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
                <span className="newtab-topic-chip">{question.topic}</span>
              </div>

              <h1 className="newtab-question">
                {questionTyping.displayText}
                {(questionTyping.isTyping || !questionTyping.displayText) && <BlockCursor />}
              </h1>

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
                      <span>Next question</span>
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
