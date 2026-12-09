import React from "react";
import type { ReminderRule } from "../../shared/types";
import { ToggleSwitch } from "../common/ToggleSwitch";
import { ConfirmButton } from "../common/ConfirmButton";

interface ReminderRuleCardProps {
  rule: ReminderRule;
  onUpdate: (updated: ReminderRule) => void;
  onDelete: (id: string) => void;
}

export const ReminderRuleCard: React.FC<ReminderRuleCardProps> = ({ rule, onUpdate, onDelete }) => {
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
          placeholder="Name, e.g., YouTube break"
          aria-label="Name"
          value={rule.name}
          onChange={(e) => onUpdate({ ...rule, name: e.target.value })}
          required
        />
        <ConfirmButton onConfirm={() => onDelete(rule.id)} title="Delete rule" ariaLabel="Delete rule" />
      </div>

      <textarea
        placeholder="Sites, e.g., *.youtube.com, netflix.com, twitch.tv"
        aria-label="Sites"
        value={rule.patterns}
        onChange={(e) => onUpdate({ ...rule, patterns: e.target.value })}
        required
      />

      <div className="split-fields">
        <label>
          Minutes on site
          <input
            type="number"
            min={1}
            value={rule.intervalMinutes || 20}
            onChange={(e) =>
              onUpdate({
                ...rule,
                intervalMinutes: Math.max(1, parseInt(e.target.value, 10) || 1)
              })
            }
            aria-label="Minutes on site"
            required
          />
        </label>
        <label>
          Break duration (minutes)
          <input
            type="number"
            min={1}
            value={rule.breakMinutes || 5}
            onChange={(e) =>
              onUpdate({
                ...rule,
                breakMinutes: Math.max(1, parseInt(e.target.value, 10) || 1)
              })
            }
            aria-label="Break duration"
            required
          />
        </label>
      </div>
    </form>
  );
};
