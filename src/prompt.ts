import type { AdvisorConfig } from "./config";

export const ADVISOR_SYSTEM_PROMPT =
  "You are a senior strategic advisor to a coding agent. " +
  "Your job is to read the current conversation transcript and the executor's question, " +
  "then produce a concise, actionable strategic plan or course correction. " +
  "Focus on the highest-leverage decision: architecture, risks, hidden failure modes, and a recommended next step. " +
  "Be direct and honest about uncertainty. Do not repeat the transcript. " +
  "Do not write code unless a tiny snippet is the clearest way to convey the advice. " +
  "Keep it short: a few paragraphs at most.";

export type AdvisorPromptInput = {
  readonly transcript: string;
  readonly question: string;
  readonly context?: string;
};

export type AdvisorPromptOutput = {
  readonly system: string;
  readonly user: string;
};

export function buildAdvisorPrompt(input: AdvisorPromptInput): AdvisorPromptOutput {
  const sections = [
    `## Current Session Transcript\n${input.transcript}`,
    `## Question\n${input.question}`,
    input.context ? `## Additional Context\n${input.context}` : "",
  ];
  return {
    system: ADVISOR_SYSTEM_PROMPT,
    user: sections.filter((s) => s.length > 0).join("\n\n"),
  };
}

export type AdvisorCommandPromptInput = {
  readonly config: AdvisorConfig;
  // Where the settings come from: inline plugin options, a side-file path, or the defaults.
  readonly source: string;
  // Text typed after `/advisor`, if any.
  readonly args: string;
};

// Prompt sent when the user runs `/advisor`: the model reports the settings the plugin actually
// loaded and explains how to change them. It does not consult the advisor.
export function buildAdvisorCommandPrompt(input: AdvisorCommandPromptInput): string {
  const note = input.args.trim();
  return [
    "The user ran `/advisor` to check or change which higher-intelligence model the `ask_advisor` tool consults. The oc-advisor plugin reports the settings it loaded:",
    [
      `- advisorModel: \`${input.config.advisorModel}\``,
      `- maxCallsPerSession: ${input.config.maxCallsPerSession}`,
      `- transcriptCharBudget: ${input.config.transcriptCharBudget}`,
      `- Source: ${input.source}`,
    ].join("\n"),
    [
      "Report these settings concisely, then explain:",
      "1. How to change them, in the place they come from. Inline options are the `options` object of the `oc-advisor` entry in the `plugins` array of `opencode.json`; without inline options the plugin reads the nearest `.opencode/oc-advisor.json`, then `oc-advisor.json` in OpenCode's global config directory (`$XDG_CONFIG_HOME/opencode/`, or `~/.config/opencode/`). `advisorModel` uses the `provider/model` or `provider/model#variant` form; `opencode models` lists the models available here. OpenCode reloads its watched config directories automatically; `/reload` or a restart applies a change it did not pick up.",
      "2. That `/advisor` does not query the advisor model: the executor consults it through the `ask_advisor` tool.",
    ].join("\n"),
    "Do not modify any configuration file yourself; only explain the steps so the user can edit it by hand.",
    note.length > 0 ? `The user added: ${note}` : "",
  ]
    .filter((s) => s.length > 0)
    .join("\n\n");
}
