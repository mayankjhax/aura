import React from "react";
import type { TimeRule, PeriodType } from "../../shared/types";
import { ToggleSwitch } from "../common/ToggleSwitch";
import { ConfirmButton } from "../common/ConfirmButton";

interface TimeRuleCardProps {
  rule: TimeRule;
  onUpdate: (updated: TimeRule) => void;
  onDelete: (id: string) => void;
}

export const TimeRuleCard: React.FC<TimeRuleCardProps> = ({ rule, onUpdate, onDelete }) => {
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
          placeholder="Name, e.g., Entertainment"
          aria-label="Name"
          value={rule.name}
          onChange={(e) => onUpdate({ ...rule, name: e.target.value })}
          required
        />
        <ConfirmButton onConfirm={() => onDelete(rule.id)} title="Delete rule" ariaLabel="Delete rule" />
      </div>

      <textarea
        placeholder="Sites, e.g., www.youtube.com, www.google.com/search"
        aria-label="Sites"
        value={rule.patterns}
        onChange={(e) => onUpdate({ ...rule, patterns: e.target.value })}
        required
      />

      <div style={{ display: "grid", gap: "0.8rem", gridTemplateColumns: "1fr 1fr 1fr" }}>
        <label>
          Limit (minutes)
          <input
            type="number"
            min={1}
            value={rule.minutes || 30}
            onChange={(e) => onUpdate({ ...rule, minutes: Math.max(1, parseInt(e.target.value, 10) || 1) })}
            aria-label="Minutes"
            required
          />
        </label>
        <label>
          Period
          <select
            value={rule.period || "daily"}
            onChange={(e) => onUpdate({ ...rule, period: e.target.value as PeriodType })}
            aria-label="Period"
          >
            <option value="daily">daily</option>
            <option value="weekly">weekly</option>
            <option value="monthly">monthly</option>
          </select>
        </label>
        <label>
          Scope
          <select
            value={rule.mode || "each"}
            onChange={(e) => onUpdate({ ...rule, mode: e.target.value as "each" | "group" })}
            aria-label="Scope"
          >
            <option value="each">for each website</option>
            <option value="group">for whole group</option>
          </select>
        </label>
      </div>
    </form>
  );
};
