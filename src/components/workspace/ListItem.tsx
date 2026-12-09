import React, { useState, useRef, useEffect } from "react";
import type { List } from "../../shared/types";
import { Icon } from "../common/Icon";
import { ConfirmButton } from "../common/ConfirmButton";
import { createUUID } from "../../shared/uuid";

interface ListItemProps {
  list: List;
  onUpdate: (updated: List) => void;
  onDelete: (id: string) => void;
}

export const ListItem: React.FC<ListItemProps> = ({ list, onUpdate, onDelete }) => {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(list.title);
  const [itemText, setItemText] = useState((list.items || []).map((i) => i.text).join("\n"));
  const itemsTextareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editing && itemsTextareaRef.current) {
      itemsTextareaRef.current.focus();
      itemsTextareaRef.current.selectionStart = itemsTextareaRef.current.selectionEnd =
        itemsTextareaRef.current.value.length;
    }
  }, [editing]);

  const handleSave = () => {
    const nextTitle = title.trim();
    const nextItems = itemText
      .split("\n")
      .map((item) => item.trim())
      .filter(Boolean)
      .map((text) => ({ id: createUUID(), text }));

    if (!nextTitle && !nextItems.length) return;

    onUpdate({
      ...list,
      title: nextTitle || "Untitled list",
      items: nextItems,
      updatedAt: Date.now()
    });
    setEditing(false);
  };

  const handleTitleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!itemText.trim() && itemsTextareaRef.current) {
        itemsTextareaRef.current.focus();
      } else {
        handleSave();
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setEditing(false);
    }
  };

  const handleItemsKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSave();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setEditing(false);
    }
  };

  if (editing) {
    return (
      <article className="list-card editing">
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={handleTitleKeyDown}
          placeholder="List name"
          aria-label="List name"
        />
        <textarea
          ref={itemsTextareaRef}
          value={itemText}
          onChange={(e) => setItemText(e.target.value)}
          onKeyDown={handleItemsKeyDown}
          placeholder="One bullet per line"
          aria-label="List items"
          rows={4}
        />
        <div className="list-actions">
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

  const items = list.items || [];

  return (
    <article className="list-card">
      <div className="list-card-header">
        <h3>{list.title}</h3>
        <div className="list-actions">
          <button
            type="button"
            className="icon-button"
            title="Edit list"
            aria-label={`Edit ${list.title}`}
            onClick={() => {
              setTitle(list.title);
              setItemText(items.map((i) => i.text).join("\n"));
              setEditing(true);
            }}
          >
            <Icon name="edit" />
          </button>
          <ConfirmButton
            onConfirm={() => onDelete(list.id)}
            title="Delete list"
            ariaLabel={`Delete ${list.title}`}
          />
        </div>
      </div>
      <ul className="list-items">
        {items.map((item) => (
          <li key={item.id}>{item.text}</li>
        ))}
      </ul>
    </article>
  );
};
