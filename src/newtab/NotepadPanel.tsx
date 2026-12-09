import React, { useCallback, useEffect, useRef, useState } from "react";
import { STORAGE_KEYS, getNotepad, saveNotepad } from "../shared/storage";

export const NotepadPanel: React.FC = () => {
  const [text, setText] = useState<string>("");
  const [loaded, setLoaded] = useState<boolean>(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [confirmClear, setConfirmClear] = useState<boolean>(false);

  const textRef = useRef<string>("");
  const lastSavedRef = useRef<string>("");
  const saveTimerRef = useRef<number | null>(null);
  const savedBadgeTimerRef = useRef<number | null>(null);
  const confirmTimerRef = useRef<number | null>(null);

  textRef.current = text;

  const persistNow = useCallback((value: string) => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    if (value === lastSavedRef.current) {
      setSaveState("idle");
      return;
    }

    lastSavedRef.current = value;
    saveNotepad(value).then(() => {
      setSaveState("saved");
      if (savedBadgeTimerRef.current !== null) {
        window.clearTimeout(savedBadgeTimerRef.current);
      }
      savedBadgeTimerRef.current = window.setTimeout(() => {
        setSaveState("idle");
      }, 1400);
    });
  }, []);

  useEffect(() => {
    let mounted = true;

    getNotepad().then((stored) => {
      if (!mounted) return;
      lastSavedRef.current = stored;
      textRef.current = stored;
      setText(stored);
      setLoaded(true);
    });

    const handleStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string
    ) => {
      if (areaName !== "local" || !changes[STORAGE_KEYS.NOTEPAD]) return;
      const rawNewValue = changes[STORAGE_KEYS.NOTEPAD].newValue;
      const nextVal: string = typeof rawNewValue === "string" ? rawNewValue : "";
      if (nextVal !== lastSavedRef.current) {
        lastSavedRef.current = nextVal;
        textRef.current = nextVal;
        setText(nextVal);
      }
    };

    if (typeof chrome !== "undefined" && chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener(handleStorageChange);
    }

    const handlePageHide = () => {
      if (textRef.current !== lastSavedRef.current) {
        lastSavedRef.current = textRef.current;
        void saveNotepad(textRef.current);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        handlePageHide();
      }
    };

    window.addEventListener("pagehide", handlePageHide);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      mounted = false;
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      if (savedBadgeTimerRef.current !== null) {
        window.clearTimeout(savedBadgeTimerRef.current);
      }
      if (confirmTimerRef.current !== null) {
        window.clearTimeout(confirmTimerRef.current);
      }
      window.removeEventListener("pagehide", handlePageHide);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (typeof chrome !== "undefined" && chrome.storage?.onChanged) {
        chrome.storage.onChanged.removeListener(handleStorageChange);
      }
    };
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const nextVal = e.target.value;
    setText(nextVal);
    setConfirmClear(false);
    setSaveState("saving");

    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      persistNow(nextVal);
    }, 220);
  };

  const handleClearClick = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      if (confirmTimerRef.current !== null) {
        window.clearTimeout(confirmTimerRef.current);
      }
      confirmTimerRef.current = window.setTimeout(() => {
        setConfirmClear(false);
      }, 3000);
      return;
    }

    if (confirmTimerRef.current !== null) {
      window.clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = null;
    }
    setConfirmClear(false);
    setText("");
    persistNow("");
  };

  return (
    <aside className="newtab-notepad" aria-label="Persistent notepad">
      <div className="newtab-notepad-header">
        <span className="newtab-status-pill">
          <span className="scifi-pulse-dot ready" aria-hidden="true" />
          NOTEPAD
        </span>

        <div className="newtab-notepad-meta">
          {saveState === "saving" && (
            <span className="newtab-notepad-status">SAVING...</span>
          )}
          {saveState === "saved" && (
            <span className="newtab-notepad-status is-saved">SAVED</span>
          )}
          {text.length > 0 && (
            <button
              type="button"
              className={`newtab-chat-clear-btn ${confirmClear ? "is-confirm" : ""}`.trim()}
              onClick={handleClearClick}
              onBlur={() => setConfirmClear(false)}
            >
              {confirmClear ? "Confirm?" : "Clear"}
            </button>
          )}
        </div>
      </div>

      <textarea
        className="newtab-notepad-textarea"
        placeholder={loaded ? "Write notes, thoughts, scratchpad..." : ""}
        aria-label="Notepad"
        value={text}
        onChange={handleChange}
        onBlur={() => persistNow(text)}
      />
    </aside>
  );
};
