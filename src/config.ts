import { dirname, join } from "node:path";
import { parseModelID } from "./model_id";

export type AdvisorConfig = {
  readonly advisorModel: string;
  readonly maxCallsPerSession: number;
  readonly transcriptCharBudget: number;
};

export const DEFAULT_ADVISOR_CONFIG: AdvisorConfig = {
  advisorModel: "opencode-go/kimi-k2.7-code",
  maxCallsPerSession: 20,
  transcriptCharBudget: 20000,
};

type RawOptions = {
  readonly advisorModel?: unknown;
  readonly maxCallsPerSession?: unknown;
  readonly transcriptCharBudget?: unknown;
  readonly [key: string]: unknown;
};

function isPlainObject(value: unknown): value is RawOptions {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pickString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.length > 0 ? value : fallback;
}

// Call counts and character budgets are whole numbers: 2.5 calls would allow 3.
function pickPositiveInteger(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

export function parseAdvisorConfig(opts?: unknown): AdvisorConfig {
  if (!isPlainObject(opts)) {
    return DEFAULT_ADVISOR_CONFIG;
  }

  const advisorModel = pickString(opts.advisorModel, DEFAULT_ADVISOR_CONFIG.advisorModel);
  parseModelID(advisorModel);

  return {
    advisorModel,
    maxCallsPerSession: pickPositiveInteger(opts.maxCallsPerSession, DEFAULT_ADVISOR_CONFIG.maxCallsPerSession),
    transcriptCharBudget: pickPositiveInteger(opts.transcriptCharBudget, DEFAULT_ADVISOR_CONFIG.transcriptCharBudget),
  };
}

export type AdvisorConfigParseResult =
  | { readonly ok: true; readonly config: AdvisorConfig }
  | { readonly ok: false; readonly error: string };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Side-file contents: unlike parseAdvisorConfig, a non-object root is reported as invalid
// so the caller can warn instead of silently using the defaults.
export function parseAdvisorConfigJSON(text: string): AdvisorConfigParseResult {
  try {
    const parsed: unknown = JSON.parse(text);
    return isPlainObject(parsed)
      ? { ok: true, config: parseAdvisorConfig(parsed) }
      : { ok: false, error: "expected a JSON object" };
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
}

function selfAndAncestors(directory: string): ReadonlyArray<string> {
  const parent = dirname(directory);
  return parent === directory ? [directory] : [directory, ...selfAndAncestors(parent)];
}

// Side-files in lookup order, nearest first: `.opencode/oc-advisor.json` from the directory up to
// the filesystem root (the directories OpenCode discovers `.opencode/` in), then the global one.
export function sideFilePaths(directory: string, globalConfigDir: string): ReadonlyArray<string> {
  return [
    ...selfAndAncestors(directory).map((d) => join(d, ".opencode", "oc-advisor.json")),
    join(globalConfigDir, "oc-advisor.json"),
  ];
}
