import {
  evaluateArticleQuizScore,
  type ArticleQuizQuestion,
  type GeneratedArticleQuiz
} from "../shared/quiz";
import type { ThemeMode } from "../shared/types";

interface ExtractedArticle {
  title: string;
  url: string;
  content: string;
  topAnchorParent: HTMLElement;
  topAnchorBefore: Node | null;
  constrainedWidth: boolean;
}

interface GenerateQuizResponse {
  ok: boolean;
  quiz?: GeneratedArticleQuiz;
  theme?: ThemeMode;
  error?: string;
}

const HOST_ATTR = "data-aura-article-quiz";
const NOISE_PATTERN =
  /\b(comment|comments|comment-list|disqus|related|recommended|recirc|newsletter|subscribe|signup|sidebar|share|social|cookie|consent|advert|ad-slot|promo|popup|modal|breadcrumb|author-bio|byline-bio|footer|navbar|masthead|menu|pagination|pager)\b/i;
const ARTICLE_POSITIVE_PATTERN =
  /\b(article|post|entry|story|prose|markdown|content-body|article-body|article-content|post-content|entry-content|mw-parser-output|main-content)\b/i;

const IGNORED_TAGS = new Set([
  "NAV",
  "HEADER",
  "FOOTER",
  "ASIDE",
  "FORM",
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "IFRAME",
  "SVG",
  "CANVAS",
  "TEMPLATE",
  "DIALOG",
  "BUTTON",
  "INPUT",
  "SELECT",
  "TEXTAREA"
]);

const IGNORED_ROLES = new Set([
  "navigation",
  "banner",
  "contentinfo",
  "complementary",
  "search",
  "dialog"
]);

const OPTION_LETTERS = ["A", "B", "C", "D"] as const;

interface QuizState {
  status: "loading" | "ready" | "error";
  article: ExtractedArticle | null;
  quiz: GeneratedArticleQuiz | null;
  error: string;
  theme: ThemeMode;
  topCollapsed: boolean;
  answers: Record<number, number>;
  currentQuestionIndex: number;
  showingResults: boolean;
  confettiFired: boolean;
  modalOpen: boolean;
}

let initialized = false;
let activeUrl = "";
let navWatcherId: number | null = null;
let popstateHandler: (() => void) | null = null;
let escapeModalHandler: ((e: KeyboardEvent) => void) | null = null;
let requestCounter = 0;

let topHost: HTMLElement | null = null;
let modalHost: HTMLElement | null = null;

let materialFontLoaded = false;
let materialFontPromise: Promise<boolean> | null = null;

let state: QuizState = {
  status: "loading",
  article: null,
  quiz: null,
  error: "",
  theme: "system",
  topCollapsed: false,
  answers: {},
  currentQuestionIndex: 0,
  showingResults: false,
  confettiFired: false,
  modalOpen: false
};

export function initArticleQuiz(): void {
  if (initialized) return;
  if (typeof window === "undefined" || window.top !== window.self) return;
  initialized = true;

  window.addEventListener("pagehide", unlockPageScroll);

  if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message?.type === "AURA_START_ARTICLE_QUIZ") {
        startArticleQuiz(Boolean(message.forceRegenerate));
        sendResponse({ ok: true });
        return false;
      }
      return false;
    });
  }
}

function resolveTheme(preference: ThemeMode): "dark" | "light" {
  if (preference === "dark") return "dark";
  if (preference === "light") return "light";
  const systemDark =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  return systemDark ? "dark" : "light";
}

function isAuraElement(el: Element | null): boolean {
  return Boolean(el && el.closest(`[${HOST_ATTR}]`));
}

function isVisibleElement(el: Element): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.hidden || el.getAttribute("aria-hidden") === "true") return false;
  const style = window.getComputedStyle(el);
  if (
    style.display === "none" ||
    style.visibility === "hidden" ||
    parseFloat(style.opacity || "1") === 0
  ) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function isNoiseElement(el: Element, allowSemanticMain = false): boolean {
  if (isAuraElement(el)) return true;
  if (IGNORED_TAGS.has(el.tagName)) return true;

  const role = (el.getAttribute("role") || "").toLowerCase();
  if (IGNORED_ROLES.has(role)) return true;
  if (el.getAttribute("aria-hidden") === "true") return true;

  if (
    allowSemanticMain &&
    (el.tagName === "ARTICLE" || el.tagName === "MAIN" || role === "main")
  ) {
    return false;
  }

  const classAndId = `${typeof el.className === "string" ? el.className : ""} ${el.id || ""}`;
  return NOISE_PATTERN.test(classAndId);
}

function isInsideNoiseSubtree(el: Element, stopAt: Element): boolean {
  let curr: Element | null = el;
  while (curr && curr !== stopAt) {
    if (isNoiseElement(curr, false)) return true;
    curr = curr.parentElement;
  }
  return false;
}

function getLinkDensity(el: Element): number {
  const textLen = (el.textContent || "").trim().length;
  if (textLen === 0) return 1;
  let linkLen = 0;
  el.querySelectorAll("a").forEach((a) => {
    linkLen += (a.textContent || "").trim().length;
  });
  return linkLen / textLen;
}

function getSubstantialProseBlocks(container: Element): HTMLElement[] {
  const candidates = Array.from(
    container.querySelectorAll<HTMLElement>("p, blockquote, pre, ul, ol")
  );

  const blocks: HTMLElement[] = [];
  for (const el of candidates) {
    if (isAuraElement(el)) continue;
    if (isInsideNoiseSubtree(el, container)) continue;
    if (!isVisibleElement(el)) continue;

    if (
      el.parentElement &&
      el.parentElement !== container &&
      el.parentElement.closest("blockquote, li") &&
      container.contains(el.parentElement.closest("blockquote, li"))
    ) {
      continue;
    }

    const text = (el.textContent || "").replace(/\s+/g, " ").trim();
    const minLen = el.tagName === "P" ? 45 : 65;
    if (text.length < minLen) continue;
    if (getLinkDensity(el) > 0.55) continue;

    blocks.push(el);
  }

  return blocks;
}

function scoreContainer(el: HTMLElement): { score: number; proseChars: number; blocks: number } {
  if (isNoiseElement(el, true) || !isVisibleElement(el)) {
    return { score: 0, proseChars: 0, blocks: 0 };
  }

  const blocks = getSubstantialProseBlocks(el);
  if (blocks.length === 0) {
    return { score: 0, proseChars: 0, blocks: 0 };
  }

  let proseChars = 0;
  for (const block of blocks) {
    const len = (block.textContent || "").replace(/\s+/g, " ").trim().length;
    proseChars += block.tagName === "P" ? len : Math.round(len * 0.7);
  }

  let multiplier = 1;
  if (el.tagName === "ARTICLE") multiplier *= 1.3;
  if (el.tagName === "MAIN" || el.getAttribute("role") === "main") multiplier *= 1.18;

  const classAndId = `${typeof el.className === "string" ? el.className : ""} ${el.id || ""}`;
  if (ARTICLE_POSITIVE_PATTERN.test(classAndId)) {
    multiplier *= 1.18;
  }

  if (el === document.body) {
    multiplier *= 0.6;
  }

  return {
    score: proseChars * multiplier,
    proseChars,
    blocks: blocks.length
  };
}

function drillDownTightestContainer(root: HTMLElement, rootProseChars: number): HTMLElement {
  let current = root;
  let currentProseChars = rootProseChars;

  for (let depth = 0; depth < 8; depth += 1) {
    let bestChild: HTMLElement | null = null;
    let bestChildChars = 0;

    for (const child of Array.from(current.children)) {
      if (!(child instanceof HTMLElement)) continue;
      if (isNoiseElement(child, true) || !isVisibleElement(child)) continue;

      const stats = scoreContainer(child);
      if (stats.blocks >= 2 && stats.proseChars >= currentProseChars * 0.82) {
        if (stats.proseChars > bestChildChars) {
          bestChild = child;
          bestChildChars = stats.proseChars;
        }
      }
    }

    if (!bestChild) break;
    current = bestChild;
    currentProseChars = bestChildChars;
  }

  return current;
}

