import React from "react";
import type { Settings, TabRule, TimeRule, ScheduleRule, ReminderRule } from "../../shared/types";
import { TabRuleCard } from "./TabRuleCard";
import { TimeRuleCard } from "./TimeRuleCard";
import { ScheduleRuleCard } from "./ScheduleRuleCard";
import { ReminderRuleCard } from "./ReminderRuleCard";
import { Icon } from "../common/Icon";
import { ToggleSwitch } from "../common/ToggleSwitch";
import { createUUID } from "../../shared/uuid";
import { parseTabLimitInput } from "../../shared/patterns";

interface RulesPanelProps {
  settings: Settings;
  onUpdateSettings: (next: Settings) => void;
}

export const RulesPanel: React.FC<RulesPanelProps> = ({ settings, onUpdateSettings }) => {
  // Global tab limits
  const handlePerWindowChange = (val: string) => {
    onUpdateSettings({
      ...settings,
      maxTabsPerWindow: parseTabLimitInput(val)
    });
  };

  const handleTotalTabsChange = (val: string) => {
    onUpdateSettings({
      ...settings,
      maxTabsTotal: parseTabLimitInput(val)
    });
  };

  const handleSingleNewTabToggle = (enabled: boolean) => {
    onUpdateSettings({
      ...settings,
      singleNewTabOnly: enabled
    });
  };

  // Tab limit rules
  const handleAddTabRule = () => {
    const newRule: TabRule = {
      id: createUUID(),
      name: "",
      patterns: "",
      limit: 1,
      mode: "group",
      enabled: true
    };
    onUpdateSettings({
      ...settings,
      tabLimits: [...(settings.tabLimits || []), newRule]
    });
  };

  const handleUpdateTabRule = (updated: TabRule) => {
    onUpdateSettings({
      ...settings,
      tabLimits: (settings.tabLimits || []).map((r) => (r.id === updated.id ? updated : r))
    });
  };

  const handleDeleteTabRule = (id: string) => {
    onUpdateSettings({
      ...settings,
      tabLimits: (settings.tabLimits || []).filter((r) => r.id !== id)
    });
  };

  // Time limit rules
  const handleAddTimeRule = () => {
    const newRule: TimeRule = {
      id: createUUID(),
      name: "",
      patterns: "",
      minutes: 30,
      period: "daily",
      mode: "each",
      enabled: true
    };
    onUpdateSettings({
      ...settings,
      timeLimits: [...(settings.timeLimits || []), newRule]
    });
  };

  const handleUpdateTimeRule = (updated: TimeRule) => {
    onUpdateSettings({
      ...settings,
      timeLimits: (settings.timeLimits || []).map((r) => (r.id === updated.id ? updated : r))
    });
  };

  const handleDeleteTimeRule = (id: string) => {
    onUpdateSettings({
      ...settings,
      timeLimits: (settings.timeLimits || []).filter((r) => r.id !== id)
    });
  };

  // Schedule rules
  const handleAddScheduleRule = () => {
    const newRule: ScheduleRule = {
      id: createUUID(),
      name: "",
      patterns: "",
      days: [1, 2, 3, 4, 5],
      startTime: "09:00",
      endTime: "17:00",
      enabled: true
    };
    onUpdateSettings({
      ...settings,
      allowedSchedules: [...(settings.allowedSchedules || []), newRule]
    });
  };

  const handleUpdateScheduleRule = (updated: ScheduleRule) => {
    onUpdateSettings({
      ...settings,
      allowedSchedules: (settings.allowedSchedules || []).map((r) => (r.id === updated.id ? updated : r))
    });
  };

  const handleDeleteScheduleRule = (id: string) => {
    onUpdateSettings({
      ...settings,
      allowedSchedules: (settings.allowedSchedules || []).filter((r) => r.id !== id)
    });
  };

  // Reminder rules
  const handleAddReminderRule = () => {
    const newRule: ReminderRule = {
      id: createUUID(),
      name: "",
      patterns: "",
      intervalMinutes: 20,
      breakMinutes: 5,
      enabled: true
    };
    onUpdateSettings({
      ...settings,
      reminders: [...(settings.reminders || []), newRule]
    });
  };

  const handleUpdateReminderRule = (updated: ReminderRule) => {
    onUpdateSettings({
      ...settings,
      reminders: (settings.reminders || []).map((r) => (r.id === updated.id ? updated : r))
    });
  };

  const handleDeleteReminderRule = (id: string) => {
    onUpdateSettings({
      ...settings,
      reminders: (settings.reminders || []).filter((r) => r.id !== id)
    });
  };

  const tabLimits = settings.tabLimits || [];
  const timeLimits = settings.timeLimits || [];
  const schedules = settings.allowedSchedules || [];
  const reminders = settings.reminders || [];

  return (
    <div className="rules-container">
      {/* Tab Limits */}
      <article className="panel">
        <div className="panel-heading">
          <div>
            <h2>Tab limits</h2>
            <p>Close overflow tabs globally or for specific sites.</p>
          </div>
          <button
            type="button"
            className="icon-button add-button"
            title="Add tab limit rule"
            aria-label="Add tab limit rule"
            onClick={handleAddTabRule}
          >
            <Icon name="add" />
          </button>
        </div>

        <div className="split-fields" style={{ marginBottom: "1rem" }}>
          <label>
            Max tabs per window
            <input
              type="number"
              min={1}
              placeholder="e.g. 10"
              aria-label="Max tabs per window"
              value={settings.maxTabsPerWindow ?? ""}
              onChange={(e) => handlePerWindowChange(e.target.value)}
            />
          </label>
          <label>
            Max tabs total
            <input
              type="number"
              min={1}
              placeholder="e.g. 30"
              aria-label="Max tabs total"
              value={settings.maxTabsTotal ?? ""}
              onChange={(e) => handleTotalTabsChange(e.target.value)}
            />
          </label>
        </div>

        <div className="rule-toggle-row">
          <div>
            <div className="rule-toggle-title">Only allow one new tab at a time</div>
            <p className="rule-toggle-desc">
              Close extra new tabs and switch back to your existing new tab.
            </p>
          </div>
          <ToggleSwitch
            id="singleNewTabOnly"
            checked={Boolean(settings.singleNewTabOnly)}
            onChange={handleSingleNewTabToggle}
            ariaLabel="Only allow one new tab at a time"
          />
        </div>

        {tabLimits.length === 0 ? (
          <p className="empty-state">No rules yet.</p>
        ) : (
          tabLimits.map((rule) => (
            <TabRuleCard
              key={rule.id}
              rule={rule}
              onUpdate={handleUpdateTabRule}
              onDelete={handleDeleteTabRule}
            />
          ))
        )}
      </article>

      {/* Time Limits */}
      <article className="panel">
        <div className="panel-heading">
          <div>
            <h2>Time limits</h2>
            <p>Redirect sites once their daily, weekly, or monthly budget is used.</p>
          </div>
          <button
            type="button"
            className="icon-button add-button"
            title="Add time limit rule"
            aria-label="Add time limit rule"
            onClick={handleAddTimeRule}
          >
            <Icon name="add" />
          </button>
        </div>

        {timeLimits.length === 0 ? (
          <p className="empty-state">No rules yet.</p>
        ) : (
          timeLimits.map((rule) => (
            <TimeRuleCard
              key={rule.id}
              rule={rule}
              onUpdate={handleUpdateTimeRule}
              onDelete={handleDeleteTimeRule}
            />
          ))
        )}
      </article>

      {/* Allowed Schedules */}
      <article className="panel">
        <div className="panel-heading">
          <div>
            <h2>Allowed schedules</h2>
            <p>Allow selected site groups only on chosen weekdays and local times.</p>
          </div>
          <button
            type="button"
            className="icon-button add-button"
            title="Add schedule rule"
            aria-label="Add schedule rule"
            onClick={handleAddScheduleRule}
          >
            <Icon name="add" />
          </button>
        </div>

        {schedules.length === 0 ? (
          <p className="empty-state">No rules yet.</p>
        ) : (
          schedules.map((rule) => (
            <ScheduleRuleCard
              key={rule.id}
              rule={rule}
              onUpdate={handleUpdateScheduleRule}
              onDelete={handleDeleteScheduleRule}
            />
          ))
        )}
      </article>

      {/* Reminders */}
      <article className="panel">
        <div className="panel-heading">
          <div>
            <h2>Reminders</h2>
            <p>Pause playing media and show a break reminder after spending time on specific sites.</p>
          </div>
          <button
            type="button"
            className="icon-button add-button"
            title="Add reminder rule"
            aria-label="Add reminder rule"
            onClick={handleAddReminderRule}
          >
            <Icon name="add" />
          </button>
        </div>

        {reminders.length === 0 ? (
          <p className="empty-state">No rules yet.</p>
        ) : (
          reminders.map((rule) => (
            <ReminderRuleCard
              key={rule.id}
              rule={rule}
              onUpdate={handleUpdateReminderRule}
              onDelete={handleDeleteReminderRule}
            />
          ))
        )}
      </article>
    </div>
  );
};
