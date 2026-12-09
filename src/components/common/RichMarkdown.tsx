import React from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";

const REMARK_PLUGINS = [remarkGfm, remarkMath];
const REHYPE_PLUGINS: [typeof rehypeKatex, { throwOnError: boolean; strict: boolean }][] = [
  [rehypeKatex, { throwOnError: false, strict: false }]
];

/**
 * Normalizes LaTeX \(...\) and \[...\] delimiters into $...$ and $$...$$
 * outside of fenced and inline code blocks so remark-math parses them reliably.
 */
export function normalizeLatexDelimiters(input: string): string {
  if (!input || (!input.includes("\\(") && !input.includes("\\["))) {
    return input;
  }

  let out = "";
  let i = 0;
  const len = input.length;

  while (i < len) {
    // Skip fenced code blocks ```...```
    if (input.startsWith("```", i)) {
      const end = input.indexOf("```", i + 3);
      if (end === -1) {
        out += input.slice(i);
        break;
      }
      out += input.slice(i, end + 3);
      i = end + 3;
      continue;
    }

    // Skip inline code `...`
    if (input[i] === "`") {
      let tickCount = 1;
      while (i + tickCount < len && input[i + tickCount] === "`") {
        tickCount += 1;
      }
      const fence = "`".repeat(tickCount);
      const end = input.indexOf(fence, i + tickCount);
      if (end === -1) {
        out += input.slice(i);
        break;
      }
      out += input.slice(i, end + tickCount);
      i = end + tickCount;
      continue;
    }

    // Block math \[ ... \] -> $$ ... $$
    if (input[i] === "\\" && input[i + 1] === "[") {
      const end = input.indexOf("\\]", i + 2);
      if (end !== -1) {
        const expr = input.slice(i + 2, end).trim();
        out += `\n$$\n${expr}\n$$\n`;
        i = end + 2;
        continue;
      }
    }

    // Inline math \( ... \) -> $ ... $
    if (input[i] === "\\" && input[i + 1] === "(") {
      const end = input.indexOf("\\)", i + 2);
      if (end !== -1) {
        const expr = input.slice(i + 2, end).trim();
        out += `$${expr}$`;
        i = end + 2;
        continue;
      }
    }

    out += input[i];
    i += 1;
  }

  return out;
}

const baseComponents: Components = {
  a: ({ href, children, ...props }) => (
    <a href={href} target="_blank" rel="noopener noreferrer" {...props}>
      {children}
    </a>
  )
};

const inlineComponents: Components = {
  ...baseComponents,
  p: ({ children }) => <>{children}</>
};

interface RichMarkdownProps {
  children: string;
  inline?: boolean;
}

export const RichMarkdown: React.FC<RichMarkdownProps> = ({ children, inline = false }) => {
  if (!children) return null;
  const normalized = normalizeLatexDelimiters(children);

  return (
    <ReactMarkdown
      remarkPlugins={REMARK_PLUGINS}
      rehypePlugins={REHYPE_PLUGINS}
      components={inline ? inlineComponents : baseComponents}
    >
      {normalized}
    </ReactMarkdown>
  );
};