function isLayoutSafeForInline(el: HTMLElement): boolean {
  const style = window.getComputedStyle(el);
  const display = style.display;
  if (
    display === "inline" ||
    display === "inline-block" ||
    display === "inline-flex" ||
    display === "inline-grid" ||
    display === "table" ||
    display === "table-row" ||
    display === "table-cell"
  ) {
    return false;
  }
  if (display === "flex" && !style.flexDirection.startsWith("column")) {
    return false;
  }
  if (display === "grid") {
    // Single-column grids with no named grid areas behave like normal vertical stacks
    const areas = (style.gridTemplateAreas || "none").trim();
    const cols = (style.gridTemplateColumns || "").trim();
    const trackCount = cols && cols !== "none" ? cols.split(/\s+/).length : 1;
    if (areas !== "none" || trackCount > 1) {
      return false;
    }
  }
  const rect = el.getBoundingClientRect();
  return rect.width >= 240;
}

function extractCleanTextFromElement(source: Element): string {
  const clone = source.cloneNode(true) as Element;

  clone
    .querySelectorAll(
      `[${HOST_ATTR}], script, style, noscript, iframe, svg, canvas, template, nav, aside, footer, form, button, input, select, textarea, [aria-hidden="true"]`
    )
    .forEach((node) => node.remove());

  Array.from(clone.querySelectorAll("*")).forEach((node) => {
    if (!node.isConnected) return;
    if (isNoiseElement(node, true)) {
      node.remove();
    }
  });

  const blocks: string[] = [];
  const blockNodes = clone.querySelectorAll("h1, h2, h3, h4, p, li, blockquote, pre");
  let lastLine = "";

  blockNodes.forEach((node) => {
    if (node.tagName === "P" && node.closest("li, blockquote")) return;
    const text = (node.textContent || "").replace(/\s+/g, " ").trim();
    if (!text) return;
    if (node.tagName === "LI" && text.length < 15) return;
    if (text === lastLine) return;
    lastLine = text;
    blocks.push(text);
  });

  if (blocks.length >= 3) {
    return blocks.join("\n\n");
  }

  return (clone.textContent || "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function isValidArticleTitleHeading(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  if (isAuraElement(el)) return false;
  if (!isVisibleElement(el)) return false;
  if (el.closest('nav, [role="navigation"], aside, footer')) return false;
  const text = (el.textContent || "").replace(/\s+/g, " ").trim();
  return text.length >= 3;
}

function rankHeadingCandidates(headings: HTMLElement[]): HTMLElement {
  const sorted = [...headings].sort((a, b) => {
    // Prefer headings that are not purely a navbar/brand link
    const aIsPureLink =
      a.querySelector("a") !== null &&
      (a.querySelector("a")?.textContent || "").trim().length >=
        (a.textContent || "").trim().length * 0.9;
    const bIsPureLink =
      b.querySelector("a") !== null &&
      (b.querySelector("a")?.textContent || "").trim().length >=
        (b.textContent || "").trim().length * 0.9;
    if (aIsPureLink !== bIsPureLink) return aIsPureLink ? 1 : -1;

    const sizeDiff =
      parseFloat(window.getComputedStyle(b).fontSize || "0") -
      parseFloat(window.getComputedStyle(a).fontSize || "0");
    if (Math.abs(sizeDiff) > 2) return sizeDiff;

    return (b.textContent || "").trim().length - (a.textContent || "").trim().length;
  });
  return sorted[0];
}

function findArticleTitleElement(container: HTMLElement | null): HTMLElement | null {
  // 1. Direct h1 inside the detected article container
  if (container) {
    const insideContainer = Array.from(container.querySelectorAll("h1")).filter(
      isValidArticleTitleHeading
    );
    if (insideContainer.length > 0) return rankHeadingCandidates(insideContainer);

    // 2. h1 inside the enclosing <article>, <main>, or [role="main"] (e.g. header above body)
    const semanticRoot = container.closest('article, main, [role="main"]');
    if (semanticRoot) {
      const insideSemantic = Array.from(semanticRoot.querySelectorAll("h1")).filter(
        isValidArticleTitleHeading
      );
      if (insideSemantic.length > 0) return rankHeadingCandidates(insideSemantic);
    }

    // 3. h1 in a preceding sibling block near the article container (common in blogs/CMS)
    let cursor: HTMLElement | null = container;
    for (let depth = 0; depth < 4 && cursor; depth += 1) {
      let prev = cursor.previousElementSibling;
      while (prev) {
        const matches: HTMLElement[] = [];
        if (prev.tagName === "H1" && isValidArticleTitleHeading(prev)) {
          matches.push(prev);
        }
        for (const h1 of Array.from(prev.querySelectorAll("h1"))) {
          if (isValidArticleTitleHeading(h1)) matches.push(h1);
        }
        if (matches.length > 0) return rankHeadingCandidates(matches);
        prev = prev.previousElementSibling;
      }
      cursor = cursor.parentElement;
    }
  }

  // 4. Semantic main h1 or prominent page h1
  const preferredSelectors = ['article h1', 'main h1', '[role="main"] h1', 'h1'];
  for (const selector of preferredSelectors) {
    const valid = Array.from(document.querySelectorAll(selector)).filter(
      isValidArticleTitleHeading
    );
    if (valid.length > 0) {
      return rankHeadingCandidates(valid);
    }
  }

  return null;
}

function resolveAnchorAboveElement(
  el: HTMLElement
): { parent: HTMLElement; before: Node; constrainedWidth: boolean } | null {
  let anchor: HTMLElement = el;
  while (anchor.parentElement && anchor.parentElement !== document.documentElement) {
    const parent: HTMLElement = anchor.parentElement;
    if (isLayoutSafeForInline(parent)) {
      const parentWidth = parent.getBoundingClientRect().width;
      const elWidth = el.getBoundingClientRect().width;
      const constrainedWidth =
        parent === document.body || (parentWidth > 960 && elWidth > 0 && elWidth < parentWidth * 0.85);
      return { parent, before: anchor, constrainedWidth };
    }
    if (parent === document.body) {
      return { parent: document.body, before: anchor, constrainedWidth: true };
    }
    anchor = parent;
  }
  return null;
}

function findArticleTitle(titleEl: HTMLElement | null): string {
  const fromHeading = (titleEl?.textContent || "").replace(/\s+/g, " ").trim();
  if (fromHeading.length >= 3) {
    return fromHeading.slice(0, 160);
  }
  const fromDoc = (document.title || "").replace(/\s+/g, " ").trim();
  return fromDoc ? fromDoc.slice(0, 160) : "This article";
}

function extractArticle(): ExtractedArticle {
  const candidateSet = new Set<HTMLElement>();

  document
    .querySelectorAll<HTMLElement>(
      'article, main, [role="main"], .post-content, .entry-content, .article-content, .article-body, #mw-content-text .mw-parser-output, .prose, .markdown-body'
    )
    .forEach((el) => candidateSet.add(el));

  const allParagraphs = Array.from(document.querySelectorAll<HTMLElement>("p"));
  for (const p of allParagraphs) {
    if (isAuraElement(p)) continue;
    const text = (p.textContent || "").trim();
    if (text.length < 70 || getLinkDensity(p) > 0.5) continue;
    if (p.parentElement) candidateSet.add(p.parentElement);
    if (p.parentElement?.parentElement) candidateSet.add(p.parentElement.parentElement);
  }

  let bestEl: HTMLElement | null = null;
  let bestScore = 0;
  let bestProseChars = 0;

  for (const candidate of candidateSet) {
    if (candidate === document.documentElement || candidate === document.body) continue;
    const stats = scoreContainer(candidate);
    if (stats.blocks < 2 && stats.proseChars < 350) continue;
    if (stats.score > bestScore) {
      bestScore = stats.score;
      bestEl = candidate;
      bestProseChars = stats.proseChars;
    }
  }

  if (bestEl) {
    bestEl = drillDownTightestContainer(bestEl, bestProseChars);
  }

  const titleEl = findArticleTitleElement(bestEl);
  const title = findArticleTitle(titleEl);
  const url = window.location.href;

  let content = bestEl ? extractCleanTextFromElement(bestEl) : "";
  if (content.length < 280 && document.body) {
    content = extractCleanTextFromElement(document.body);
  }

  // 1. Always prefer injecting directly above the article's <h1> title
  if (titleEl) {
    const aboveTitle = resolveAnchorAboveElement(titleEl);
    if (aboveTitle) {
      return {
        title,
        url,
        content,
        topAnchorParent: aboveTitle.parent,
        topAnchorBefore: aboveTitle.before,
        constrainedWidth: aboveTitle.constrainedWidth
      };
    }
  }

  // 2. If the page has no <h1>, inject right above the detected article container
  if (bestEl) {
    const aboveArticle = resolveAnchorAboveElement(bestEl);
    if (aboveArticle) {
      return {
        title,
        url,
        content,
        topAnchorParent: aboveArticle.parent,
        topAnchorBefore: aboveArticle.before,
        constrainedWidth: aboveArticle.constrainedWidth
      };
    }
  }

  // 3. Final inline guarantee: top of <main>/<article> or document.body (never floating top-right)
  const fallbackParent =
    document.querySelector<HTMLElement>('article, main, [role="main"]') ||
    document.body ||
    document.documentElement;

  return {
    title,
    url,
    content,
    topAnchorParent: fallbackParent,
    topAnchorBefore: fallbackParent.firstChild,
    constrainedWidth: fallbackParent === document.body || fallbackParent === document.documentElement
  };
}

function getSharedStyles(): string {
  return `
    :host {
      all: initial;
      display: block;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }

    *, *::before, *::after {
      box-sizing: border-box;
    }

    .aura-wrap {
      --bg: #fff7f3;
      --card: #ffffff;
      --surface: #fdf2ec;
      --ink: #211111;
      --muted: #765d5d;
      --line: #ead7d0;
      --primary: #7f1d1d;
      --primary-dark: #5f1212;
      --primary-ink: #ffffff;
      --primary-soft: rgba(127, 29, 29, 0.08);
      --primary-border: rgba(127, 29, 29, 0.24);
      --success: #15803d;
      --success-bg: rgba(21, 128, 61, 0.09);
      --success-border: rgba(21, 128, 61, 0.35);
      --danger: #b91c1c;
      --danger-bg: rgba(185, 28, 28, 0.09);
      --danger-border: rgba(185, 28, 28, 0.35);
      --shadow: 0 8px 24px rgba(33, 17, 17, 0.08);
      color: var(--ink);
      font-size: 14px;
    }

    .aura-wrap[data-theme="dark"] {
      --bg: #211313;
      --card: #2b1a1a;
      --surface: #352020;
      --ink: #fff7f3;
      --muted: #d4bbb4;
      --line: #5a3333;
      --primary: #ef9a9a;
      --primary-dark: #f5b5b5;
      --primary-ink: #211111;
      --primary-soft: rgba(239, 154, 154, 0.12);
      --primary-border: rgba(239, 154, 154, 0.32);
      --success: #86efac;
      --success-bg: rgba(134, 239, 172, 0.12);
      --success-border: rgba(134, 239, 172, 0.38);
      --danger: #fca5a5;
      --danger-bg: rgba(248, 113, 113, 0.14);
      --danger-border: rgba(248, 113, 113, 0.42);
      --shadow: 0 12px 32px rgba(0, 0, 0, 0.42);
    }

    /* Theme-matched scrollbar (matches Aura New Tab chat scrollbar) */
    .aura-scrollable {
      scrollbar-color: color-mix(in srgb, var(--primary) 42%, var(--line)) transparent;
      scrollbar-width: thin;
    }

    .aura-scrollable::-webkit-scrollbar {
      width: 6px;
      height: 6px;
    }

    .aura-scrollable::-webkit-scrollbar-track {
      background: color-mix(in srgb, var(--bg) 55%, transparent);
      border-radius: 999px;
    }

    .aura-scrollable::-webkit-scrollbar-thumb {
      background: color-mix(in srgb, var(--primary) 34%, var(--line));
      border-radius: 999px;
    }

    .aura-scrollable::-webkit-scrollbar-thumb:hover {
      background: color-mix(in srgb, var(--primary) 62%, var(--line));
    }

    .aura-card {
      background: var(--bg);
      border: 1px solid var(--line);
      border-left: 3px solid var(--primary);
      border-radius: 10px;
      box-shadow: var(--shadow);
      margin: 16px 0 22px;
      overflow: hidden;
      width: 100%;
    }

    .aura-card.constrained {
      margin: 18px auto 22px;
      max-width: 780px;
    }

    .aura-header {
      align-items: center;
      background: var(--card);
      border-bottom: 1px solid var(--line);
      display: flex;
      gap: 10px;
      justify-content: space-between;
      padding: 12px 16px;
    }

    .aura-header-left {
      align-items: center;
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      min-width: 0;
    }

    .aura-brand {
      background: var(--primary-soft);
      border: 1px solid var(--primary-border);
      border-radius: 6px;
      color: var(--primary);
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.04em;
      padding: 2px 7px;
      text-transform: uppercase;
      white-space: nowrap;
    }

    .aura-title {
      color: var(--ink);
      font-size: 15px;
      font-weight: 700;
      margin: 0;
    }

    .aura-pill {
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: 6px;
      color: var(--muted);
      font-size: 12px;
      font-weight: 600;
      padding: 2px 8px;
      white-space: nowrap;
    }

    .aura-pill.passed {
      background: var(--success-bg);
      border-color: var(--success-border);
      color: var(--success);
    }

    .aura-actions {
      align-items: center;
      display: flex;
      flex-shrink: 0;
      gap: 6px;
    }

    .aura-icon-btn {
      align-items: center;
      background: transparent;
      border: 1px solid transparent;
      border-radius: 7px;
      color: var(--muted);
      cursor: pointer;
      display: inline-flex;
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      gap: 4px;
      height: 28px;
      justify-content: center;
      padding: 0 8px;
      transition: background 140ms ease, border-color 140ms ease, color 140ms ease;
    }

    .aura-icon-btn:hover {
      background: var(--primary-soft);
      border-color: var(--primary-border);
      color: var(--primary);
    }

    .aura-icon-btn.square {
      padding: 0;
      width: 28px;
    }

    .aura-progress-track {
      background: var(--line);
      height: 3px;
      width: 100%;
    }

    .aura-progress-fill {
      background: var(--primary);
      height: 100%;
      transition: width 200ms ease;
    }

    .aura-body {
      padding: 14px 16px;
    }

    .aura-subtitle {
      color: var(--muted);
      font-size: 13px;
      margin: 0 0 12px;
    }

    .aura-prompt-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      list-style: none;
      margin: 0;
      padding: 0;
    }

    .aura-prompt-item {
      align-items: flex-start;
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 8px;
      display: flex;
      gap: 10px;
      padding: 10px 12px;
    }

    .aura-num {
      align-items: center;
      background: var(--primary-soft);
      border-radius: 6px;
      color: var(--primary);
      display: inline-flex;
      flex-shrink: 0;
      font-size: 12px;
      font-weight: 700;
      height: 22px;
      justify-content: center;
      margin-top: 1px;
      width: 22px;
    }

    .aura-prompt-text {
      color: var(--ink);
      font-size: 14px;
      font-weight: 500;
      line-height: 1.48;
      margin: 0;
    }

    .aura-footer {
      align-items: center;
      background: var(--card);
      border-top: 1px solid var(--line);
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      justify-content: space-between;
      padding: 11px 16px;
    }

    .aura-footer-hint {
      color: var(--muted);
      font-size: 12px;
      margin: 0;
    }

    .aura-btn-row {
      align-items: center;
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }

    .aura-btn {
      align-items: center;
      background: var(--primary);
      border: 1px solid transparent;
      border-radius: 8px;
      color: var(--primary-ink);
      cursor: pointer;
      display: inline-flex;
      font-family: inherit;
      font-size: 12px;
      font-weight: 700;
      gap: 6px;
      justify-content: center;
      padding: 7px 13px;
      transition: background 140ms ease, border-color 140ms ease, opacity 140ms ease;
    }

    .aura-btn:hover:not(:disabled) {
      background: var(--primary-dark);
    }

    .aura-btn:disabled {
      cursor: not-allowed;
      opacity: 0.45;
    }

    .aura-btn.secondary {
      background: transparent;
      border-color: var(--line);
      color: var(--ink);
    }

    .aura-btn.secondary:hover:not(:disabled) {
      background: var(--primary-soft);
      border-color: var(--primary-border);
      color: var(--primary);
    }

    /* Loading & Error states */
    .aura-loading {
      align-items: center;
      display: flex;
      gap: 12px;
      padding: 6px 2px;
    }

    .aura-spinner {
      animation: auraSpin 0.85s linear infinite;
      border: 2px solid var(--line);
      border-radius: 50%;
      border-top-color: var(--primary);
      flex-shrink: 0;
      height: 18px;
      width: 18px;
    }

    @keyframes auraSpin {
      to { transform: rotate(360deg); }
    }

    .aura-loading-text {
      color: var(--ink);
      font-size: 14px;
      font-weight: 500;
      margin: 0;
    }

    .aura-loading-sub {
      color: var(--muted);
      font-size: 12px;
      margin: 2px 0 0;
    }

    .aura-error-box {
      background: var(--danger-bg);
      border: 1px solid var(--danger-border);
      border-radius: 8px;
      color: var(--danger);
      font-size: 13px;
      line-height: 1.5;
      padding: 11px 13px;
    }

    /* One-by-one Interactive Quiz */
    .aura-q-step {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .aura-q-head {
      align-items: flex-start;
      display: flex;
      gap: 10px;
    }

    .aura-q-title {
      color: var(--ink);
      font-size: 15px;
      font-weight: 600;
      line-height: 1.5;
      margin: 0;
    }

    .aura-options {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .aura-opt {
      align-items: flex-start;
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 8px;
      color: var(--ink);
      cursor: pointer;
      display: flex;
      font-family: inherit;
      font-size: 13.5px;
      gap: 10px;
      line-height: 1.48;
      padding: 10px 12px;
      text-align: left;
      transition: background 130ms ease, border-color 130ms ease;
      width: 100%;
    }

    .aura-opt:hover:not(:disabled) {
      background: var(--primary-soft);
      border-color: var(--primary-border);
    }

    .aura-opt:disabled {
      cursor: default;
    }

    .aura-opt-key {
      align-items: center;
      background: var(--bg);
      border: 1px solid var(--line);
      border-radius: 5px;
      color: var(--muted);
      display: inline-flex;
      flex-shrink: 0;
      font-size: 11px;
      font-weight: 700;
      height: 21px;
      justify-content: center;
      margin-top: 1px;
      width: 21px;
    }

    .aura-opt-text {
      flex: 1;
      min-width: 0;
    }

    .aura-opt-mark {
      flex-shrink: 0;
      font-size: 14px;
      font-weight: 700;
      margin-left: 6px;
    }

    .aura-opt.correct {
      background: var(--success-bg);
      border-color: var(--success-border);
      color: var(--ink);
    }

    .aura-opt.correct .aura-opt-key {
      background: var(--success);
      border-color: var(--success);
      color: #ffffff;
    }

    .aura-wrap[data-theme="dark"] .aura-opt.correct .aura-opt-key {
      color: #052e16;
    }

    .aura-opt.correct .aura-opt-mark {
      color: var(--success);
    }

    .aura-opt.wrong {
      background: var(--danger-bg);
      border-color: var(--danger-border);
      color: var(--ink);
    }

    .aura-opt.wrong .aura-opt-key {
      background: var(--danger);
      border-color: var(--danger);
      color: #ffffff;
    }

    .aura-wrap[data-theme="dark"] .aura-opt.wrong .aura-opt-key {
      color: #211111;
    }

    .aura-opt.wrong .aura-opt-mark {
      color: var(--danger);
    }

    .aura-opt.muted {
      opacity: 0.6;
    }

    .aura-explanation {
      background: var(--surface);
      border-left: 3px solid var(--primary);
      border-radius: 6px;
      color: var(--ink);
      font-size: 13px;
      line-height: 1.52;
      padding: 10px 12px;
    }

    .aura-explanation.is-correct {
      border-left-color: var(--success);
    }

    .aura-explanation.is-wrong {
      border-left-color: var(--danger);
    }

    .aura-explanation strong {
      color: var(--primary);
    }

    .aura-explanation.is-correct strong {
      color: var(--success);
    }

    .aura-explanation.is-wrong strong {
      color: var(--danger);
    }

    /* Final Results Screen */
    .aura-summary {
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 9px;
      margin-bottom: 14px;
      padding: 16px;
      text-align: center;
    }

    .aura-summary.passed {
      animation: auraCelebratePop 420ms cubic-bezier(0.22, 1, 0.36, 1) both;
      background: var(--success-bg);
      border-color: var(--success-border);
    }

    @keyframes auraCelebratePop {
      0% {
        opacity: 0;
        transform: scale(0.92);
      }
      65% {
        opacity: 1;
        transform: scale(1.02);
      }
      100% {
        opacity: 1;
        transform: scale(1);
      }
    }

    .aura-celebrate-badge {
      align-items: center;
      background: var(--success);
      border-radius: 999px;
      color: #ffffff;
      display: inline-flex;
      font-size: 11px;
      font-weight: 700;
      gap: 5px;
      letter-spacing: 0.03em;
      margin-bottom: 8px;
      padding: 3px 10px;
      text-transform: uppercase;
    }

    .aura-wrap[data-theme="dark"] .aura-celebrate-badge {
      color: #052e16;
    }

    .aura-celebrate-badge .aura-ms-icon {
      font-size: 15px;
    }

    .aura-score-big {
      color: var(--ink);
      font-size: 24px;
      font-weight: 800;
      letter-spacing: -0.02em;
      margin: 0;
    }

    .aura-summary.passed .aura-score-big {
      color: var(--success);
    }

    .aura-score-msg {
      color: var(--muted);
      font-size: 13px;
      margin: 5px 0 0;
    }

    .aura-review-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .aura-review-item {
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 8px;
      padding: 12px;
    }

    .aura-review-head {
      align-items: flex-start;
      display: flex;
      gap: 8px;
      justify-content: space-between;
      margin-bottom: 6px;
    }

    .aura-review-q {
      color: var(--ink);
      flex: 1;
      font-size: 13.5px;
      font-weight: 600;
      line-height: 1.45;
      margin: 0;
    }

    .aura-review-badge {
      border-radius: 5px;
      flex-shrink: 0;
      font-size: 11px;
      font-weight: 700;
      padding: 2px 7px;
    }

    .aura-review-badge.ok {
      background: var(--success-bg);
      color: var(--success);
    }

    .aura-review-badge.miss {
      background: var(--danger-bg);
      color: var(--danger);
    }

    .aura-review-ans {
      color: var(--muted);
      font-size: 12.5px;
      line-height: 1.45;
      margin: 3px 0 0;
    }

    .aura-review-ans strong {
      color: var(--ink);
      font-weight: 600;
    }

    /* Quiz Popup Modal */
    .aura-modal-backdrop {
      align-items: center;
      background: rgba(33, 17, 17, 0.68);
      backdrop-filter: blur(5px);
      -webkit-backdrop-filter: blur(5px);
      display: flex;
      inset: 0;
      justify-content: center;
      padding: 20px;
      position: fixed;
      z-index: 2147483646;
    }

    .aura-modal-dialog {
      display: flex;
      flex-direction: column;
      max-height: 86vh;
      max-width: 600px;
      width: 100%;
    }

    .aura-modal-dialog .aura-card {
      border-left-width: 1px;
      border-top: 3px solid var(--primary);
      display: flex;
      flex-direction: column;
      margin: 0;
      max-height: 86vh;
    }

    .aura-modal-dialog .aura-body {
      overflow-y: auto;
      overscroll-behavior: contain;
      padding: 18px 18px 16px;
    }

    @media (prefers-reduced-motion: reduce) {
      .aura-spinner {
        animation: none;
      }
    }

    .aura-ms-icon {
      direction: ltr;
      display: inline-block;
      font-family: "AuraMaterialSymbols", "Material Symbols Outlined", sans-serif;
      font-feature-settings: "liga";
      font-size: 18px;
      font-style: normal;
      font-variation-settings: "FILL" 0, "wght" 400, "GRAD" 0, "opsz" 24;
      font-weight: 400;
      letter-spacing: normal;
      line-height: 1;
      text-rendering: optimizeLegibility;
      text-transform: none;
      white-space: nowrap;
      word-wrap: normal;
      -webkit-font-feature-settings: "liga";
      -webkit-font-smoothing: antialiased;
    }
  `;
}

function resolveMaterialFontResourcePath(): string {
  try {
    const manifest = chrome.runtime.getManifest();
    const resources = manifest.web_accessible_resources || [];
    for (const entry of resources) {
      if (
        typeof entry === "object" &&
        entry &&
        "resources" in entry &&
        Array.isArray(entry.resources)
      ) {
        const match = entry.resources.find((r) => r.includes("material-symbols-outlined.woff2"));
        if (match) return match;
      }
    }
  } catch {}
  return "dist/assets/material-symbols-outlined.woff2";
}

function ensureMaterialSymbolsFont(): Promise<boolean> {
  if (materialFontLoaded) return Promise.resolve(true);
  if (materialFontPromise) return materialFontPromise;

  materialFontPromise = (async () => {
    try {
      if (
        typeof chrome === "undefined" ||
        !chrome.runtime?.getURL ||
        typeof FontFace === "undefined"
      ) {
        return false;
      }
      const resourcePath = resolveMaterialFontResourcePath();
      const fontUrl = chrome.runtime.getURL(resourcePath);
      const response = await fetch(fontUrl);
      if (!response.ok) return false;
      const buffer = await response.arrayBuffer();
      const face = new FontFace("AuraMaterialSymbols", buffer, {
        style: "normal",
        weight: "100 700"
      });
      await face.load();
      document.fonts.add(face);
      materialFontLoaded = true;
      return true;
    } catch {
      materialFontPromise = null;
      return false;
    }
  })();

  return materialFontPromise;
}

function renderMaterialIcon(name: string, fallback: string): string {
  if (materialFontLoaded) {
    return `<span class="aura-ms-icon" aria-hidden="true">${escapeHtml(name)}</span>`;
  }
  return `<span aria-hidden="true">${escapeHtml(fallback)}</span>`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function createHost(role: "top" | "modal"): HTMLElement {
  const host = document.createElement("div");
  host.setAttribute(HOST_ATTR, role);
  if (role === "modal") {
    host.style.cssText =
      "position: fixed !important; inset: 0 !important; z-index: 2147483646 !important;";
  } else {
    host.style.cssText = "display: block !important; width: 100% !important;";
  }
  host.attachShadow({ mode: "open" });
  return host;
}

function mountTopHost(article: ExtractedArticle): void {
  removeHosts();
  topHost = createHost("top");
  if (article.topAnchorParent && article.topAnchorParent.isConnected) {
    article.topAnchorParent.insertBefore(topHost, article.topAnchorBefore);
  } else {
    const target = document.body || document.documentElement;
    target.insertBefore(topHost, target.firstChild);
  }
}

interface SavedScrollStyles {
  htmlOverflow: string;
  htmlOverflowPriority: string;
  htmlOverscroll: string;
  htmlOverscrollPriority: string;
  bodyOverflow: string;
  bodyOverflowPriority: string;
  bodyOverscroll: string;
  bodyOverscrollPriority: string;
}

let savedScrollStyles: SavedScrollStyles | null = null;

function lockPageScroll(): void {
  if (savedScrollStyles) return;
  const html = document.documentElement;
  const body = document.body;

  savedScrollStyles = {
    htmlOverflow: html.style.getPropertyValue("overflow"),
    htmlOverflowPriority: html.style.getPropertyPriority("overflow"),
    htmlOverscroll: html.style.getPropertyValue("overscroll-behavior"),
    htmlOverscrollPriority: html.style.getPropertyPriority("overscroll-behavior"),
    bodyOverflow: body ? body.style.getPropertyValue("overflow") : "",
    bodyOverflowPriority: body ? body.style.getPropertyPriority("overflow") : "",
    bodyOverscroll: body ? body.style.getPropertyValue("overscroll-behavior") : "",
    bodyOverscrollPriority: body ? body.style.getPropertyPriority("overscroll-behavior") : ""
  };

  html.style.setProperty("overflow", "hidden", "important");
  html.style.setProperty("overscroll-behavior", "none", "important");
  if (body) {
    body.style.setProperty("overflow", "hidden", "important");
    body.style.setProperty("overscroll-behavior", "none", "important");
  }
}

function unlockPageScroll(): void {
  if (!savedScrollStyles) return;
  const html = document.documentElement;
  const body = document.body;

  if (savedScrollStyles.htmlOverflow) {
    html.style.setProperty(
      "overflow",
      savedScrollStyles.htmlOverflow,
      savedScrollStyles.htmlOverflowPriority
    );
  } else {
    html.style.removeProperty("overflow");
  }

  if (savedScrollStyles.htmlOverscroll) {
    html.style.setProperty(
      "overscroll-behavior",
      savedScrollStyles.htmlOverscroll,
      savedScrollStyles.htmlOverscrollPriority
    );
  } else {
    html.style.removeProperty("overscroll-behavior");
  }

  if (body) {
    if (savedScrollStyles.bodyOverflow) {
      body.style.setProperty(
        "overflow",
        savedScrollStyles.bodyOverflow,
        savedScrollStyles.bodyOverflowPriority
      );
    } else {
      body.style.removeProperty("overflow");
    }

    if (savedScrollStyles.bodyOverscroll) {
      body.style.setProperty(
        "overscroll-behavior",
        savedScrollStyles.bodyOverscroll,
        savedScrollStyles.bodyOverscrollPriority
      );
    } else {
      body.style.removeProperty("overscroll-behavior");
    }
  }

  savedScrollStyles = null;
}

function removeHosts(): void {
  topHost?.remove();
  modalHost?.remove();
  topHost = null;
  modalHost = null;
  detachEscapeModal();
  unlockPageScroll();
}

function attachEscapeModal(): void {
  detachEscapeModal();
  escapeModalHandler = (e: KeyboardEvent) => {
    if (e.key === "Escape" && state.modalOpen) {
      state.modalOpen = false;
      renderModalQuiz();
    }
  };
  window.addEventListener("keydown", escapeModalHandler);
}

function detachEscapeModal(): void {
  if (escapeModalHandler) {
    window.removeEventListener("keydown", escapeModalHandler);
    escapeModalHandler = null;
  }
}

function startNavigationWatcher(): void {
  stopNavigationWatcher();
  activeUrl = window.location.href;

  popstateHandler = () => {
    if (window.location.href !== activeUrl) {
      dismissArticleQuiz();
    }
  };
  window.addEventListener("popstate", popstateHandler);

  navWatcherId = window.setInterval(() => {
    if (window.location.href !== activeUrl) {
      dismissArticleQuiz();
    }
  }, 1000);
}

function stopNavigationWatcher(): void {
  if (navWatcherId !== null) {
    window.clearInterval(navWatcherId);
    navWatcherId = null;
  }
  if (popstateHandler) {
    window.removeEventListener("popstate", popstateHandler);
    popstateHandler = null;
  }
}

function dismissArticleQuiz(): void {
  requestCounter += 1;
  removeHosts();
  stopNavigationWatcher();
  state = {
    status: "loading",
    article: null,
    quiz: null,
    error: "",
    theme: state.theme,
    topCollapsed: false,
    answers: {},
    currentQuestionIndex: 0,
    showingResults: false,
    confettiFired: false,
    modalOpen: false
  };
}

function shuffleQuestionOptions(question: ArticleQuizQuestion): ArticleQuizQuestion {
  const indexed = question.options.map((text, idx) => ({
    text,
    isCorrect: idx === question.correctIndex
  }));
  for (let i = indexed.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [indexed[i], indexed[j]] = [indexed[j], indexed[i]];
  }
  return {
    ...question,
    options: indexed.map((item) => item.text) as [string, string, string, string],
    correctIndex: Math.max(
      0,
      indexed.findIndex((item) => item.isCorrect)
    )
  };
}

function getQuizProgress(): {
  answeredCount: number;
  correctCount: number;
  total: number;
  completed: boolean;
  percentage: number;
  passed: boolean;
  passThreshold: number;
} {
  const questions = state.quiz?.questions || [];
  const total = questions.length;
  let answeredCount = 0;
  let correctCount = 0;

  questions.forEach((q, idx) => {
    if (Object.prototype.hasOwnProperty.call(state.answers, idx)) {
      answeredCount += 1;
      if (state.answers[idx] === q.correctIndex) {
        correctCount += 1;
      }
    }
  });

  const completed = total > 0 && answeredCount === total;
  const evalResult = evaluateArticleQuizScore(correctCount, total);

  return {
    answeredCount,
    correctCount,
    total,
    completed,
    percentage: evalResult.percentage,
    passed: evalResult.passed,
    passThreshold: evalResult.passThreshold
  };
}

function renderTopCard(): void {
  if (!topHost || !topHost.shadowRoot) return;

  const resolvedTheme = resolveTheme(state.theme);
  const progress = getQuizProgress();
  const constrained = Boolean(state.article?.constrainedWidth);

  let statusPill = "";
  if (state.status === "ready" && state.quiz) {
    if (state.showingResults && progress.completed) {
      statusPill = `<span class="aura-pill ${progress.passed ? "passed" : ""}">${progress.correctCount}/${progress.total} · ${progress.percentage}%</span>`;
    } else {
      statusPill = `<span class="aura-pill">${state.quiz.questions.length} ${
        state.quiz.questions.length === 1 ? "question" : "questions"
      }</span>`;
    }
  }

  let bodyHtml = "";
  let footerHtml = "";

  if (state.status === "loading") {
    bodyHtml = `
      <div class="aura-body">
        <div class="aura-loading">
          <div class="aura-spinner" aria-hidden="true"></div>
          <div>
            <p class="aura-loading-text">Reading article and crafting questions…</p>
            <p class="aura-loading-sub">Generating pre-reading prompts tailored to this page's depth.</p>
          </div>
        </div>
      </div>
    `;
  } else if (state.status === "error") {
    bodyHtml = `
      <div class="aura-body">
        <div class="aura-error-box">${escapeHtml(state.error)}</div>
      </div>
    `;
    footerHtml = `
      <div class="aura-footer">
        <p class="aura-footer-hint">Check your Gemini API key in Aura Settings if needed.</p>
        <div class="aura-btn-row">
          <button type="button" class="aura-btn secondary" data-action="dismiss">Dismiss</button>
          <button type="button" class="aura-btn" data-action="retry">Try again</button>
        </div>
      </div>
    `;
  } else if (state.status === "ready" && state.quiz) {
    if (!state.topCollapsed) {
      const itemsHtml = state.quiz.questions
        .map(
          (q, idx) => `
          <li class="aura-prompt-item">
            <span class="aura-num">${idx + 1}</span>
            <p class="aura-prompt-text">${escapeHtml(q.question)}</p>
          </li>
        `
        )
        .join("");

      bodyHtml = `
        <div class="aura-body">
          <p class="aura-subtitle">Keep these in mind while you read — then test yourself when you finish.</p>
          <ol class="aura-prompt-list">${itemsHtml}</ol>
        </div>
      `;

      const primaryLabel = state.showingResults
        ? "View results"
        : progress.answeredCount > 0
          ? "Continue quiz"
          : "Take quiz";

      footerHtml = `
        <div class="aura-footer">
          <p class="aura-footer-hint">Opens in a popup — one question at a time.</p>
          <div class="aura-btn-row">
            <button type="button" class="aura-btn secondary" data-action="regenerate">Regenerate</button>
            <button type="button" class="aura-btn" data-action="open-modal">${primaryLabel}</button>
          </div>
        </div>
      `;
    }
  }

  topHost.shadowRoot.innerHTML = `
    <style>${getSharedStyles()}</style>
    <div class="aura-wrap" data-theme="${resolvedTheme}">
      <section class="aura-card ${constrained ? "constrained" : ""}" aria-label="Aura pre-reading questions">
        <div class="aura-header">
          <div class="aura-header-left">
            <span class="aura-brand">Aura</span>
            <h2 class="aura-title">Questions to keep in mind</h2>
            ${statusPill}
          </div>
          <div class="aura-actions">
            ${
              state.status === "ready"
                ? `<button type="button" class="aura-icon-btn square" data-action="toggle-collapse" title="${
                    state.topCollapsed ? "Show questions" : "Hide questions"
                  }" aria-label="${
                    state.topCollapsed ? "Show questions" : "Hide questions"
                  }">${renderMaterialIcon(
                    state.topCollapsed ? "expand_more" : "expand_less",
                    state.topCollapsed ? "▾" : "▴"
                  )}</button>`
                : ""
            }
            <button type="button" class="aura-icon-btn square" data-action="dismiss" title="Dismiss quiz" aria-label="Dismiss quiz">${renderMaterialIcon("close", "✕")}</button>
          </div>
        </div>
        ${bodyHtml}
        ${footerHtml}
      </section>
    </div>
  `;

  topHost.shadowRoot.querySelectorAll<HTMLButtonElement>("[data-action]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const action = btn.dataset.action;
      if (action === "dismiss") {
        dismissArticleQuiz();
      } else if (action === "retry" || action === "regenerate") {
        startArticleQuiz(true);
      } else if (action === "toggle-collapse") {
        state.topCollapsed = !state.topCollapsed;
        renderTopCard();
      } else if (action === "open-modal") {
        state.modalOpen = true;
        renderModalQuiz();
      }
    });
  });
}

