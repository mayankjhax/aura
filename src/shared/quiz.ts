export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

export const GEMINI_MODEL_PRESETS = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.5-pro",
  "gemini-2.0-flash"
] as const;

export interface GeneratedQuestion {
  topic: string;
  question: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
}

export interface ArticleQuizQuestion {
  question: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
}

export interface GeneratedArticleQuiz {
  title: string;
  questions: ArticleQuizQuestion[];
}

export const ARTICLE_QUIZ_PASS_PERCENT = 80;

export function evaluateArticleQuizScore(
  correctCount: number,
  total: number
): { percentage: number; passed: boolean; passThreshold: number } {
  const safeTotal = Math.max(1, total);
  const percentage = Math.round((correctCount / safeTotal) * 100);
  return {
    percentage,
    passed: percentage >= ARTICLE_QUIZ_PASS_PERCENT,
    passThreshold: ARTICLE_QUIZ_PASS_PERCENT
  };
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
}

export interface QuizChatContext {
  topic: string;
  question: string;
  options: [string, string, string, string];
  solved: boolean;
  explanation?: string;
}

const QUESTION_ANGLES = [
  "a subtle edge case or surprising behavior",
  "a practical real-world scenario or decision",
  "an underlying mechanism or how it works under the hood",
  "a common misconception or pitfall",
  "a crisp comparison between closely related concepts",
  "a foundational principle applied in an unexpected way",
  "diagnosing why something goes wrong or behaves unexpectedly",
  "a sharp mental model or trade-off"
];

export function parseQuizTopics(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of String(raw || "").split(/[\n,]+/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }

  return result;
}

export function pickRandomTopic(topics: string[]): string {
  return topics[Math.floor(Math.random() * topics.length)];
}

function cleanOptionPrefix(text: string): string {
  return text.trim().replace(/^(?:[A-Da-d]|[1-4])[).:\-]\s+/, "").trim();
}

function shuffleOptions(
  options: [string, string, string, string],
  correctIndex: number
): { options: [string, string, string, string]; correctIndex: number } {
  const indexed = options.map((text, idx) => ({
    text,
    isCorrect: idx === correctIndex
  }));

  for (let i = indexed.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [indexed[i], indexed[j]] = [indexed[j], indexed[i]];
  }

  const nextOptions = indexed.map((item) => item.text) as [string, string, string, string];
  const nextCorrectIndex = indexed.findIndex((item) => item.isCorrect);

  return {
    options: nextOptions,
    correctIndex: nextCorrectIndex >= 0 ? nextCorrectIndex : 0
  };
}

