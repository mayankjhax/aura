import React, { useState, useEffect, useRef } from "react";
import { Icon } from "./Icon";

interface ConfirmButtonProps {
  onConfirm: () => void;
  title?: string;
  ariaLabel?: string;
  className?: string;
  confirmText?: string;
}

export const ConfirmButton: React.FC<ConfirmButtonProps> = ({
  onConfirm,
  title = "Delete",
  ariaLabel = "Delete",
  className = "",
  confirmText = "check"
}) => {
  const [confirming, setConfirming] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirming) {
      setConfirming(true);
      timerRef.current = setTimeout(() => {
        setConfirming(false);
      }, 3000);
    } else {
      if (timerRef.current) clearTimeout(timerRef.current);
      setConfirming(false);
      onConfirm();
    }
  };

  return (
    <button
      type="button"
      className={`icon-button danger ${confirming ? "confirm-remove" : ""} ${className}`.trim()}
      title={confirming ? "Click again to confirm" : title}
      aria-label={confirming ? "Confirm delete" : ariaLabel}
      onClick={handleClick}
    >
      <Icon name={confirming ? confirmText : "delete"} />
    </button>
  );
};