function buildModalQuizHtml(): string {
  if (state.status !== "ready" || !state.quiz) return "";

  const questions = state.quiz.questions;
  const total = questions.length;
  const progress = getQuizProgress();

  // Final results screen after the last question
  if (state.showingResults) {
    let message = `Score ${progress.passThreshold}%+ to pass — review the takeaways below or retake to lock it in.`;
    if (progress.percentage === 100) {
      message = "Perfect score! You absorbed every key idea from this article.";
    } else if (progress.passed) {
      message = `Strong comprehension — you cleared the ${progress.passThreshold}% pass threshold!`;
    }

    const reviewHtml = questions
      .map((q, idx) => {
        const chosenIdx = state.answers[idx];
        const isCorrect = chosenIdx === q.correctIndex;
        const chosenText =
          typeof chosenIdx === "number" && q.options[chosenIdx] ? q.options[chosenIdx] : "—";
        const correctText = q.options[q.correctIndex] || "";

        return `
          <div class="aura-review-item">
            <div class="aura-review-head">
              <p class="aura-review-q">${idx + 1}. ${escapeHtml(q.question)}</p>
              <span class="aura-review-badge ${isCorrect ? "ok" : "miss"}">${
                isCorrect ? "✓ Correct" : "✕ Missed"
              }</span>
            </div>
            ${
              isCorrect
                ? `<p class="aura-review-ans"><strong>Your answer:</strong> ${escapeHtml(chosenText)}</p>`
                : `<p class="aura-review-ans"><strong>Your answer:</strong> ${escapeHtml(chosenText)}</p>
                   <p class="aura-review-ans"><strong>Correct answer:</strong> ${escapeHtml(correctText)}</p>`
            }
            <p class="aura-review-ans">${escapeHtml(q.explanation)}</p>
          </div>
        `;
      })
      .join("");

    return `
      <section class="aura-card" aria-label="Aura article quiz results">
        <div class="aura-header">
          <div class="aura-header-left">
            <span class="aura-brand">Aura</span>
            <h2 class="aura-title">Quiz Results</h2>
            <span class="aura-pill ${progress.passed ? "passed" : ""}">${progress.correctCount}/${progress.total} · ${progress.percentage}%</span>
          </div>
          <div class="aura-actions">
            <button type="button" class="aura-icon-btn square" data-action="close-modal" title="Close quiz" aria-label="Close quiz">${renderMaterialIcon("close", "✕")}</button>
          </div>
        </div>
        <div class="aura-progress-track">
          <div class="aura-progress-fill" style="width: 100%"></div>
        </div>
        <div class="aura-body aura-scrollable">
          <div class="aura-summary ${progress.passed ? "passed" : ""}">
            ${
              progress.passed
                ? `<div class="aura-celebrate-badge">${renderMaterialIcon("celebration", "★")}<span>${
                    progress.percentage === 100 ? "Perfect score" : "Quiz passed"
                  }</span></div>`
                : ""
            }
            <p class="aura-score-big">${progress.correctCount} / ${progress.total} · ${progress.percentage}%</p>
            <p class="aura-score-msg">${escapeHtml(message)}</p>
          </div>
          <div class="aura-review-list">${reviewHtml}</div>
        </div>
        <div class="aura-footer">
          <button type="button" class="aura-btn secondary" data-action="regenerate">Regenerate</button>
          <div class="aura-btn-row">
            <button type="button" class="aura-btn secondary" data-action="retake">Retake quiz</button>
            <button type="button" class="aura-btn" data-action="close-modal">Done</button>
          </div>
        </div>
      </section>
    `;
  }

  // One-by-one question step view
  const qIdx = Math.min(Math.max(0, state.currentQuestionIndex), total - 1);
  const q = questions[qIdx];
  const hasAnswered = Object.prototype.hasOwnProperty.call(state.answers, qIdx);
  const selectedIdx = state.answers[qIdx];
  const isLastQuestion = qIdx === total - 1;
  const barPercent = Math.round(((qIdx + (hasAnswered ? 1 : 0)) / Math.max(1, total)) * 100);

  const optionsHtml = q.options
    .map((opt, oIdx) => {
      let cls = "aura-opt";
      let mark = "";
      if (hasAnswered) {
        if (oIdx === q.correctIndex) {
          cls += " correct";
          mark = "✓";
        } else if (oIdx === selectedIdx) {
          cls += " wrong";
          mark = "✕";
        } else {
          cls += " muted";
        }
      }
      return `
        <button
          type="button"
          class="${cls}"
          data-opt="${oIdx}"
          ${hasAnswered ? "disabled" : ""}
        >
          <span class="aura-opt-key">${OPTION_LETTERS[oIdx]}</span>
          <span class="aura-opt-text">${escapeHtml(opt)}</span>
          ${mark ? `<span class="aura-opt-mark">${mark}</span>` : ""}
        </button>
      `;
    })
    .join("");

  const isCorrectChoice = hasAnswered && selectedIdx === q.correctIndex;
  const explanationHtml = hasAnswered
    ? `<div class="aura-explanation ${isCorrectChoice ? "is-correct" : "is-wrong"}"><strong>${
        isCorrectChoice ? "Correct:" : "Not quite:"
      }</strong> ${escapeHtml(q.explanation)}</div>`
    : "";

  return `
    <section class="aura-card" aria-label="Aura article quiz">
      <div class="aura-header">
        <div class="aura-header-left">
          <span class="aura-brand">Aura</span>
          <h2 class="aura-title">Article Quiz</h2>
          <span class="aura-pill">Question ${qIdx + 1} of ${total}</span>
        </div>
        <div class="aura-actions">
          <button type="button" class="aura-icon-btn" data-action="regenerate" title="Generate new questions">Regenerate</button>
          <button type="button" class="aura-icon-btn square" data-action="close-modal" title="Close quiz" aria-label="Close quiz">${renderMaterialIcon("close", "✕")}</button>
        </div>
      </div>
      <div class="aura-progress-track">
        <div class="aura-progress-fill" style="width: ${barPercent}%"></div>
      </div>
      <div class="aura-body aura-scrollable">
        <div class="aura-q-step">
          <div class="aura-q-head">
            <span class="aura-num">${qIdx + 1}</span>
            <p class="aura-q-title">${escapeHtml(q.question)}</p>
          </div>
          <div class="aura-options">${optionsHtml}</div>
          ${explanationHtml}
        </div>
      </div>
      <div class="aura-footer">
        <p class="aura-footer-hint">${
          hasAnswered
            ? isLastQuestion
              ? "All questions answered."
              : "Ready for the next question."
            : "Select an answer to check your understanding."
        }</p>
        <div class="aura-btn-row">
          <button
            type="button"
            class="aura-btn"
            data-action="${isLastQuestion ? "finish-quiz" : "next-question"}"
            ${hasAnswered ? "" : "disabled"}
          >
            ${isLastQuestion ? "See results" : "Next question →"}
          </button>
        </div>
      </div>
    </section>
  `;
}

