import { describe, expect, test } from "bun:test";
import {
  OMISSION_MARKER,
  extractTranscript,
  extractTranscriptThenTruncate,
  extractTranscriptWithinBudget,
  truncate,
  truncateEnd,
} from "../src/transcript";

describe("extractTranscript", () => {
  test("should extract text parts from a message and join with role prefix", () => {
    const messages = [
      {
        info: { role: "user" as const },
        parts: [
          { type: "text" as const, text: "Hello" },
          { type: "tool" as const, id: "x", name: "n", input: {} },
        ],
      },
    ];
    expect(extractTranscript(messages)).toBe("[user] Hello");
  });

  test("should join multiple messages with newline", () => {
    const messages = [
      { info: { role: "user" as const }, parts: [{ type: "text" as const, text: "Hi" }] },
      { info: { role: "assistant" as const }, parts: [{ type: "text" as const, text: "Hello" }] },
    ];
    expect(extractTranscript(messages)).toBe("[user] Hi\n[assistant] Hello");
  });

  test("should handle empty messages array producing empty transcript", () => {
    expect(extractTranscript([])).toBe("");
  });

  test("should skip messages with no text parts", () => {
    const messages = [
      { info: { role: "user" as const }, parts: [{ type: "tool" as const, id: "x", name: "n", input: {} }] },
    ];
    expect(extractTranscript(messages)).toBe("");
  });
});

describe("truncate", () => {
  test("should keep most recent content within char budget and drop oldest", () => {
    const text = "[user]aaa[assistant]bbb[user]ccc";
    expect(truncate(text, 10)).toBe(text.slice(text.length - 10));
  });

  test("should return full text when within budget", () => {
    expect(truncate("abcde", 100)).toBe("abcde");
  });

  test("should return empty string when budget is 0", () => {
    expect(truncate("abc", 0)).toBe("");
  });

  test("should return empty string when budget is negative", () => {
    expect(truncate("abc", -5)).toBe("");
  });

  test("should return empty string for empty text", () => {
    expect(truncate("", 10)).toBe("");
  });
});

describe("extractTranscriptThenTruncate", () => {
  test("should extract then truncate in one call", () => {
    const messages = [
      { info: { role: "user" as const }, parts: [{ type: "text" as const, text: "AAAAAAAAAA" }] },
      { info: { role: "assistant" as const }, parts: [{ type: "text" as const, text: "BBBBBBBBBB" }] },
      { info: { role: "user" as const }, parts: [{ type: "text" as const, text: "CCCCCCCCCC" }] },
    ];
    const transcript = extractTranscript(messages);
    const expected = truncate(transcript, 15);
    expect(extractTranscriptThenTruncate(messages, 15)).toBe(expected);
  });

  test("should return empty string for empty messages with a budget", () => {
    expect(extractTranscriptThenTruncate([], 100)).toBe("");
  });
});

describe("truncateEnd", () => {
  test("should keep the beginning and end with an ellipsis when cut", () => {
    expect(truncateEnd("abcdefgh", 5)).toBe("abcd…");
  });

  test("should return the text unchanged within budget", () => {
    expect(truncateEnd("abc", 3)).toBe("abc");
  });

  test("should return empty string when budget is 0 or negative", () => {
    expect(truncateEnd("abc", 0)).toBe("");
    expect(truncateEnd("abc", -1)).toBe("");
  });
});

