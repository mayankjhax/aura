import React, { useState } from "react";
import type { Todo, Note, List, TagColors } from "../../shared/types";
import { Icon } from "../common/Icon";
import { TaskItem } from "./TaskItem";
import { NoteItem } from "./NoteItem";
import { ListItem } from "./ListItem";
import { WorkspaceComposer } from "./WorkspaceComposer";
import { TagColorPicker } from "./TagColorPicker";

interface WorkspacePanelProps {
  todos: Todo[];
  notes: Note[];
  lists: List[];
  tagColors: TagColors;
  onUpdateTodos: (todos: Todo[]) => void;
  onUpdateNotes: (notes: Note[]) => void;
  onUpdateLists: (lists: List[]) => void;
  onUpdateTagColors: (tagColors: TagColors) => void;
}

export const WorkspacePanel: React.FC<WorkspacePanelProps> = ({
  todos,
  notes,
  lists,
  tagColors,
  onUpdateTodos,
  onUpdateNotes,
  onUpdateLists,
  onUpdateTagColors
}) => {
  const [filter, setFilter] = useState<"all" | "task" | "note" | "list">(() => {
    try {
      return (localStorage.getItem("aura_workspace_filter") as "all" | "task" | "note" | "list") || "all";
    } catch {
      return "all";
    }
  });

  const [composerOpen, setComposerOpen] = useState(false);
  const [composerType, setComposerType] = useState<"task" | "note" | "list">("task");
  const [createMenuOpen, setCreateMenuOpen] = useState(false);

  // Tag color control state
  const [tagPickerState, setTagPickerState] = useState<{
    tagKey: string;
    rect: DOMRect;
  } | null>(null);

  // Drag and drop state
  const [draggedId, setDraggedId] = useState<string | null>(null);

  const handleFilterChange = (nextFilter: "all" | "task" | "note" | "list") => {
    setFilter(nextFilter);
    try {
      localStorage.setItem("aura_workspace_filter", nextFilter);
    } catch {}
  };

  const openComposer = (type: "task" | "note" | "list") => {
    setComposerType(type);
    setComposerOpen(true);
    setCreateMenuOpen(false);
  };

  // Task Handlers
  const handleUpdateTodo = (updated: Todo) => {
    onUpdateTodos(todos.map((t) => (t.id === updated.id ? updated : t)));
  };

  const handleDeleteTodo = (id: string) => {
    onUpdateTodos(todos.filter((t) => t.id !== id));
  };

  const handleDragStart = (e: React.DragEvent, id: string) => {
    setDraggedId(id);
    e.dataTransfer.setData("text/plain", id);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDragOver = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    if (draggedId && draggedId !== targetId) {
      e.dataTransfer.dropEffect = "move";
    }
  };

  const handleDragLeave = (_e: React.DragEvent) => {};

  const handleDrop = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    if (!draggedId || draggedId === targetId) return;

    const draggedIndex = todos.findIndex((t) => t.id === draggedId);
    const targetIndex = todos.findIndex((t) => t.id === targetId);
    if (draggedIndex < 0 || targetIndex < 0) return;

    const next = [...todos];
    const [draggedItem] = next.splice(draggedIndex, 1);
    next.splice(targetIndex, 0, draggedItem);
    onUpdateTodos(next);
    setDraggedId(null);
  };

  const handleDragEnd = (_e: React.DragEvent) => {
    setDraggedId(null);
  };

  // Note Handlers
  const handleUpdateNote = (updated: Note) => {
    onUpdateNotes(notes.map((n) => (n.id === updated.id ? updated : n)));
  };

  const handleDeleteNote = (id: string) => {
    onUpdateNotes(notes.filter((n) => n.id !== id));
  };

  // List Handlers
  const handleUpdateList = (updated: List) => {
    onUpdateLists(lists.map((l) => (l.id === updated.id ? updated : l)));
  };

  const handleDeleteList = (id: string) => {
    onUpdateLists(lists.filter((l) => l.id !== id));
  };

  const sortedNotes = [...notes].sort(
    (a, b) => Number(b.pinned) - Number(a.pinned) || (b.updatedAt || 0) - (a.updatedAt || 0)
  );

  const totalCount = todos.length + notes.length + lists.length;
  const currentCount =
    filter === "all"
      ? totalCount
      : filter === "task"
      ? todos.length
      : filter === "note"
      ? notes.length
      : lists.length;

  return (
    <section className="panel workspace-panel">
      <div className="panel-heading">
        <div>
          <h2>Workspace</h2>
          <p>Tasks, notes, and lists to keep your focus loop organized.</p>
        </div>
        <div className="workspace-header-actions">
          <div className="create-menu-wrapper">
            <button
              type="button"
              className="primary-button create-item-btn icon-button"
              title="Create a task, note, or list"
              aria-label="Create a task, note, or list"
              onClick={() => setCreateMenuOpen(!createMenuOpen)}
            >
              <Icon name="add" />
            </button>

            {createMenuOpen && (
              <div className="create-type-dialog" role="dialog">
                <div className="create-dialog-header">
                  <span>What are you creating?</span>
                  <button
                    type="button"
                    className="close-dialog-btn"
                    title="Close dialog"
                    onClick={() => setCreateMenuOpen(false)}
                  >
                    <Icon name="close" />
                  </button>
                </div>
                <div className="create-type-cards">
                  <button
                    type="button"
                    className="create-type-card"
                    onClick={() => openComposer("task")}
                  >
                    <span className="create-type-icon">✦</span>
                    <div className="create-type-info">
                      <strong>Task</strong>
                      <span>A clear action step or linked journey</span>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="create-type-card"
                    onClick={() => openComposer("note")}
                  >
                    <span className="create-type-icon">📝</span>
                    <div className="create-type-info">
                      <strong>Note</strong>
                      <span>A quiet thought, reminder, or decision</span>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="create-type-card"
                    onClick={() => openComposer("list")}
                  >
                    <span className="create-type-icon">📋</span>
                    <div className="create-type-info">
                      <strong>List</strong>
                      <span>Curated items, references, or reading</span>
                    </div>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="workspace-filter-bar">
        <div className="workspace-filter-tabs" role="tablist" aria-label="Filter workspace items">
          <button
            type="button"
            className={`workspace-filter-tab ${filter === "all" ? "active" : ""}`}
            onClick={() => handleFilterChange("all")}
          >
            All <span className="filter-count">{totalCount}</span>
          </button>
          <button
            type="button"
            className={`workspace-filter-tab ${filter === "task" ? "active" : ""}`}
            onClick={() => handleFilterChange("task")}
          >
            Tasks <span className="filter-count">{todos.length}</span>
          </button>
          <button
            type="button"
            className={`workspace-filter-tab ${filter === "note" ? "active" : ""}`}
            onClick={() => handleFilterChange("note")}
          >
            Notes <span className="filter-count">{notes.length}</span>
          </button>
          <button
            type="button"
            className={`workspace-filter-tab ${filter === "list" ? "active" : ""}`}
            onClick={() => handleFilterChange("list")}
          >
            Lists <span className="filter-count">{lists.length}</span>
          </button>
        </div>
      </div>

      {composerOpen && (
        <WorkspaceComposer
          initialType={composerType}
          onSaveTask={(newTask) => onUpdateTodos([newTask, ...todos])}
          onSaveNote={(newNote) => onUpdateNotes([newNote, ...notes])}
          onSaveList={(newList) => onUpdateLists([newList, ...lists])}
          onClose={() => setComposerOpen(false)}
        />
      )}

      {totalCount === 0 ? (
        <div className="workspace-empty-state">
          <div className="workspace-empty-icon">✦</div>
          <h3>Your workspace is quiet</h3>
          <p>What would you like to create?</p>
          <div className="workspace-empty-actions">
            <button
              type="button"
              className="secondary-button empty-create-btn"
              onClick={() => openComposer("task")}
            >
              <span>✦</span> Task
            </button>
            <button
              type="button"
              className="secondary-button empty-create-btn"
              onClick={() => openComposer("note")}
            >
              <span>📝</span> Note
            </button>
            <button
              type="button"
              className="secondary-button empty-create-btn"
              onClick={() => openComposer("list")}
            >
              <span>📋</span> List
            </button>
          </div>
        </div>
      ) : currentCount === 0 ? (
        <div className="workspace-empty-state compact">
          <p>No {filter === "task" ? "tasks" : filter === "note" ? "notes" : "lists"} yet.</p>
          <div className="workspace-empty-actions">
            <button
              type="button"
              className="secondary-button empty-create-btn"
              onClick={() => openComposer(filter as "task" | "note" | "list")}
            >
              <Icon name="add" /> Create one
            </button>
          </div>
        </div>
      ) : (
        <div className="workspace-content">
          {(filter === "all" || filter === "task") && todos.length > 0 && (
            <div className="workspace-category-block">
              {filter === "all" && (
                <div className="workspace-section-header">
                  <div className="section-title">
                    <span>Tasks</span>
                    <span className="section-badge">{todos.length}</span>
                  </div>
                </div>
              )}
              <div className="todo-list">
                {todos.map((todo) => (
                  <TaskItem
                    key={todo.id}
                    todo={todo}
                    tagColors={tagColors}
                    onUpdate={handleUpdateTodo}
                    onDelete={handleDeleteTodo}
                    onTagClick={(tag, rect) => setTagPickerState({ tagKey: tag, rect })}
                    onDragStart={handleDragStart}
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                    onDragEnd={handleDragEnd}
                  />
                ))}
              </div>
            </div>
          )}

          {(filter === "all" || filter === "note") && sortedNotes.length > 0 && (
            <div className="workspace-category-block">
              {filter === "all" && (
                <div className="workspace-section-header">
                  <div className="section-title">
                    <span>Notes</span>
                    <span className="section-badge">{sortedNotes.length}</span>
                  </div>
                </div>
              )}
              <div className="notes-list">
                {sortedNotes.map((note) => (
                  <NoteItem
                    key={note.id}
                    note={note}
                    onUpdate={handleUpdateNote}
                    onDelete={handleDeleteNote}
                  />
                ))}
              </div>
            </div>
          )}

          {(filter === "all" || filter === "list") && lists.length > 0 && (
            <div className="workspace-category-block">
              {filter === "all" && (
                <div className="workspace-section-header">
                  <div className="section-title">
                    <span>Lists</span>
                    <span className="section-badge">{lists.length}</span>
                  </div>
                </div>
              )}
              <div className="lists-list">
                {lists.map((list) => (
                  <ListItem
                    key={list.id}
                    list={list}
                    onUpdate={handleUpdateList}
                    onDelete={handleDeleteList}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tagPickerState && (
        <TagColorPicker
          tagKey={tagPickerState.tagKey}
          initialColor={tagColors[tagPickerState.tagKey] || "#7f1d1d"}
          anchorRect={tagPickerState.rect}
          onColorChange={(tagKey, color) => {
            onUpdateTagColors({
              ...tagColors,
              [tagKey]: color
            });
          }}
          onClose={() => setTagPickerState(null)}
        />
      )}
    </section>
  );
};
