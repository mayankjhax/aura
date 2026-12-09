import React, { useState, useRef, useEffect } from "react";
import type { Todo, TagColors } from "../../shared/types";
import { Icon } from "../common/Icon";
import { ConfirmButton } from "../common/ConfirmButton";

interface TaskItemProps {
  todo: Todo;
  tagColors: TagColors;
  onUpdate: (updated: Todo) => void;
  onDelete: (id: string) => void;
  onTagClick: (tag: string, rect: DOMRect) => void;
  onDragStart: (e: React.DragEvent, id: string) => void;
  onDragOver: (e: React.DragEvent, id: string) => void;
  onDragLeave: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent, id: string) => void;
  onDragEnd: (e: React.DragEvent) => void;
}

export function getTodoSteps(value: string): string[] {
  const steps = String(value || "")
    .split(/→|->|𐃘/)
    .map((step) => step.trim())
    .filter(Boolean);

  return steps.length ? steps : [String(value || "").trim()];
}

function hexToRgba(color: string, alpha: number): string {
  const clean = color.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) || 127;
  const g = parseInt(clean.slice(2, 4), 16) || 29;
  const b = parseInt(clean.slice(4, 6), 16) || 29;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export const TaskItem: React.FC<TaskItemProps> = ({
  todo,
  tagColors,
  onUpdate,
  onDelete,
  onTagClick,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd
}) => {
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(todo.text);
  const editTextareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editing && editTextareaRef.current) {
      editTextareaRef.current.focus();
      editTextareaRef.current.select();
    }
  }, [editing]);

  const steps = getTodoSteps(todo.text);
  const isJourney = steps.length > 1;

  const handleToggleComplete = () => {
    onUpdate({
      ...todo,
      done: !todo.done,
      completedSteps: undefined
    });
  };

  const handleStepClick = (index: number) => {
    const currentSteps = Array.from({ length: steps.length }, (_, i) => {
      if (Array.isArray(todo.completedSteps)) return Boolean(todo.completedSteps[i]);
      return Boolean(todo.done);
    });

    currentSteps[index] = !currentSteps[index];
    const allDone = currentSteps.every(Boolean);

    onUpdate({
      ...todo,
      completedSteps: currentSteps,
      done: allDone
    });
  };

  const handleSaveEdit = () => {
    const nextText = editText.trim();
    if (!nextText) return;

    const nextSteps = getTodoSteps(nextText);
    let nextCompletedSteps = todo.completedSteps;
    let nextDone = todo.done;

    if (nextSteps.length <= 1) {
      nextCompletedSteps = undefined;
    } else {
      nextCompletedSteps = Array.from({ length: nextSteps.length }, (_, i) => {
        if (Array.isArray(todo.completedSteps)) return Boolean(todo.completedSteps[i]);
        return Boolean(todo.done);
      });
      nextDone = nextCompletedSteps.every(Boolean);
    }

    onUpdate({
      ...todo,
      text: nextText,
      completedSteps: nextCompletedSteps,
      done: nextDone
    });
    setEditing(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSaveEdit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setEditText(todo.text);
      setEditing(false);
    }
  };

  const renderTaggedText = (text: string) => {
    const tagPattern = /#[A-Za-z0-9_-]+/g;
    const elements: React.ReactNode[] = [];
    let cursor = 0;
    let match: RegExpExecArray | null;

    while ((match = tagPattern.exec(text)) !== null) {
      if (match.index > cursor) {
        elements.push(
          <span key={`text-${cursor}`} className="todo-copy">
            {text.slice(cursor, match.index)}
          </span>
        );
      }

      const tagText = match[0];
      const tagKey = tagText.toLowerCase();
      const color = tagColors[tagKey] || "#7f1d1d";
      const bg = hexToRgba(color, 0.14);

      elements.push(
        <span
          key={`tag-${match.index}`}
          className="todo-tag"
          data-tag={tagKey}
          style={
            {
              "--todo-tag-color": color,
              "--todo-tag-bg": bg
            } as React.CSSProperties
          }
          onClick={(e) => {
            e.stopPropagation();
            onTagClick(tagKey, e.currentTarget.getBoundingClientRect());
          }}
          onPointerEnter={(e) => {
            onTagClick(tagKey, e.currentTarget.getBoundingClientRect());
          }}
        >
          {tagText}
        </span>
      );

      cursor = match.index + tagText.length;
    }

    if (cursor < text.length) {
      elements.push(
        <span key={`text-${cursor}`} className="todo-copy">
          {text.slice(cursor)}
        </span>
      );
    }

    return elements;
  };

  if (editing) {
    return (
      <div className="todo-row editing">
        <textarea
          ref={editTextareaRef}
          className="todo-edit-input"
          value={editText}
          onChange={(e) => setEditText(e.target.value)}
          onKeyDown={handleKeyDown}
          aria-label="Edit task"
          rows={3}
        />
        <div className="todo-actions">
          <button type="button" className="secondary-button" onClick={() => setEditing(false)}>
            Cancel
          </button>
          <button type="button" className="primary-button" onClick={handleSaveEdit}>
            Save
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`todo-row ${!isJourney && todo.done ? "completed" : ""}`}
      draggable
      onDragStart={(e) => onDragStart(e, todo.id)}
      onDragOver={(e) => onDragOver(e, todo.id)}
      onDragLeave={onDragLeave}
      onDrop={(e) => onDrop(e, todo.id)}
      onDragEnd={onDragEnd}
      data-id={todo.id}
    >
      {isJourney ? (
        <div className="todo-journey" aria-label={`Journey: ${todo.text}`}>
          {steps.map((step, index) => {
            const isDone = Array.isArray(todo.completedSteps)
              ? Boolean(todo.completedSteps[index])
              : Boolean(todo.done);

            return (
              <React.Fragment key={index}>
                <button
                  type="button"
                  className={`todo-step-button ${isDone ? "completed" : ""}`}
                  aria-pressed={isDone}
                  onClick={() => handleStepClick(index)}
                >
                  {renderTaggedText(step)}
                </button>
                {index < steps.length - 1 && <span className="todo-journey-arrow">→</span>}
              </React.Fragment>
            );
          })}
        </div>
      ) : (
        <button
          type="button"
          className="todo-text-button"
          aria-pressed={todo.done}
          onClick={handleToggleComplete}
        >
          {renderTaggedText(todo.text)}
        </button>
      )}

      <div className="todo-actions">
        <button
          type="button"
          className="icon-button"
          title="Edit task"
          aria-label={`Edit ${todo.text}`}
          onClick={() => {
            setEditText(todo.text);
            setEditing(true);
          }}
        >
          <Icon name="edit" />
        </button>
        <ConfirmButton
          onConfirm={() => onDelete(todo.id)}
          title="Delete task"
          ariaLabel={`Delete ${todo.text}`}
        />
      </div>
    </div>
  );
};
