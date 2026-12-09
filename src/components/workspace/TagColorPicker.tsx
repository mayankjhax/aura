import React, { useEffect, useRef } from "react";

interface TagColorPickerProps {
  tagKey: string;
  initialColor: string;
  anchorRect: DOMRect | null;
  onColorChange: (tagKey: string, color: string) => void;
  onClose: () => void;
}

export const TagColorPicker: React.FC<TagColorPickerProps> = ({
  tagKey,
  initialColor,
  anchorRect,
  onColorChange,
  onClose
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = () => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  const queueHide = () => {
    clearTimer();
    hideTimerRef.current = setTimeout(() => {
      onClose();
    }, 450);
  };

  useEffect(() => {
    return () => clearTimer();
  }, []);

  if (!anchorRect) return null;

  const maxLeft = Math.max(8, window.innerWidth - 168);
  const left = `${Math.max(8, Math.min(maxLeft, anchorRect.left + window.scrollX))}px`;
  const top = `${anchorRect.bottom + window.scrollY + 2}px`;

  return (
    <div
      ref={containerRef}
      className="tag-color-control"
      style={{ left, top }}
      onPointerEnter={clearTimer}
      onPointerLeave={queueHide}
    >
      <span>Tag color</span>
      <input
        type="color"
        aria-label="Tag color"
        value={initialColor}
        onChange={(e) => onColorChange(tagKey, e.target.value)}
      />
    </div>
  );
};