function renderModalQuiz(): void {
  if (!state.modalOpen || state.status !== "ready" || !state.quiz) {
    modalHost?.remove();
    modalHost = null;
    detachEscapeModal();
    unlockPageScroll();
    return;
  }

  if (!modalHost) {
    modalHost = createHost("modal");
    document.documentElement.append(modalHost);
    attachEscapeModal();
    lockPageScroll();
  }

  if (!modalHost.shadowRoot) return;
  const resolvedTheme = resolveTheme(state.theme);

  modalHost.shadowRoot.innerHTML = `
    <style>${getSharedStyles()}</style>
    <div class="aura-wrap" data-theme="${resolvedTheme}">
      <div class="aura-modal-backdrop" data-backdrop="true">
        <div class="aura-modal-dialog">
          ${buildModalQuizHtml()}
        </div>
      </div>
    </div>
  `;

  const backdrop = modalHost.shadowRoot.querySelector<HTMLElement>("[data-backdrop]");
  backdrop?.addEventListener("click", (e) => {
    if (e.target === e.currentTarget) {
      state.modalOpen = false;
      renderModalQuiz();
    }
  });

  // Prevent scroll chaining from the modal overlay onto the underlying article page
  const blockBackgroundScroll = (e: Event) => {
    const target = e.target as Element | null;
    const scroller = target?.closest(".aura-scrollable") as HTMLElement | null;
    if (!scroller) {
      e.preventDefault();
      return;
    }
    if (e instanceof WheelEvent) {
      const canScroll = scroller.scrollHeight > scroller.clientHeight + 1;
      if (!canScroll) {
        e.preventDefault();
        return;
      }
      const atTop = scroller.scrollTop <= 0 && e.deltaY < 0;
      const atBottom =
        scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1 && e.deltaY > 0;
      if (atTop || atBottom) {
        e.preventDefault();
      }
    }
  };
  backdrop?.addEventListener("wheel", blockBackgroundScroll, { passive: false });
  backdrop?.addEventListener("touchmove", blockBackgroundScroll, { passive: false });

  modalHost.shadowRoot.querySelectorAll<HTMLButtonElement>(".aura-opt").forEach((btn) => {
    btn.addEventListener("click", () => {
      const qIdx = state.currentQuestionIndex;
      const oIdx = Number(btn.dataset.opt);
      if (Number.isNaN(oIdx)) return;
      if (Object.prototype.hasOwnProperty.call(state.answers, qIdx)) return;

      state.answers[qIdx] = oIdx;
      renderAll();
    });
  });

  modalHost.shadowRoot.querySelectorAll<HTMLButtonElement>("[data-action]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const action = btn.dataset.action;
      if (action === "close-modal") {
        state.modalOpen = false;
        renderAll();
      } else if (action === "regenerate") {
        state.modalOpen = false;
        startArticleQuiz(true);
      } else if (action === "next-question" && state.quiz) {
        if (state.currentQuestionIndex < state.quiz.questions.length - 1) {
          state.currentQuestionIndex += 1;
          renderModalQuiz();
        }
      } else if (action === "finish-quiz") {
        state.showingResults = true;
        renderAll();
        const progress = getQuizProgress();
        if (progress.completed && progress.passed && !state.confettiFired) {
          state.confettiFired = true;
          launchAuraConfetti();
        }
      } else if (action === "retake" && state.quiz) {
        state.quiz = {
          ...state.quiz,
          questions: state.quiz.questions.map(shuffleQuestionOptions)
        };
        state.answers = {};
        state.currentQuestionIndex = 0;
        state.showingResults = false;
        state.confettiFired = false;
        renderAll();
      }
    });
  });
}

