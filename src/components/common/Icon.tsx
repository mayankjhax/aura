import React from "react";

interface IconProps {
  name: string;
  fill?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

export const Icon: React.FC<IconProps> = ({ name, fill = false, className = "", style }) => {
  return (
    <span
      className={`material-symbols-outlined ${fill ? "fill" : ""} ${className}`.trim()}
      style={style}
      aria-hidden="true"
    >
      {name}
    </span>
  );
};
