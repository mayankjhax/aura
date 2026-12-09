import React from "react";

interface ToggleSwitchProps {
  id?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  title?: string;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
}

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  id,
  checked,
  onChange,
  title,
  ariaLabel,
  className = "",
  disabled = false
}) => {
  return (
    <label
      className={`toggle-switch ${className}`.trim()}
      title={title}
      style={{ cursor: disabled ? "not-allowed" : "pointer" }}
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={ariaLabel || title || "Toggle"}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="toggle-track" aria-hidden="true" />
    </label>
  );
};
