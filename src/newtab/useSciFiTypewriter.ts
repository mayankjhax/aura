import { useEffect, useState } from "react";

const SCIFI_GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&*+/<>[]{}░▒▓";

function randomGlyph(): string {
  return SCIFI_GLYPHS[Math.floor(Math.random() * SCIFI_GLYPHS.length)];
}

function prefersReducedMotion(): boolean {
  return (
    typeof matchMedia !== "undefined" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

interface SciFiTypewriterOptions {
  text: string;
  active: boolean;
  charsPerSecond?: number;
  delayMs?: number;
  scrambleTail?: number;
  instant?: boolean;
}

export function useSciFiTypewriter({
  text,
  active,
  charsPerSecond = 52,
  delayMs = 0,
  scrambleTail = 2,
  instant = false
}: SciFiTypewriterOptions): {
  displayText: string;
  isTyping: boolean;
  isDone: boolean;
} {
  const [displayText, setDisplayText] = useState<string>("");
  const [isDone, setIsDone] = useState<boolean>(false);
  const [isTyping, setIsTyping] = useState<boolean>(false);

  useEffect(() => {
    if (!active || !text) {
      setDisplayText("");
      setIsDone(false);
      setIsTyping(false);
      return;
    }

    if (instant) {
      setDisplayText(text);
      setIsDone(true);
      setIsTyping(false);
      return;
    }

    const reducedMotion = prefersReducedMotion();
    const effectiveTail = reducedMotion ? 0 : scrambleTail;

    let rafId = 0;
    let startAt: number | null = null;
    let lastScrambleAt = 0;
    let cachedTail = "";

    setDisplayText("");
    setIsDone(false);
    setIsTyping(delayMs === 0);

    const step = (now: number) => {
      if (startAt === null) {
        startAt = now + delayMs;
      }

      if (now < startAt) {
        rafId = requestAnimationFrame(step);
        return;
      }

      const elapsedSec = (now - startAt) / 1000;
      const revealed = Math.min(text.length, Math.floor(elapsedSec * charsPerSecond));

      if (revealed >= text.length) {
        setDisplayText(text);
        setIsDone(true);
        setIsTyping(false);
        return;
      }

      setIsTyping(true);

      if (effectiveTail > 0) {
        const remaining = text.length - revealed;
        const tailLen = Math.min(effectiveTail, remaining);

        if (now - lastScrambleAt > 42 || cachedTail.length !== tailLen) {
          lastScrambleAt = now;
          let nextTail = "";
          for (let i = 0; i < tailLen; i += 1) {
            const ch = text[revealed + i];
            nextTail += /\s/.test(ch) ? ch : randomGlyph();
          }
          cachedTail = nextTail;
        }
        setDisplayText(text.slice(0, revealed) + cachedTail);
      } else {
        setDisplayText(text.slice(0, revealed));
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [text, active, charsPerSecond, delayMs, scrambleTail, instant]);

  return { displayText, isTyping, isDone };
}

const STREAM_CHARS = "0123456789ABCDEF::/\\_-░▒▓";

function buildCipherLine(length: number): string {
  let out = "";
  for (let i = 0; i < length; i += 1) {
    if (i > 0 && i % 9 === 0) {
      out += " ";
    } else {
      out += STREAM_CHARS[Math.floor(Math.random() * STREAM_CHARS.length)];
    }
  }
  return out;
}

/**
 * Generates an animated sci-fi cipher typing stream while waiting for an API response.
 */
export function useSciFiLoadingStream(active: boolean, topic: string): {
  statusLine: string;
  primaryLine: string;
  secondaryLine: string;
  optionStreams: [string, string, string, string];
} {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!active) {
      setTick(0);
      return;
    }

    const interval = window.setInterval(() => {
      setTick((t) => t + 1);
    }, 65);

    return () => window.clearInterval(interval);
  }, [active]);

  const stages = [
    `LINKING GEMINI UPLINK`,
    topic ? `TARGETING TOPIC // ${topic.toUpperCase()}` : `SAMPLING TOPIC MATRIX`,
    `SYNTHESIZING QUERY PACKET`,
    `DECODING 4-OPTION SIGNAL`
  ];

  const stageIndex = Math.min(stages.length - 1, Math.floor(tick / 14));
  const fullStatus = stages[stageIndex];
  const stageTick = tick % 14;
  const typedStatusLen = Math.min(fullStatus.length, Math.max(4, stageTick * 4));
  const statusLine =
    stageIndex === stages.length - 1
      ? fullStatus
      : fullStatus.slice(0, typedStatusLen);

  const primaryMax = 52;
  const primaryLen = Math.min(primaryMax, 10 + ((tick * 3) % (primaryMax - 8)));
  const secondaryMax = 36;
  const secondaryLen = Math.min(secondaryMax, 6 + ((tick * 2) % (secondaryMax - 4)));

  if (prefersReducedMotion()) {
    return {
      statusLine: topic ? `SYNTHESIZING // ${topic.toUpperCase()}` : "SYNTHESIZING QUESTION",
      primaryLine: "Preparing question payload...",
      secondaryLine: "",
      optionStreams: ["...", "...", "...", "..."]
    };
  }

  return {
    statusLine,
    primaryLine: buildCipherLine(primaryLen),
    secondaryLine: buildCipherLine(secondaryLen),
    optionStreams: [
      buildCipherLine(18 + (tick % 8)),
      buildCipherLine(22 + ((tick + 3) % 7)),
      buildCipherLine(16 + ((tick + 5) % 9)),
      buildCipherLine(20 + ((tick + 2) % 8))
    ]
  };
}
