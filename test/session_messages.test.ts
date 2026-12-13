import { describe, expect, test } from "bun:test";
import { isTextPart, transcriptFromSessionMessages } from "../src/session_messages";
import { extractTranscript } from "../src/transcript";

const text = (role: string, value: string) => ({ info: { role }, parts: [{ type: "text", text: value }] });

describe("transcriptFromSessionMessages", () => {
  test("should keep a user message with text", () => {
    expect(transcriptFromSessionMessages([{ type: "user", text: "Fix the login bug" }])).toEqual([
      text("user", "Fix the login bug"),
    ]);
  });

  test("should extract text parts from an assistant content array and skip reasoning and tool parts", () => {
    const messages = [
      {
        type: "assistant",
        content: [
          { type: "reasoning", text: "thinking about it" },
          { type: "text", text: "Reading the file." },
          { type: "tool", id: "call_1", name: "read", state: { status: "completed" } },
          { type: "text", text: "Found it." },
        ],
      },
    ];
    expect(transcriptFromSessionMessages(messages)).toEqual([text("assistant", "Reading the file. Found it.")]);
  });

  test("should drop an assistant message with only non-text content", () => {
    const messages = [
      { type: "assistant", content: [{ type: "tool", id: "call_1", name: "read", state: { status: "running" } }] },
    ];
    expect(transcriptFromSessionMessages(messages)).toEqual([]);
  });

  test("should drop non-object entries and messages with empty text", () => {
    const messages = [null, undefined, 42, "user", [], { type: "user", text: "   " }, { type: "assistant", content: [] }];
    expect(transcriptFromSessionMessages(messages)).toEqual([]);
  });

  test("should use the summary of a completed compaction", () => {
    const messages = [
      { type: "compaction", status: "completed", reason: "auto", summary: "Earlier: chose RWLock." },
      { type: "user", text: "Continue" },
    ];
    expect(transcriptFromSessionMessages(messages)).toEqual([
      text("summary", "Earlier: chose RWLock."),
      text("user", "Continue"),
    ]);
  });

  test("should skip running and failed compactions", () => {
    const messages = [
      { type: "compaction", status: "running", reason: "manual", summary: "partial" },
      { type: "compaction", status: "failed", reason: "auto", error: { type: "x", message: "y" } },
    ];
    expect(transcriptFromSessionMessages(messages)).toEqual([]);
  });

  test("should keep synthetic messages", () => {
    expect(transcriptFromSessionMessages([{ type: "synthetic", text: "Subagent finished" }])).toEqual([
      text("synthetic", "Subagent finished"),
    ]);
  });

  test("should skip skill, system, shell and bookkeeping messages", () => {
    const messages = [
      { type: "skill", skill: "s", name: "s", text: "long skill body" },
      { type: "system", text: "project instructions" },
      { type: "shell", command: "ls", status: "exited", output: { output: "a b" } },
      { type: "agent-switched", agent: "build" },
      { type: "model-switched", model: { id: "m", providerID: "p" } },
      { type: "idle", outcome: "succeeded" },
    ];
    expect(transcriptFromSessionMessages(messages)).toEqual([]);
  });

  test("should feed extractTranscript in order", () => {
    const messages = [
      { type: "user", text: "Hi" },
      { type: "assistant", content: [{ type: "text", text: "Hello" }] },
    ];
    expect(extractTranscript(transcriptFromSessionMessages(messages))).toBe("[user] Hi\n[assistant] Hello");
  });
});

describe("isTextPart", () => {
  test("should accept a text part", () => {
    expect(isTextPart({ type: "text", text: "a" })).toBe(true);
  });

  test("should reject other parts and non-objects", () => {
    expect(isTextPart({ type: "reasoning", text: "a" })).toBe(false);
    expect(isTextPart({ type: "text" })).toBe(false);
    expect(isTextPart(null)).toBe(false);
    expect(isTextPart("text")).toBe(false);
  });
});
