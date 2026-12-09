import React, { useState, useRef, useEffect } from "react";
import { Icon } from "../common/Icon";
import { createUUID } from "../../shared/uuid";
import type { Todo, Note, List } from "../../shared/types";

interface WorkspaceComposerProps {
  initialType?: "task" | "note" | "list";
  onSaveTask: (task: Todo) => void;
  onSaveNote: (note: Note) => void;
  onSaveList: (list: List) => void;
  onClose: () => void;
}

export const WorkspaceComposer: React.FC<WorkspaceComposerProps> = ({
  initialType = "task",
  onSaveTask,
  onSaveNote,
  onSaveList,
  onClose
}) => {
  const [type, setType] = useState<"task" | "note" | "list">(initialType);
  const [taskText, setTaskText] = useState("");
  const [noteBody, setNoteBody] = useState("");
  const [notePinned, setNotePinned] = useState(false);
  const [listTitle, setListTitle] = useState("");
  const [listItems, setListItems] = useState("");

  const taskInputRef = useRef<HTMLTextAreaElement>(null);
  const noteInputRef = useRef<HTMLTextAreaElement>(null);
  const listTitleRef = useRef<HTMLInputElement>(null);
  const listItemsRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (type === "task" && taskInputRef.current) {
      taskInputRef.current.focus();
    } else if (type === "note" && noteInputRef.current) {
      noteInputRef.current.focus();
    } else if (type === "list" && listTitleRef.current) {
      listTitleRef.current.focus();
    }
  }, [type]);

  const handleSave = () => {
    if (type === "task") {
      const trimmed = taskText.trim();
      if (!trimmed) return;
      onSaveTask({
        id: createUUID(),
        text: trimmed,
        done: false
      });
      onClose();
    } else if (type === "note") {
      const trimmed = noteBody.trim();
      if (!trimmed) return;
      onSaveNote({
        id: createUUID(),
        body: trimmed,
        pinned: notePinned,
        updatedAt: Date.now()
      });
      onClose();
    } else if (type === "list") {
      const trimmedTitle = listTitle.trim();
      const items = listItems
        .split("\n")
        .map((i) => i.trim())
        .filter(Boolean)
        .map((text) => ({ id: createUUID(), text }));

      if (!trimmedTitle && !items.length) return;
      onSaveList({
        id: createUUID(),
        title: trimmedTitle || "Untitled list",
        items,
        updatedAt: Date.now()
      });
      onClose();
    }
  };

  const handleTaskKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSave();
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  const handleNoteKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSave();
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  const handleListTitleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!listItems.trim() && listItemsRef.current) {
        listItemsRef.current.focus();
      } else {
        handleSave();
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  const handleListItemsKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSave();
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <div className="workspace-composer">
      <div className="composer-header">
        <div className="composer-title-row">
          <span className="composer-type-indicator">Creating:</span>
          <div className="composer-type-pills" role="tablist" aria-label="Creation type">
            <button
              type="button"
              className={`composer-type-pill ${type === "task" ? "active" : ""}`}
              onClick={() => setType("task")}
            >
              <span>✦</span> Task
            </button>
            <button
              type="button"
              className={`composer-type-pill ${type === "note" ? "active" : ""}`}
              onClick={() => setType("note")}
            >
              <span>📝</span> Note
            </button>
            <button
              type="button"
              className={`composer-type-pill ${type === "list" ? "active" : ""}`}
              onClick={() => setType("list")}
            >
              <span>📋</span> List
            </button>
          </div>
        </div>
        <button
          type="button"
          className="icon-button close-composer-btn"
          title="Cancel (Esc)"
          aria-label="Cancel creation"
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </div>

      <div className="composer-body">
        {type === "task" && (
          <div className="composer-field-group">
            <textarea
              ref={taskInputRef}
              id="composerTaskInput"
              className="composer-textarea todo-edit-input"
              placeholder="Write a task or journey (e.g. Outline draft -> Review #work)"
              aria-label="Task text"
              rows={2}
              value={taskText}
              onChange={(e) => setTaskText(e.target.value)}
              onKeyDown={handleTaskKeyDown}
            />
            <div className="composer-hint">
              <span>
                Tip: Use <code>#tag</code> for color tags, or <code>-&gt;</code> to make journey steps. Press{" "}
                <kbd>Enter</kbd> to save, <kbd>Shift+Enter</kbd> for new line.
              </span>
            </div>
          </div>
        )}

        {type === "note" && (
          <div className="composer-field-group">
            <textarea
              ref={noteInputRef}
              id="composerNoteInput"
              className="composer-textarea"
              placeholder="Write a quiet thought, reminder, or decision..."
              aria-label="Note body"
              rows={3}
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              onKeyDown={handleNoteKeyDown}
            />
            <div className="composer-meta-row">
              <label className="inline-check">
                <input
                  id="composerNotePinned"
                  type="checkbox"
                  checked={notePinned}
                  onChange={(e) => setNotePinned(e.target.checked)}
                />
                Pin note to top
              </label>
              <span className="composer-hint">
                Press <kbd>Enter</kbd> to save, <kbd>Shift+Enter</kbd> for new line. Markdown supported.
              </span>
            </div>
          </div>
        )}

        {type === "list" && (
          <div className="composer-field-group">
            <input
              ref={listTitleRef}
              id="composerListTitle"
              className="composer-input"
              type="text"
              placeholder="List name (e.g. Useful resources, Reading list)"
              aria-label="List title"
              value={listTitle}
              onChange={(e) => setListTitle(e.target.value)}
              onKeyDown={handleListTitleKeyDown}
            />
            <textarea
              ref={listItemsRef}
              id="composerListItems"
              className="composer-textarea"
              placeholder="One bullet item per line..."
              aria-label="List items"
              rows={4}
              value={listItems}
              onChange={(e) => setListItems(e.target.value)}
              onKeyDown={handleListItemsKeyDown}
            />
            <div className="composer-meta-row">
              <span className="composer-hint">
                Press <kbd>Enter</kbd> to save, <kbd>Shift+Enter</kbd> for new line.
              </span>
            </div>
          </div>
        )}
      </div>

      <div className="composer-actions">
        <button type="button" className="secondary-button" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="primary-button" onClick={handleSave}>
          {type === "task" ? "Add task" : type === "note" ? "Save note" : "Save list"}
        </button>
      </div>
    </div>
  );
};