function renderAll(): void {
  renderTopCard();
  renderModalQuiz();
}

function launchAuraConfetti(): void {
  // Remove any previous confetti canvas if re-triggered quickly
  document.querySelectorAll(`canvas[${HOST_ATTR}="confetti"]`).forEach((el) => el.remove());

  const reducedMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const canvas = document.createElement("canvas");
  canvas.setAttribute(HOST_ATTR, "confetti");
  canvas.style.cssText =
    "position: fixed !important; top: 0 !important; left: 0 !important; width: 100vw !important; height: 100vh !important; pointer-events: none !important; z-index: 2147483647 !important; display: block !important;";
  document.documentElement.append(canvas);

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    canvas.remove();
    return;
  }

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = window.innerWidth;
  const height = window.innerHeight;
  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);
  ctx.scale(dpr, dpr);

  // High-contrast celebratory palette visible on both light cards and dark modal backdrop
  const palette = [
    "#ef4444",
    "#f87171",
    "#fbbf24",
    "#fde047",
    "#34d399",
    "#fb923c",
    "#f472b6",
    "#fff7f3"
  ];

  interface Particle {
    x: number;
    y: number;
    vx: number; // px / sec
    vy: number; // px / sec
    size: number;
    aspect: number;
    color: string;
    rotation: number;
    rotationSpeed: number; // rad / sec
    tilt: number;
    tiltSpeed: number; // rad / sec
    shape: "rect" | "circle";
    wobblePhase: number;
    wobbleSpeed: number; // rad / sec
  }

  const particles: Particle[] = [];
  const motionScale = reducedMotion ? 0.55 : 1;

  const spawnBurst = (
    originX: number,
    originY: number,
    count: number,
    angleMin: number,
    angleMax: number,
    speedMin: number,
    speedMax: number
  ) => {
    for (let i = 0; i < count; i += 1) {
      const angle = angleMin + Math.random() * (angleMax - angleMin);
      const speed = (speedMin + Math.random() * (speedMax - speedMin)) * motionScale;
      particles.push({
        x: originX + (Math.random() - 0.5) * 28,
        y: originY + (Math.random() - 0.5) * 20,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 8 + Math.random() * 6,
        aspect: 0.45 + Math.random() * 0.45,
        color: palette[Math.floor(Math.random() * palette.length)],
        rotation: Math.random() * Math.PI * 2,
        rotationSpeed: (Math.random() - 0.5) * 9 * motionScale,
        tilt: Math.random() * Math.PI * 2,
        tiltSpeed: (5 + Math.random() * 6) * motionScale,
        shape: i % 5 === 0 ? "circle" : "rect",
        wobblePhase: Math.random() * Math.PI * 2,
        wobbleSpeed: (4 + Math.random() * 4) * motionScale
      });
    }
  };

  // Immediate center-stage burst framing the results popup
  spawnBurst(width * 0.5, height * 0.42, 65, -Math.PI * 1.15, Math.PI * 0.15, 260, 680);
  // Left & right side cannons arching high across the viewport
  spawnBurst(width * 0.08, height * 0.68, 40, -Math.PI * 0.44, -Math.PI * 0.18, 520, 960);
  spawnBurst(width * 0.92, height * 0.68, 40, -Math.PI * 0.82, -Math.PI * 0.56, 520, 960);

  let secondWaveFired = false;
  const startTime = performance.now();
  let lastTime = startTime;
  const durationMs = 3100;
  const gravity = 820 * motionScale; // px / sec^2

  const tick = (now: number) => {
    const elapsed = now - startTime;
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    if (!secondWaveFired && elapsed >= 280) {
      secondWaveFired = true;
      spawnBurst(width * 0.35, height * 0.34, 28, -Math.PI * 1.1, Math.PI * 0.1, 220, 560);
      spawnBurst(width * 0.65, height * 0.34, 28, -Math.PI * 1.1, Math.PI * 0.1, 220, 560);
    }

    const progress = elapsed / durationMs;
    if (progress >= 1) {
      canvas.remove();
      return;
    }

    ctx.clearRect(0, 0, width, height);
    const alpha = progress < 0.7 ? 1 : Math.max(0, 1 - (progress - 0.7) / 0.3);
    ctx.globalAlpha = alpha;

    const drag = Math.pow(0.985, dt * 60);

    for (const p of particles) {
      p.vy += gravity * dt;
      p.vx *= drag;
      p.vy *= drag;
      p.wobblePhase += p.wobbleSpeed * dt;
      p.x += (p.vx + Math.sin(p.wobblePhase) * 45) * dt;
      p.y += p.vy * dt;
      p.rotation += p.rotationSpeed * dt;
      p.tilt += p.tiltSpeed * dt;

      if (p.y > height + 40) continue;

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;

      if (p.shape === "circle") {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.42, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const tumble = Math.max(0.2, Math.abs(Math.cos(p.tilt)));
        ctx.scale(1, tumble);
        ctx.fillRect(-p.size / 2, (-p.size * p.aspect) / 2, p.size, p.size * p.aspect);
      }
      ctx.restore();
    }

    requestAnimationFrame(tick);
  };

  requestAnimationFrame(tick);
}

