import React, { useState, useRef, useEffect } from "react";
import Markdown, { type MarkdownToJSX } from "markdown-to-jsx";
import type { Note } from "../../shared/types";
import { Icon } from "../common/Icon";
import { ConfirmButton } from "../common/ConfirmButton";

interface NoteItemProps {
  note: Note;
  onUpdate: (updated: Note) => void;
  onDelete: (id: string) => void;
}

const markdownOptions: MarkdownToJSX.Options = {
  disableParsingRawHTML: true,
  overrides: {
    a: {
      component: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
        <a href={href} target="_blank" rel="noopener noreferrer" {...props}>
          {children}
        </a>
      )
    }
  }
};

export const NoteItem: React.FC<NoteItemProps> = ({ note, onUpdate, onDelete }) => {
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(note.body);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editing && textareaRef.current) {
      textareaRef.current.focus();
      textareaRef.current.selectionStart = textareaRef.current.selectionEnd = textareaRef.current.value.length;
    }
  }, [editing]);

  const handleTogglePin = () => {
    onUpdate({
      ...note,
      pinned: !note.pinned,
      updatedAt: Date.now()
    });
  };

  const handleSave = () => {
    const trimmed = body.trim();
    if (!trimmed) return;
    onUpdate({
      ...note,
      body: trimmed,
      updatedAt: Date.now()
    });
    setEditing(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSave();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setBody(note.body);
      setEditing(false);
    }
  };

  if (editing) {
    return (
      <article className="note-card editing">
        <textarea
          ref={textareaRef}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Note body"
          aria-label="Edit note body"
          rows={3}
        />
        <div className="note-actions">
          <button type="button" className="secondary-button" onClick={() => setEditing(false)}>
            Cancel
          </button>
          <button type="button" className="primary-button" onClick={handleSave}>
            Save
          </button>
        </div>
      </article>
    );
  }

  return (
    <article className={`note-card ${note.pinned ? "pinned" : ""}`}>
      <div className="note-card-header">
        <div className="note-actions">
          <button
            type="button"
            className={`icon-button pin-button ${note.pinned ? "pinned" : ""}`}
            title={note.pinned ? "Unpin note" : "Pin note"}
            aria-label={note.pinned ? "Unpin note" : "Pin note"}
            onClick={handleTogglePin}
          >
            <Icon name="push_pin" fill={note.pinned} />
          </button>
          <button
            type="button"
            className="icon-button"
            title="Edit note"
            aria-label="Edit note"
            onClick={() => {
              setBody(note.body);
              setEditing(true);
            }}
          >
            <Icon name="edit" />
          </button>
          <ConfirmButton
            onConfirm={() => onDelete(note.id)}
            title="Delete note"
            ariaLabel="Delete note"
          />
        </div>
      </div>
      <div className="note-content">
        {note.body ? (
          <Markdown options={markdownOptions}>{note.body}</Markdown>
        ) : (
          <p className="note-placeholder">No note text.</p>
        )}
      </div>
    </article>
  );
};