describe("extractTranscriptWithinBudget", () => {
  const msg = (role: string, text: string) => ({ info: { role }, parts: [{ type: "text" as const, text }] });
  const long = (c: string) => c.repeat(200);

  test("should return the full transcript when it fits", () => {
    const messages = [msg("user", "Hi"), msg("assistant", "Hello")];
    expect(extractTranscriptWithinBudget(messages, 100)).toBe(extractTranscript(messages));
  });

  test("should keep the first user message, the marker and the most recent messages when over budget", () => {
    const messages = [msg("user", "TASK"), msg("assistant", long("a")), msg("assistant", long("b")), msg("user", "LAST")];
    const out = extractTranscriptWithinBudget(messages, 300);
    expect(out.startsWith(`[user] TASK\n${OMISSION_MARKER}\n`)).toBe(true);
    expect(out.endsWith("[user] LAST")).toBe(true);
    expect(out).not.toContain("[assistant] aaa");
    expect(out.length).toBeLessThanOrEqual(300);
  });

  test("should keep a leading compaction summary and the first user message after it", () => {
    const messages = [
      msg("summary", "SUMMARY"),
      msg("assistant", long("a")),
      msg("user", "NEXT"),
      msg("assistant", long("b")),
      msg("user", "LAST"),
    ];
    const out = extractTranscriptWithinBudget(messages, 300);
    expect(out.startsWith(`[summary] SUMMARY\n[user] NEXT\n${OMISSION_MARKER}\n`)).toBe(true);
    expect(out.endsWith("[user] LAST")).toBe(true);
    expect(out.length).toBeLessThanOrEqual(300);
  });

  test("should keep the first user message whole when it is also the latest message", () => {
    const messages = [msg("summary", long("s")), msg("assistant", long("a")), msg("user", "LAST")];
    const out = extractTranscriptWithinBudget(messages, 200);
    const head = out.split(`\n${OMISSION_MARKER}\n`)[0]!;
    expect(head.endsWith("\n[user] LAST")).toBe(true);
    expect(head.length).toBe(100);
    expect(out.length).toBeLessThanOrEqual(200);
  });

  test("should give the first user message at least half of the head when both are long", () => {
    const messages = [msg("summary", long("s")), msg("user", long("u")), msg("assistant", "END")];
    const out = extractTranscriptWithinBudget(messages, 200);
    const [summary, user] = out.split(`\n${OMISSION_MARKER}\n`)[0]!.split("\n");
    expect(user!.startsWith("[user] uuu")).toBe(true);
    expect(user!.length).toBe(49);
    expect(summary!.length).toBe(50);
    expect(out.endsWith("[assistant] END")).toBe(true);
  });

  test("should cap the head at half the budget, keeping its beginning", () => {
    const messages = [msg("summary", long("s")), msg("assistant", long("a")), msg("assistant", "END")];
    const out = extractTranscriptWithinBudget(messages, 200);
    const head = out.split(`\n${OMISSION_MARKER}\n`)[0]!;
    expect(head.length).toBe(100);
    expect(head.startsWith("[summary] sss")).toBe(true);
    expect(head.endsWith("…")).toBe(true);
    expect(out.endsWith("[assistant] END")).toBe(true);
    expect(out.length).toBeLessThanOrEqual(200);
  });

  test("should fall back to keeping only the tail when there is no head to keep", () => {
    const messages = [msg("assistant", long("a")), msg("assistant", "END")];
    expect(extractTranscriptWithinBudget(messages, 50)).toBe(truncate(extractTranscript(messages), 50));
  });

  test("should fall back to keeping only the tail when the budget cannot fit the marker", () => {
    const messages = [msg("user", "TASK"), msg("assistant", long("a"))];
    expect(extractTranscriptWithinBudget(messages, 20)).toBe(truncate(extractTranscript(messages), 20));
  });

  test("should never exceed the budget", () => {
    const messages = [msg("summary", long("s")), msg("user", long("u")), msg("assistant", long("a")), msg("user", "LAST")];
    for (const budget of [1, 10, 40, 41, 100, 333, 700, 1000]) {
      expect(extractTranscriptWithinBudget(messages, budget).length).toBeLessThanOrEqual(budget);
    }
  });

  test("should return empty string when budget is 0 or negative", () => {
    expect(extractTranscriptWithinBudget([msg("user", "Hi")], 0)).toBe("");
    expect(extractTranscriptWithinBudget([msg("user", "Hi")], -1)).toBe("");
  });
});