async function readStoredTheme(): Promise<ThemeMode> {
  try {
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      const stored = (await chrome.storage.local.get("focusGuardSettings")) as {
        focusGuardSettings?: { theme?: unknown };
      };
      const theme = stored?.focusGuardSettings?.theme;
      if (theme === "light" || theme === "dark" || theme === "system") {
        return theme;
      }
    }
  } catch {}
  return state.theme;
}

async function startArticleQuiz(forceRegenerate = false): Promise<void> {
  // If a quiz is already ready for this page, open the quiz popup directly
  if (!forceRegenerate && topHost && state.status === "ready") {
    state.modalOpen = true;
    renderAll();
    return;
  }

  // If already loading, just scroll to the loading card
  if (!forceRegenerate && topHost && state.status === "loading") {
    topHost.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }

  const currentReqId = ++requestCounter;
  const [storedTheme] = await Promise.all([readStoredTheme(), ensureMaterialSymbolsFont()]);
  if (currentReqId !== requestCounter) return;

  const article = extractArticle();

  state = {
    status: "loading",
    article,
    quiz: null,
    error: "",
    theme: storedTheme,
    topCollapsed: false,
    answers: {},
    currentQuestionIndex: 0,
    showingResults: false,
    confettiFired: false,
    modalOpen: false
  };

  mountTopHost(article);
  startNavigationWatcher();
  renderAll();

  topHost?.scrollIntoView({ behavior: "smooth", block: "nearest" });

  try {
    const response = (await chrome.runtime.sendMessage({
      type: "AURA_GENERATE_ARTICLE_QUIZ",
      title: article.title,
      url: article.url,
      content: article.content
    })) as GenerateQuizResponse | undefined;

    if (currentReqId !== requestCounter) return;

    if (response?.theme) {
      state.theme = response.theme;
    }

    if (!response?.ok || !response.quiz) {
      state.status = "error";
      state.error =
        response?.error || "Could not generate a quiz for this page. Please try again.";
      renderAll();
      return;
    }

    state.status = "ready";
    state.quiz = response.quiz;
    state.error = "";
    renderAll();
  } catch (err) {
    if (currentReqId !== requestCounter) return;
    state.status = "error";
    state.error =
      err instanceof Error
        ? err.message
        : "Could not reach Aura background service. Try refreshing the page.";
    renderAll();
  }
}
