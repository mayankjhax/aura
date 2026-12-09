import React from "react";
import type { TabRule } from "../../shared/types";
import { ToggleSwitch } from "../common/ToggleSwitch";
import { ConfirmButton } from "../common/ConfirmButton";

interface TabRuleCardProps {
  rule: TabRule;
  onUpdate: (updated: TabRule) => void;
  onDelete: (id: string) => void;
}

export const TabRuleCard: React.FC<TabRuleCardProps> = ({ rule, onUpdate, onDelete }) => {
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
          placeholder="Name, e.g., Social sites"
          aria-label="Name"
          value={rule.name}
          onChange={(e) => onUpdate({ ...rule, name: e.target.value })}
          required
        />
        <ConfirmButton onConfirm={() => onDelete(rule.id)} title="Delete rule" ariaLabel="Delete rule" />
      </div>

      <textarea
        placeholder="Sites, e.g., x.com, www.google.com/search, *.youtube.com"
        aria-label="Sites"
        value={rule.patterns}
        onChange={(e) => onUpdate({ ...rule, patterns: e.target.value })}
        required
      />

      <div className="split-fields">
        <label>
          Max open tabs
          <input
            type="number"
            min={1}
            value={rule.limit || 1}
            onChange={(e) => onUpdate({ ...rule, limit: Math.max(1, parseInt(e.target.value, 10) || 1) })}
            aria-label="Max open tabs"
            required
          />
        </label>
        <label>
          Count tabs
          <select
            value={rule.mode || "group"}
            onChange={(e) => onUpdate({ ...rule, mode: e.target.value as "each" | "group" })}
            aria-label="Count tabs"
          >
            <option value="group">For whole group</option>
            <option value="each">For each website</option>
          </select>
        </label>
      </div>
    </form>
  );
};
