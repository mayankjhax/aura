import { useEffect, useState } from "react";
import { normalizeLatexDelimiters } from "../components/common/RichMarkdown";

const SCIFI_GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&*+/<>[]{}░▒▓";
const MARKDOWN_CONTROL_CHARS = /[\\`$*_~[\]()#]/;

interface TypewriterToken {
  value: string;
  atomic: boolean;
}

function randomGlyph(): string {
  return SCIFI_GLYPHS[Math.floor(Math.random() * SCIFI_GLYPHS.length)];
}

function prefersReducedMotion(): boolean {
  return (
    typeof matchMedia !== "undefined" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function isEscaped(text: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && text[i] === "\\"; i -= 1) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}

/**
 * Splits normalized Markdown+LaTeX text into typewriter tokens where every complete
 * block ($$...$$) or inline ($...$) math formula is treated as a single atomic chunk,
 * while code blocks and normal text type character-by-character.
 */
function tokenizeForTypewriter(rawText: string): TypewriterToken[] {
  const text = normalizeLatexDelimiters(rawText);
  const tokens: TypewriterToken[] = [];
  const len = text.length;
  let i = 0;

  while (i < len) {
    // 1. Fenced code block: type character-by-character so $ inside code isn't treated as math
    if (text.startsWith("```", i) && !isEscaped(text, i)) {
      const end = text.indexOf("```", i + 3);
      const stop = end === -1 ? len : end + 3;
      for (let k = i; k < stop; k += 1) {
        tokens.push({ value: text[k], atomic: false });
      }
      i = stop;
      continue;
    }

    // 2. Inline code span: type character-by-character
    if (text[i] === "`" && !isEscaped(text, i)) {
      let tickCount = 1;
      while (i + tickCount < len && text[i + tickCount] === "`") {
        tickCount += 1;
      }
      const fence = "`".repeat(tickCount);
      const end = text.indexOf(fence, i + tickCount);
      const stop = end === -1 ? i + tickCount : end + tickCount;
      for (let k = i; k < stop; k += 1) {
        tokens.push({ value: text[k], atomic: false });
      }
      i = stop;
      continue;
    }

    // 3. Block math $$...$$ -> single atomic chunk
    if (text[i] === "$" && text[i + 1] === "$" && !isEscaped(text, i)) {
      let search = i + 2;
      let closeIdx = -1;
      while (search < len - 1) {
        if (text[search] === "$" && text[search + 1] === "$" && !isEscaped(text, search)) {
          closeIdx = search;
          break;
        }
        search += 1;
      }
      if (closeIdx !== -1 && closeIdx > i + 2) {
        tokens.push({ value: text.slice(i, closeIdx + 2), atomic: true });
        i = closeIdx + 2;
        continue;
      }
    }

    // 4. Inline math $...$ -> single atomic chunk
    if (
      text[i] === "$" &&
      text[i + 1] !== "$" &&
      !isEscaped(text, i) &&
      i + 1 < len &&
      !/\s/.test(text[i + 1])
    ) {
      let search = i + 1;
      let closeIdx = -1;
      while (search < len) {
        if (text[search] === "\n" && text[search + 1] === "\n") {
          break;
        }
        if (
          text[search] === "$" &&
          text[search + 1] !== "$" &&
          !isEscaped(text, search) &&
          !/\s/.test(text[search - 1])
        ) {
          closeIdx = search;
          break;
        }
        search += 1;
      }
      if (closeIdx !== -1 && closeIdx > i + 1) {
        tokens.push({ value: text.slice(i, closeIdx + 1), atomic: true });
        i = closeIdx + 1;
        continue;
      }
    }

    tokens.push({ value: text[i], atomic: false });
    i += 1;
  }

  return tokens;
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

    const normalizedFull = normalizeLatexDelimiters(text);

    if (instant) {
      setDisplayText(normalizedFull);
      setIsDone(true);
      setIsTyping(false);
      return;
    }

    const tokens = tokenizeForTypewriter(normalizedFull);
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
      const revealed = Math.min(tokens.length, Math.floor(elapsedSec * charsPerSecond));

      if (revealed >= tokens.length) {
        setDisplayText(normalizedFull);
        setIsDone(true);
        setIsTyping(false);
        return;
      }

      setIsTyping(true);

      let prefix = "";
      for (let i = 0; i < revealed; i += 1) {
        prefix += tokens[i].value;
      }

      if (effectiveTail > 0) {
        let safeTailCount = 0;
        for (let i = 0; i < effectiveTail && revealed + i < tokens.length; i += 1) {
          const tok = tokens[revealed + i];
          if (tok.atomic || MARKDOWN_CONTROL_CHARS.test(tok.value)) {
            break;
          }
          safeTailCount += 1;
        }

        if (safeTailCount > 0) {
          if (now - lastScrambleAt > 42 || cachedTail.length !== safeTailCount) {
            lastScrambleAt = now;
            let nextTail = "";
            for (let i = 0; i < safeTailCount; i += 1) {
              const ch = tokens[revealed + i].value;
              nextTail += /\s/.test(ch) ? ch : randomGlyph();
            }
            cachedTail = nextTail;
          }
          setDisplayText(prefix + cachedTail);
        } else {
          setDisplayText(prefix);
        }
      } else {
        setDisplayText(prefix);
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
