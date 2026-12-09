import React, { useState, useEffect } from "react";
import type { FocusModeSettings, FocusUsageData, Todo, Note, List, TagColors } from "../../shared/types";
import { ToggleSwitch } from "../common/ToggleSwitch";
import { Icon } from "../common/Icon";
import { FocusChart } from "./FocusChart";
import { WorkspacePanel } from "../workspace/WorkspacePanel";
import { formatDuration, getSevenDateKeys, formatWeekRangeLabel } from "../../shared/time";

interface FocusPanelProps {
  focusMode: FocusModeSettings;
  focusUsage: FocusUsageData;
  theme: "dark" | "light";
  todos: Todo[];
  notes: Note[];
  lists: List[];
  tagColors: TagColors;
  onUpdateFocusMode: (next: FocusModeSettings) => void;
  onUpdateTodos: (todos: Todo[]) => void;
  onUpdateNotes: (notes: Note[]) => void;
  onUpdateLists: (lists: List[]) => void;
  onUpdateTagColors: (tagColors: TagColors) => void;
  onFlushFocus: () => Promise<void>;
}

export const FocusPanel: React.FC<FocusPanelProps> = ({
  focusMode,
  focusUsage,
  theme,
  todos,
  notes,
  lists,
  tagColors,
  onUpdateFocusMode,
  onUpdateTodos,
  onUpdateNotes,
  onUpdateLists,
  onUpdateTagColors,
  onFlushFocus
}) => {
  const [weekOffset, setWeekOffset] = useState(0);

  const days = getSevenDateKeys(weekOffset);
  const todayKeyStr = getSevenDateKeys(0)[6];
  const focusedTodayMs = focusUsage[todayKeyStr] || 0;

  const handleToggle = async (enabled: boolean) => {
    onUpdateFocusMode({
      ...focusMode,
      enabled
    });
    await onFlushFocus();
  };

  const handlePatternsChange = (patterns: string) => {
    onUpdateFocusMode({
      ...focusMode,
      patterns
    });
  };

  return (
    <>
      <section className="panel focus-panel">
        <div className="panel-heading">
          <div>
            <h2>Focus mode</h2>
            <p>Block selected websites while focus mode is turned on.</p>
          </div>
          {/* Note: The "Off" text beside the switch has been removed as requested */}
          <ToggleSwitch
            id="focusModeEnabled"
            checked={Boolean(focusMode.enabled)}
            onChange={handleToggle}
            ariaLabel="Focus mode"
          />
        </div>

        <textarea
          id="focusModePatterns"
          placeholder="Sites to block, e.g., x.com, reddit.com, *.youtube.com"
          aria-label="Focus mode blocked sites"
          value={focusMode.patterns || ""}
          onChange={(e) => handlePatternsChange(e.target.value)}
        />

        <div className="focus-stats">
          <div className="focus-stats-header">
            <div className="focus-total">
              <span>Focused today</span>
              <strong id="focusToday">{formatDuration(focusedTodayMs)}</strong>
            </div>
            <div className="week-nav">
              <button
                type="button"
                className="week-nav-btn"
                title="Previous week"
                aria-label="Previous week"
                onClick={() => setWeekOffset(weekOffset + 1)}
              >
                <Icon name="chevron_left" />
              </button>
              <span className="week-nav-label">
                {formatWeekRangeLabel(days, weekOffset)}
              </span>
              <button
                type="button"
                className="week-nav-btn"
                title="Next week"
                aria-label="Next week"
                disabled={weekOffset === 0}
                onClick={() => setWeekOffset(Math.max(0, weekOffset - 1))}
              >
                <Icon name="chevron_right" />
              </button>
            </div>
          </div>

          <div className="focus-graph" aria-label="Focus time this week">
            <FocusChart focusUsage={focusUsage} weekOffset={weekOffset} theme={theme} />
          </div>
        </div>
      </section>

      <WorkspacePanel
        todos={todos}
        notes={notes}
        lists={lists}
        tagColors={tagColors}
        onUpdateTodos={onUpdateTodos}
        onUpdateNotes={onUpdateNotes}
        onUpdateLists={onUpdateLists}
        onUpdateTagColors={onUpdateTagColors}
      />
    </>
  );
};