function extractJsonText(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

export async function generateQuestionWithGemini(params: {
  apiKey: string;
  model: string;
  topic: string;
  signal?: AbortSignal;
}): Promise<GeneratedQuestion> {
  const apiKey = params.apiKey.trim();
  const model = (params.model || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
  const topic = params.topic.trim();

  if (!apiKey) {
    throw new Error("Missing Gemini API key. Add it in Aura Settings.");
  }
  if (!topic) {
    throw new Error("No topics configured. Add at least one topic in Aura Settings.");
  }

  const angle = QUESTION_ANGLES[Math.floor(Math.random() * QUESTION_ANGLES.length)];
  const nonce = Math.floor(Math.random() * 1_000_000);

  const prompt = [
    `Generate exactly 1 sharp, concise multiple-choice question on the topic: "${topic}".`,
    `Focus angle: ${angle}. (Variation seed: ${nonce})`,
    `Requirements:`,
    `- Exactly 4 distinct, plausible answer options (no "A)" or "1." prefixes in the option text).`,
    `- Exactly 1 unambiguously correct answer (correctIndex: 0, 1, 2, or 3).`,
    `- Keep the question clear and punchy (1–2 sentences) and options concise.`,
    `- Include a clear, helpful 1–3 sentence explanation of why the correct answer is right.`,
    `- When using mathematical equations or symbols, format them in LaTeX using $...$ for inline math and $$...$$ for block math.`,
    `- Do not include markdown code fences inside JSON string values unless needed for a short inline term.`
  ].join("\n");

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey
    },
    signal: params.signal,
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [{ text: prompt }]
        }
      ],
      generationConfig: {
        temperature: 1.0,
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            question: { type: "STRING" },
            options: {
              type: "ARRAY",
              items: { type: "STRING" }
            },
            correctIndex: { type: "INTEGER" },
            explanation: { type: "STRING" }
          },
          required: ["question", "options", "correctIndex", "explanation"]
        }
      }
    })
  });

  if (!response.ok) {
    let apiMessage = "";
    try {
      const errJson = await response.json();
      apiMessage = errJson?.error?.message || "";
    } catch {
      // Ignore JSON parse error on error response
    }

    if (response.status === 400 || response.status === 401 || response.status === 403) {
      throw new Error(
        apiMessage || "Gemini rejected the request. Check your API key and model in Aura Settings."
      );
    }
    if (response.status === 404) {
      throw new Error(
        `Model "${model}" was not found. Try "${DEFAULT_GEMINI_MODEL}" in Aura Settings.`
      );
    }
    if (response.status === 429) {
      throw new Error("Gemini API rate limit reached. Wait a moment and try again.");
    }
    throw new Error(apiMessage || `Gemini API error (HTTP ${response.status}).`);
  }

  const data = await response.json();
  const textPart = data?.candidates?.[0]?.content?.parts
    ?.map((p: { text?: string }) => p?.text || "")
    .join("");

  if (!textPart) {
    throw new Error("Gemini returned an empty response. Try generating again.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonText(textPart));
  } catch {
    throw new Error("Could not parse the generated question. Try generating again.");
  }

  const obj = parsed as Partial<{
    question: unknown;
    options: unknown;
    correctIndex: unknown;
    explanation: unknown;
  }>;

  const question = typeof obj.question === "string" ? obj.question.trim() : "";
  const explanation = typeof obj.explanation === "string" ? obj.explanation.trim() : "";
  const rawOptions = Array.isArray(obj.options)
    ? obj.options.map((opt) => cleanOptionPrefix(String(opt ?? ""))).filter(Boolean)
    : [];
  const rawCorrectIndex =
    typeof obj.correctIndex === "number"
      ? obj.correctIndex
      : parseInt(String(obj.correctIndex ?? ""), 10);

  if (!question || rawOptions.length !== 4 || !Number.isInteger(rawCorrectIndex) || rawCorrectIndex < 0 || rawCorrectIndex > 3) {
    throw new Error("Generated question format was incomplete. Try generating again.");
  }

  const shuffled = shuffleOptions(
    rawOptions as [string, string, string, string],
    rawCorrectIndex
  );

  return {
    topic,
    question,
    options: shuffled.options,
    correctIndex: shuffled.correctIndex,
    explanation: explanation || "Correct answer confirmed."
  };
}

export async function askGeminiChat(params: {
  apiKey: string;
  model: string;
  history: ChatMessage[];
  prompt: string;
  quizContext?: QuizChatContext | null;
  signal?: AbortSignal;
}): Promise<string> {
  const apiKey = params.apiKey.trim();
  const model = (params.model || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
  const prompt = params.prompt.trim();

  if (!apiKey) {
    throw new Error("Missing Gemini API key. Add it in Aura Settings.");
  }
  if (!prompt) {
    throw new Error("Enter a question or doubt first.");
  }

  const systemParts: string[] = [
    "You are Aura, a concise, sharp assistant inside a minimal monospace terminal on the user's New Tab page.",
    "Answer the user's doubt or question clearly and directly using clean, compact Markdown (bold key terms, inline `code`, short fenced code blocks when helpful, and concise bullet lists).",
    "When writing mathematical equations or formulas, format them in LaTeX using $...$ for inline math and $$...$$ for block equations.",
    "Keep answers focused, accurate, and easy to scan quickly."
  ];

  if (params.quizContext) {
    const ctx = params.quizContext;
    systemParts.push(
      `Optional context — current quiz question on screen (topic: "${ctx.topic}"):`,
      `Question: ${ctx.question}`,
      `Options:\n${ctx.options.map((opt, idx) => `0${idx + 1}. ${opt}`).join("\n")}`
    );
    if (ctx.solved && ctx.explanation) {
      systemParts.push(`The user already solved it. Explanation shown: ${ctx.explanation}`);
    } else {
      systemParts.push(
        "The user has NOT solved the quiz yet. If they ask about concepts or terms from the question, clarify clearly without spoiling which option is correct unless they explicitly ask for the answer."
      );
    }
    systemParts.push(
      "If the user's query is unrelated to the quiz question, answer their query directly without forcing a connection to the quiz."
    );
  }

  const recentHistory = params.history.slice(-10);
  const contents = [
    ...recentHistory.map((msg) => ({
      role: msg.role === "user" ? "user" : "model",
      parts: [{ text: msg.text }]
    })),
    {
      role: "user",
      parts: [{ text: prompt }]
    }
  ];

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey
    },
    signal: params.signal,
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemParts.join("\n") }]
      },
      contents,
      generationConfig: {
        temperature: 0.7
      }
    })
  });

  if (!response.ok) {
    let apiMessage = "";
    try {
      const errJson = await response.json();
      apiMessage = errJson?.error?.message || "";
    } catch {
      // Ignore JSON parse error
    }

    if (response.status === 400 || response.status === 401 || response.status === 403) {
      throw new Error(
        apiMessage || "Gemini rejected the request. Check your API key and model in Aura Settings."
      );
    }
    if (response.status === 404) {
      throw new Error(
        `Model "${model}" was not found. Try "${DEFAULT_GEMINI_MODEL}" in Aura Settings.`
      );
    }
    if (response.status === 429) {
      throw new Error("Gemini API rate limit reached. Wait a moment and try again.");
    }
    throw new Error(apiMessage || `Gemini API error (HTTP ${response.status}).`);
  }

  const data = await response.json();
  const reply = data?.candidates?.[0]?.content?.parts
    ?.map((p: { text?: string }) => p?.text || "")
    .join("")
    .trim();

  if (!reply) {
    throw new Error("Gemini returned an empty reply. Try asking again.");
  }

  return reply;
}

