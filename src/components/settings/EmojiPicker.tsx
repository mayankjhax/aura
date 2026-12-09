import React, { useState, useMemo, useRef, useEffect } from "react";
import { Icon } from "../common/Icon";

const EMOJI_LIST = [
  { emoji: "🎯", tags: "target focus aim bullseye" },
  { emoji: "⚡", tags: "lightning bolt energy flash fast electric" },
  { emoji: "🔥", tags: "fire flame hot streak" },
  { emoji: "🧠", tags: "brain mind think smart focus" },
  { emoji: "💡", tags: "idea lightbulb bulb creative inspiration" },
  { emoji: "🚀", tags: "rocket space launch ship boost" },
  { emoji: "⏱️", tags: "stopwatch timer time clock" },
  { emoji: "⏳", tags: "hourglass time sand wait timer" },
  { emoji: "🔔", tags: "bell alert notification ring" },
  { emoji: "🛡️", tags: "shield protect guard security aura" },
  { emoji: "💻", tags: "laptop computer tech code work developer" },
  { emoji: "📚", tags: "books study read school learn library" },
  { emoji: "📖", tags: "book open read story literature" },
  { emoji: "✏️", tags: "pencil write note draw edit" },
  { emoji: "📝", tags: "memo note document paper write task" },
  { emoji: "📊", tags: "chart graph stats analysis data" },
  { emoji: "💼", tags: "briefcase business work job office" },
  { emoji: "🎧", tags: "headphones music listen audio podcast focus" },
  { emoji: "☕", tags: "coffee cup tea mug morning caffeinated drink" },
  { emoji: "🍵", tags: "tea green matcha drink warm" },
  { emoji: "🌿", tags: "herb leaf plant green nature branch sprout" },
  { emoji: "🌲", tags: "tree pine evergreen forest nature woods" },
  { emoji: "🌸", tags: "flower cherry blossom sakura pink nature" },
  { emoji: "🌊", tags: "wave water ocean sea blue calm" },
  { emoji: "🌙", tags: "moon crescent night dark sleep evening" },
  { emoji: "☀️", tags: "sun sunny bright light day morning" },
  { emoji: "🪴", tags: "plant potted houseplant leaf green" },
  { emoji: "🍀", tags: "clover four leaf luck lucky green" },
  { emoji: "🪐", tags: "saturn planet space ring cosmos" },
  { emoji: "💎", tags: "diamond gem jewel shine precious crystal" },
  { emoji: "✨", tags: "sparkles sparkle star magic shine clean" },
  { emoji: "⭐", tags: "star yellow gold favorite rating" },
  { emoji: "🏆", tags: "trophy award winner champion cup gold" },
  { emoji: "🥇", tags: "first medal gold winner 1st prize" },
  { emoji: "🧘", tags: "meditation yoga zen calm breathe peace" },
  { emoji: "🧊", tags: "ice cube cold chill frozen" },
  { emoji: "🫧", tags: "bubbles bubble water clean soap" },
  { emoji: "🦉", tags: "owl bird night wise smart nature" },
  { emoji: "🦊", tags: "fox animal cute orange smart" },
  { emoji: "🐱", tags: "cat kitten kitty pet animal cute" },
  { emoji: "🐶", tags: "dog puppy pet animal friend cute" },
  { emoji: "🦁", tags: "lion brave wild animal cat king" },
  { emoji: "🐼", tags: "panda bear cute animal calm" },
  { emoji: "🐻", tags: "bear animal forest cute" },
  { emoji: "🐺", tags: "wolf wild pack animal nature" },
  { emoji: "🐬", tags: "dolphin ocean sea swim animal" },
  { emoji: "🐝", tags: "bee honey insect busy worker" },
  { emoji: "🦋", tags: "butterfly nature insect wing pretty" },
  { emoji: "🍅", tags: "tomato pomodoro focus timer red fruit" },
  { emoji: "🥑", tags: "avocado fruit healthy food green" },
  { emoji: "🍎", tags: "apple red fruit food teacher health" },
  { emoji: "🍊", tags: "orange citrus fruit food fresh" },
  { emoji: "🍉", tags: "watermelon melon fruit food summer" }
];

interface EmojiPickerProps {
  currentEmoji: string;
  onSelectEmoji: (emoji: string) => void;
}

export const EmojiPicker: React.FC<EmojiPickerProps> = ({ currentEmoji, onSelectEmoji }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const popupRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
      }
    };

    const handleClickOutside = (e: MouseEvent) => {
      if (popupRef.current && !popupRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleClickOutside);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen]);

  const filteredEmojis = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return EMOJI_LIST;
    return EMOJI_LIST.filter(
      (item) => item.emoji === query || item.tags.toLowerCase().includes(query)
    );
  }, [search]);

  const handleSelect = (emoji: string) => {
    onSelectEmoji(emoji);
    setIsOpen(false);
    setSearch("");
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onSelectEmoji("");
    setIsOpen(false);
  };

  return (
    <div className="emoji-picker-container" ref={popupRef}>
      <button
        type="button"
        className="emoji-badge-btn"
        title="Change extension toolbar icon"
        aria-label="Change extension toolbar icon"
        onClick={() => setIsOpen(!isOpen)}
      >
        {currentEmoji ? (
          <span className="emoji-current-char">{currentEmoji}</span>
        ) : (
          <img src="icons/32.png" alt="Aura icon" className="emoji-default-icon" width="24" height="24" />
        )}
        {currentEmoji && (
          <span
            className="emoji-clear-badge"
            title="Reset to default icon"
            aria-label="Reset to default icon"
            onClick={handleClear}
          >
            <Icon name="close" style={{ fontSize: "12px" }} />
          </span>
        )}
      </button>

      {isOpen && (
        <div className="emoji-popup" role="dialog">
          <input
            ref={searchInputRef}
            type="text"
            className="emoji-search-input"
            placeholder="Search icon or paste emoji..."
            aria-label="Search icon"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && search.trim()) {
                const val = search.trim();
                if (/\p{Extended_Pictographic}/u.test(val)) {
                  const match = val.match(/\p{Extended_Pictographic}+/u);
                  if (match) {
                    handleSelect(match[0]);
                  }
                }
              }
            }}
          />

          <div className="emoji-grid">
            {filteredEmojis.map((item) => (
              <button
                key={item.emoji}
                type="button"
                className="emoji-item-btn"
                title={item.emoji}
                onClick={() => handleSelect(item.emoji)}
              >
                {item.emoji}
              </button>
            ))}
            {filteredEmojis.length === 0 && (
              <div className="emoji-empty-msg">
                No matching emoji found. Type or paste any emoji above!
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
