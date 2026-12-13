export type TranscriptMessage = {
  readonly info: {
    readonly role: "user" | "assistant" | "system" | string;
  };
  readonly parts: ReadonlyArray<TranscriptPart>;
};

export type TranscriptPart = TextPart | NonTextPart;

export type TextPart = {
  readonly type: "text";
  readonly text: string;
};

export type NonTextPart = {
  readonly type: string;
  readonly [key: string]: unknown;
};

// Role of the line that carries a compaction summary (see session_messages.ts).
export const SUMMARY_ROLE = "summary";

export const OMISSION_MARKER = "[… earlier messages omitted …]";

type TranscriptLine = {
  readonly role: string;
  readonly line: string;
};

function transcriptLines(messages: ReadonlyArray<TranscriptMessage>): ReadonlyArray<TranscriptLine> {
  return messages
    .map((m) => {
      const texts = m.parts
        .filter((p): p is TextPart => p.type === "text")
        .map((p) => p.text)
        .join(" ");
      return { role: m.info.role, line: texts.length === 0 ? "" : `[${m.info.role}] ${texts}` };
    })
    .filter((l) => l.line.length > 0);
}

function joinLines(lines: ReadonlyArray<TranscriptLine>): string {
  return lines.map((l) => l.line).join("\n");
}

export function extractTranscript(messages: ReadonlyArray<TranscriptMessage>): string {
  return joinLines(transcriptLines(messages));
}

export function truncate(text: string, budget: number): string {
  if (budget <= 0) return "";
  if (text.length <= budget) return text;
  return text.slice(text.length - budget);
}

// Keeps the beginning of the text, ending with "…" when it is cut.
export function truncateEnd(text: string, budget: number): string {
  if (budget <= 0) return "";
  if (text.length <= budget) return text;
  return `${text.slice(0, budget - 1)}…`;
}

export function extractTranscriptThenTruncate(
  messages: ReadonlyArray<TranscriptMessage>,
  budget: number,
): string {
  return truncate(extractTranscript(messages), budget);
}

// Fits the summary and the first user line into the budget. The user line keeps at least half of
// it, so a long summary cannot push the task out; each line is cut at its end when too long.
function headText(summary: string | undefined, user: string | undefined, budget: number): string {
  if (summary === undefined || user === undefined) return truncateEnd(summary ?? user ?? "", budget);
  const room = budget - 1;
  const userPart = truncateEnd(user, Math.max(Math.floor(room / 2), room - summary.length));
  const summaryPart = truncateEnd(summary, room - userPart.length);
  return summaryPart.length > 0 ? `${summaryPart}\n${userPart}` : userPart;
}

// Like extractTranscriptThenTruncate, but an over-budget transcript keeps its head: the compaction
// summary when the context starts with one, and the first user message (the task, or the first
// request after the compaction). The head gets at most half the budget; the most recent other
// messages fill the rest, after OMISSION_MARKER.
export function extractTranscriptWithinBudget(
  messages: ReadonlyArray<TranscriptMessage>,
  budget: number,
): string {
  const lines = transcriptLines(messages);
  const full = joinLines(lines);
  if (budget <= 0) return "";
  if (full.length <= budget) return full;

  const summaryIndex = lines[0]?.role === SUMMARY_ROLE ? 0 : -1;
  const userIndex = lines.findIndex((l) => l.role === "user");
  const head = headText(lines[summaryIndex]?.line, lines[userIndex]?.line, Math.floor(budget / 2));
  const separator = `\n${OMISSION_MARKER}\n`;
  const tailBudget = budget - head.length - separator.length;
  if (head.length === 0 || tailBudget <= 0) return truncate(full, budget);

  const rest = joinLines(lines.filter((_, i) => i !== summaryIndex && i !== userIndex));
  return `${head}${separator}${truncate(rest, tailBudget)}`;
}