const MAX_ARTICLE_CHARS = 28_000;
const MAX_ARTICLE_QUIZ_QUESTIONS = 10;

function trimArticleContent(raw: string): string {
  const normalized = String(raw || "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (normalized.length <= MAX_ARTICLE_CHARS) {
    return normalized;
  }

  const slice = normalized.slice(0, MAX_ARTICLE_CHARS);
  const lastParagraphBreak = slice.lastIndexOf("\n\n");
  if (lastParagraphBreak > MAX_ARTICLE_CHARS * 0.75) {
    return `${slice.slice(0, lastParagraphBreak).trim()}\n\n[Article truncated for length]`;
  }
  const lastSpace = slice.lastIndexOf(" ");
  return `${slice.slice(0, lastSpace > 0 ? lastSpace : MAX_ARTICLE_CHARS).trim()}\n\n[Article truncated for length]`;
}

function getSuggestedQuestionBounds(wordCount: number): { min: number; max: number } {
  if (wordCount < 300) {
    return { min: 2, max: 3 };
  }
  if (wordCount < 800) {
    return { min: 4, max: 5 };
  }
  if (wordCount < 1600) {
    return { min: 6, max: 7 };
  }
  if (wordCount < 2600) {
    return { min: 7, max: 9 };
  }
  return { min: 8, max: MAX_ARTICLE_QUIZ_QUESTIONS };
}

