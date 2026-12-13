import { Plugin } from "@opencode/plugin";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import type { AdvisorConfig } from "../../src/config";
import { DEFAULT_ADVISOR_CONFIG, parseAdvisorConfig, parseAdvisorConfigJSON, sideFilePaths } from "../../src/config";
import { parseModelID } from "../../src/model_id";
import { RateLimiter } from "../../src/rate_limiter";
import { extractTranscriptThenTruncate } from "../../src/transcript";
import { transcriptFromSessionMessages } from "../../src/session_messages";
import { buildAdvisorCommandPrompt, buildAdvisorPrompt } from "../../src/prompt";

const BLOCKED_TITLE = "Advisor blocked";
const ERROR_TITLE = "Advisor error";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isMissingFile(error: unknown): boolean {
  return isPlainObject(error) && error.code === "ENOENT";
}

// Returns undefined when the file does not exist; any other read failure is reported.
function readTextFile(path: string): string | undefined {
  try {
    return readFileSync(path, "utf-8");
  } catch (error) {
    if (!isMissingFile(error)) {
      console.warn(`[oc-advisor] Cannot read ${path}: ${String(error)}`);
    }
    return undefined;
  }
}

type LoadedConfig = {
  readonly config: AdvisorConfig;
  // Shown by `/advisor`: where the settings come from.
  readonly source: string;
};

// The first side-file that exists wins. An invalid one is reported and the defaults apply.
function readConfigFile(directory: string): LoadedConfig {
  // OpenCode's global config directory: $XDG_CONFIG_HOME/opencode, else ~/.config/opencode.
  const globalConfigDir = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "opencode");
  for (const path of sideFilePaths(directory, globalConfigDir)) {
    const text = readTextFile(path);
    if (text === undefined) continue;
    const result = parseAdvisorConfigJSON(text);
    if (result.ok) return { config: result.config, source: `side-file \`${path}\`` };
    console.warn(`[oc-advisor] Ignoring invalid ${path} (${result.error}); using the default settings.`);
    return { config: DEFAULT_ADVISOR_CONFIG, source: `built-in defaults (\`${path}\` is invalid: ${result.error})` };
  }
  return { config: DEFAULT_ADVISOR_CONFIG, source: "built-in defaults (no inline options and no oc-advisor.json found)" };
}

export default Plugin.define({
  id: "oc-advisor",
  async setup(ctx) {
    const hasOptions = isPlainObject(ctx.options) && Object.keys(ctx.options).length > 0;
    const { config, source }: LoadedConfig = hasOptions
      ? { config: parseAdvisorConfig(ctx.options), source: "inline plugin options in `opencode.json`" }
      : readConfigFile(ctx.location.directory);
    const { providerID, modelID, variant } = parseModelID(config.advisorModel);
    const limiter = new RateLimiter(config.maxCallsPerSession);

    await ctx.tool.transform((editor) => {
      editor.add({
        name: "ask_advisor",
        description:
          "Consult a senior advisor model for strategic guidance, architecture review, a second opinion, or a course correction when you are stuck or unsure. Use this sparingly, only when a non-obvious design decision or hidden risk is in play. The advisor runs on a separate, higher-intelligence model and receives the current session transcript plus your question.",
        input: {
          type: "object",
          properties: {
            question: {
              type: "string",
              description: "The specific question or decision you want advice on. Be concrete.",
            },
            context: {
              type: "string",
              description:
                "Optional extra context: file paths, code snippets, prior decisions, or constraints the advisor should weigh.",
            },
          },
          required: ["question"],
          additionalProperties: false,
        },
        async execute(input, toolCtx) {
          const args = input as { question?: unknown; context?: unknown };
          const question = typeof args.question === "string" ? args.question.trim() : "";
          const extraContext = typeof args.context === "string" ? args.context : undefined;
          if (question.length === 0) {
            return {
              content: "ask_advisor requires a non-empty 'question'.",
              metadata: { title: ERROR_TITLE },
            };
          }

          const acquired = limiter.tryAcquire(toolCtx.sessionID);
          if (!acquired.allowed) {
            return {
              content: `Advisor call limit (${config.maxCallsPerSession}) reached for this session. Raise "maxCallsPerSession" in the plugin options or .opencode/oc-advisor.json, or start a new session.`,
              metadata: { title: BLOCKED_TITLE },
            };
          }

          try {
            const messages = await ctx.session.context({ sessionID: toolCtx.sessionID });
            const transcript = extractTranscriptThenTruncate(
              transcriptFromSessionMessages(messages),
              config.transcriptCharBudget,
            );
            const { system, user } = buildAdvisorPrompt({
              transcript,
              question,
              context: extraContext,
            });

            // generate.text takes a single prompt (no separate system message) and stores nothing in the session.
            const result = await ctx.experimental.generate.text(
              {
                model: { providerID, id: modelID, ...(variant === undefined ? {} : { variant }) },
                prompt: `${system}\n\n---\n\n${user}`,
              },
              { signal: toolCtx.signal },
            );

            limiter.commit(toolCtx.sessionID);
            const text = result.text.trim();
            return {
              content: text.length > 0 ? text : "(advisor returned no text response)",
              metadata: { title: `Advisor Response (${config.advisorModel})` },
            };
          } catch (error) {
            limiter.refund(toolCtx.sessionID);
            return {
              content: `Advisor model (${config.advisorModel}) failed: ${String(error)}`,
              metadata: { title: ERROR_TITLE },
            };
          }
        },
      });
    });

    await ctx.command.transform((editor) => {
      editor.add({
        name: "advisor",
        description: "Show the current advisor model setting and explain how to change it",
        execute: async ({ sessionID, prompt, delivery }) => {
          await ctx.session.prompt({
            ...prompt,
            sessionID,
            text: buildAdvisorCommandPrompt({ config, source, args: prompt.text }),
            delivery,
          });
        },
      });
    });
  },
});
