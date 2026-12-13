import { describe, expect, test } from "bun:test";
import { InvalidModelError } from "../src/model_id";
import { DEFAULT_ADVISOR_CONFIG, parseAdvisorConfig, parseAdvisorConfigJSON, sideFilePaths } from "../src/config";

describe("parseAdvisorConfig", () => {
  test("should return default config when options is undefined", () => {
    expect(parseAdvisorConfig(undefined)).toEqual(DEFAULT_ADVISOR_CONFIG);
    expect(parseAdvisorConfig(undefined)).toEqual({
      advisorModel: "opencode-go/kimi-k2.7-code",
      maxCallsPerSession: 20,
      transcriptCharBudget: 20000,
    });
  });

  test("should override advisorModel when provided", () => {
    const cfg = parseAdvisorConfig({ advisorModel: "anthropic/claude-opus-4-20250514" });
    expect(cfg.advisorModel).toBe("anthropic/claude-opus-4-20250514");
    expect(cfg.maxCallsPerSession).toBe(20);
    expect(cfg.transcriptCharBudget).toBe(20000);
  });

  test("should override maxCallsPerSession with positive number", () => {
    expect(parseAdvisorConfig({ maxCallsPerSession: 5 }).maxCallsPerSession).toBe(5);
  });

  test("should ignore non-positive maxCallsPerSession and fall back to default", () => {
    expect(parseAdvisorConfig({ maxCallsPerSession: 0 }).maxCallsPerSession).toBe(20);
    expect(parseAdvisorConfig({ maxCallsPerSession: -3 }).maxCallsPerSession).toBe(20);
  });

  test("should ignore non-integer maxCallsPerSession and fall back to default", () => {
    expect(parseAdvisorConfig({ maxCallsPerSession: 2.5 }).maxCallsPerSession).toBe(20);
    expect(parseAdvisorConfig({ maxCallsPerSession: Number.POSITIVE_INFINITY }).maxCallsPerSession).toBe(20);
  });

  test("should ignore non-integer transcriptCharBudget and fall back to default", () => {
    expect(parseAdvisorConfig({ transcriptCharBudget: 1000.5 }).transcriptCharBudget).toBe(20000);
  });

  test("should override transcriptCharBudget with positive number", () => {
    expect(parseAdvisorConfig({ transcriptCharBudget: 5000 }).transcriptCharBudget).toBe(5000);
  });

  test("should ignore non-positive transcriptCharBudget and fall back to default", () => {
    expect(parseAdvisorConfig({ transcriptCharBudget: 0 }).transcriptCharBudget).toBe(20000);
  });

  test("should validate advisorModel format and throw when invalid", () => {
    expect(() => parseAdvisorConfig({ advisorModel: "no-slash-string" })).toThrow(InvalidModelError);
  });

  test("should ignore unknown keys in options", () => {
    const cfg = parseAdvisorConfig({ foo: "bar", advisorModel: "opencode-go/glm-5.2" });
    expect(cfg).toEqual({
      advisorModel: "opencode-go/glm-5.2",
      maxCallsPerSession: 20,
      transcriptCharBudget: 20000,
    });
  });

  test("should ignore non-object options and return default", () => {
    expect(parseAdvisorConfig("foo" as unknown)).toEqual(DEFAULT_ADVISOR_CONFIG);
    expect(parseAdvisorConfig(null as unknown)).toEqual(DEFAULT_ADVISOR_CONFIG);
  });

  test("should ignore wrong-typed advisorModel and fall back to default", () => {
    const cfg = parseAdvisorConfig({ advisorModel: 123 as unknown });
    expect(cfg.advisorModel).toBe("opencode-go/kimi-k2.7-code");
  });

  test("should ignore wrong-typed numeric options and fall back to default", () => {
    const cfg = parseAdvisorConfig({
      maxCallsPerSession: "20" as unknown,
      transcriptCharBudget: "5000" as unknown,
    });
    expect(cfg.maxCallsPerSession).toBe(20);
    expect(cfg.transcriptCharBudget).toBe(20000);
  });
});

describe("parseAdvisorConfigJSON", () => {
  test("should parse a valid JSON object and override advisorModel", () => {
    const text = JSON.stringify({ advisorModel: "anthropic/claude-opus-4-20250514" });
    const result = parseAdvisorConfigJSON(text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.config.advisorModel).toBe("anthropic/claude-opus-4-20250514");
    expect(result.config.maxCallsPerSession).toBe(20);
  });

  test("should accept an empty object and use the defaults", () => {
    expect(parseAdvisorConfigJSON("{}")).toEqual({ ok: true, config: DEFAULT_ADVISOR_CONFIG });
  });

  test("should report malformed JSON as invalid", () => {
    expect(parseAdvisorConfigJSON("{not json").ok).toBe(false);
  });

  test("should report an empty string as invalid", () => {
    expect(parseAdvisorConfigJSON("").ok).toBe(false);
  });

  test("should report JSON that is not an object as invalid", () => {
    expect(parseAdvisorConfigJSON("123")).toEqual({ ok: false, error: "expected a JSON object" });
    expect(parseAdvisorConfigJSON("null")).toEqual({ ok: false, error: "expected a JSON object" });
    expect(parseAdvisorConfigJSON("[]")).toEqual({ ok: false, error: "expected a JSON object" });
  });

  test("should report an invalid advisorModel as invalid with its message", () => {
    expect(parseAdvisorConfigJSON(JSON.stringify({ advisorModel: "no-slash-string" }))).toEqual({
      ok: false,
      error: "Invalid model id: no-slash-string",
    });
  });
});

describe("sideFilePaths", () => {
  test("should list .opencode/oc-advisor.json from the directory up to the root, then the global file", () => {
    expect(sideFilePaths("/repo/packages/app", "/home/u/.config/opencode")).toEqual([
      "/repo/packages/app/.opencode/oc-advisor.json",
      "/repo/packages/.opencode/oc-advisor.json",
      "/repo/.opencode/oc-advisor.json",
      "/.opencode/oc-advisor.json",
      "/home/u/.config/opencode/oc-advisor.json",
    ]);
  });

  test("should handle the filesystem root as the directory", () => {
    expect(sideFilePaths("/", "/cfg/opencode")).toEqual(["/.opencode/oc-advisor.json", "/cfg/opencode/oc-advisor.json"]);
  });
});