export async function generateArticleQuizWithGemini(params: {
  apiKey: string;
  model: string;
  title: string;
  url: string;
  content: string;
  signal?: AbortSignal;
}): Promise<GeneratedArticleQuiz> {
  const apiKey = params.apiKey.trim();
  const model = (params.model || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
  const title = (params.title || "Untitled Article").trim();
  const cleanedContent = trimArticleContent(params.content);

  if (!apiKey) {
    throw new Error("Missing Gemini API key. Add it in Aura Settings.");
  }

  const wordCount = cleanedContent.split(/\s+/).filter(Boolean).length;
  if (wordCount < 45 || cleanedContent.length < 250) {
    throw new Error("Not enough article text found on this page to generate a quiz.");
  }

  const { min, max } = getSuggestedQuestionBounds(wordCount);

  const prompt = [
    `You are creating a focused reading-comprehension quiz for a web article.`,
    `Article title: "${title}"`,
    params.url ? `Article URL: ${params.url}` : "",
    `Approximate length: ${wordCount} words.`,
    ``,
    `Task:`,
    `- Generate between ${min} and ${max} multiple-choice questions based on how much distinct, meaningful information the article actually contains. Never pad with fluff or trivial details.`,
    `- These questions will first be shown WITHOUT answer options before the reader reads the article (to prime active reading), and then presented as a multiple-choice quiz at the end.`,
    `- Make each question clear, standalone, and self-contained so it makes sense before reading the article. Focus on core arguments, mechanisms, causes/effects, contrasts, or key takeaways.`,
    `- Do NOT reference paragraph numbers, section order, or phrasing tricks (e.g., avoid "In the third paragraph..." or "Which word did the author use...").`,
    `- Every question must be unambiguously answerable from the article text below.`,
    `- For each question, provide:`,
    `  - "question": 1–2 concise sentences.`,
    `  - "options": exactly 4 distinct, plausible options (concise, no "A)" or "1." prefixes).`,
    `  - "correctIndex": integer 0, 1, 2, or 3.`,
    `  - "explanation": 1–2 clear sentences explaining why the answer is right based on the article.`,
    `- Use plain text (avoid raw markdown code fences or LaTeX unless the article is strictly technical/mathematical).`,
    ``,
    `Article text:`,
    `"""`,
    cleanedContent,
    `"""`
  ]
    .filter(Boolean)
    .join("\n");

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey
    },
    signal: params.signal,
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [{ text: prompt }]
        }
      ],
      generationConfig: {
        temperature: 0.4,
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            questions: {
              type: "ARRAY",
              items: {
                type: "OBJECT",
                properties: {
                  question: { type: "STRING" },
                  options: {
                    type: "ARRAY",
                    items: { type: "STRING" }
                  },
                  correctIndex: { type: "INTEGER" },
                  explanation: { type: "STRING" }
                },
                required: ["question", "options", "correctIndex", "explanation"]
              }
            }
          },
          required: ["questions"]
        }
      }
    })
  });

  if (!response.ok) {
    let apiMessage = "";
    try {
      const errJson = await response.json();
      apiMessage = errJson?.error?.message || "";
    } catch {
      // Ignore JSON parse error on error response
    }

    if (response.status === 400 || response.status === 401 || response.status === 403) {
      throw new Error(
        apiMessage || "Gemini rejected the request. Check your API key and model in Aura Settings."
      );
    }
    if (response.status === 404) {
      throw new Error(
        `Model "${model}" was not found. Try "${DEFAULT_GEMINI_MODEL}" in Aura Settings.`
      );
    }
    if (response.status === 429) {
      throw new Error("Gemini API rate limit reached. Wait a moment and try again.");
    }
    throw new Error(apiMessage || `Gemini API error (HTTP ${response.status}).`);
  }

  const data = await response.json();
  const textPart = data?.candidates?.[0]?.content?.parts
    ?.map((p: { text?: string }) => p?.text || "")
    .join("");

  if (!textPart) {
    throw new Error("Gemini returned an empty response. Try generating again.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonText(textPart));
  } catch {
    throw new Error("Could not parse the generated quiz. Try generating again.");
  }

  const rawQuestions = Array.isArray((parsed as { questions?: unknown })?.questions)
    ? ((parsed as { questions: unknown[] }).questions)
    : [];

  const questions: ArticleQuizQuestion[] = [];

  for (const item of rawQuestions) {
    if (questions.length >= MAX_ARTICLE_QUIZ_QUESTIONS) break;
    const obj = item as Partial<{
      question: unknown;
      options: unknown;
      correctIndex: unknown;
      explanation: unknown;
    }>;

    const question = typeof obj.question === "string" ? obj.question.trim() : "";
    const explanation = typeof obj.explanation === "string" ? obj.explanation.trim() : "";
    const rawOptions = Array.isArray(obj.options)
      ? obj.options.map((opt) => cleanOptionPrefix(String(opt ?? ""))).filter(Boolean)
      : [];
    const rawCorrectIndex =
      typeof obj.correctIndex === "number"
        ? obj.correctIndex
        : parseInt(String(obj.correctIndex ?? ""), 10);

    if (
      !question ||
      rawOptions.length !== 4 ||
      !Number.isInteger(rawCorrectIndex) ||
      rawCorrectIndex < 0 ||
      rawCorrectIndex > 3
    ) {
      continue;
    }

    const shuffled = shuffleOptions(
      rawOptions as [string, string, string, string],
      rawCorrectIndex
    );

    questions.push({
      question,
      options: shuffled.options,
      correctIndex: shuffled.correctIndex,
      explanation: explanation || "Correct answer confirmed from the article."
    });
  }

  if (questions.length === 0) {
    throw new Error("Could not generate valid questions for this article. Try again.");
  }

  return {
    title,
    questions
  };
}

