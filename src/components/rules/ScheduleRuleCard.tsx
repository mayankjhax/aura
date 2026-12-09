import React from "react";
import type { ScheduleRule } from "../../shared/types";
import { ToggleSwitch } from "../common/ToggleSwitch";
import { ConfirmButton } from "../common/ConfirmButton";

interface ScheduleRuleCardProps {
  rule: ScheduleRule;
  onUpdate: (updated: ScheduleRule) => void;
  onDelete: (id: string) => void;
}

const WEEKDAYS = [
  { val: 1, label: "Mon" },
  { val: 2, label: "Tue" },
  { val: 3, label: "Wed" },
  { val: 4, label: "Thu" },
  { val: 5, label: "Fri" },
  { val: 6, label: "Sat" },
  { val: 0, label: "Sun" }
];

export const ScheduleRuleCard: React.FC<ScheduleRuleCardProps> = ({ rule, onUpdate, onDelete }) => {
  const currentDays = Array.isArray(rule.days) ? rule.days : [1, 2, 3, 4, 5];

  const handleDayToggle = (dayVal: number) => {
    const nextDays = currentDays.includes(dayVal)
      ? currentDays.filter((d) => d !== dayVal)
      : [...currentDays, dayVal];
    onUpdate({ ...rule, days: nextDays });
  };

  return (
    <form className="rule-card" onSubmit={(e) => e.preventDefault()}>
      <div className="rule-header-row">
        <ToggleSwitch
          checked={rule.enabled !== false}
          onChange={(enabled) => onUpdate({ ...rule, enabled })}
          title="Toggle enabled/disabled"
        />
        <input
          className="rule-name-input"
          placeholder="Name, e.g., Study resources"
          aria-label="Name"
          value={rule.name}
          onChange={(e) => onUpdate({ ...rule, name: e.target.value })}
          required
        />
        <ConfirmButton onConfirm={() => onDelete(rule.id)} title="Delete rule" ariaLabel="Delete rule" />
      </div>

      <textarea
        placeholder="Allowed sites, e.g., docs.google.com, *.coursera.org"
        aria-label="Allowed sites"
        value={rule.patterns}
        onChange={(e) => onUpdate({ ...rule, patterns: e.target.value })}
        required
      />

      <fieldset className="weekday-picker">
        <legend>Allowed weekdays</legend>
        {WEEKDAYS.map(({ val, label }) => (
          <label key={val} className="inline-check">
            <input
              type="checkbox"
              checked={currentDays.includes(val)}
              onChange={() => handleDayToggle(val)}
            />
            {label}
          </label>
        ))}
      </fieldset>

      <div className="split-fields" style={{ marginTop: "0.8rem" }}>
        <label>
          Start time
          <input
            type="time"
            value={rule.startTime || "09:00"}
            onChange={(e) => onUpdate({ ...rule, startTime: e.target.value })}
            aria-label="Start time"
            required
          />
        </label>
        <label>
          End time
          <input
            type="time"
            value={rule.endTime || "17:00"}
            onChange={(e) => onUpdate({ ...rule, endTime: e.target.value })}
            aria-label="End time"
            required
          />
        </label>
      </div>
    </form>
  );
};
