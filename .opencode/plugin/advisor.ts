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
import { buildAdvisorPrompt } from "../../src/prompt";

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

// The first side-file that exists wins. An invalid one is reported and the defaults apply.
function readConfigFile(directory: string): AdvisorConfig {
  // OpenCode's global config directory: $XDG_CONFIG_HOME/opencode, else ~/.config/opencode.
  const globalConfigDir = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "opencode");
  for (const path of sideFilePaths(directory, globalConfigDir)) {
    const text = readTextFile(path);
    if (text === undefined) continue;
    const result = parseAdvisorConfigJSON(text);
    if (result.ok) return result.config;
    console.warn(`[oc-advisor] Ignoring invalid ${path} (${result.error}); using the default settings.`);
    return DEFAULT_ADVISOR_CONFIG;
  }
  return DEFAULT_ADVISOR_CONFIG;
}

export default Plugin.define({
  id: "oc-advisor",
  async setup(ctx) {
    const hasOptions = isPlainObject(ctx.options) && Object.keys(ctx.options).length > 0;
    const config: AdvisorConfig = hasOptions
      ? parseAdvisorConfig(ctx.options)
      : readConfigFile(ctx.location.directory);
    const { providerID, modelID, variant } = parseModelID(config.advisorModel);
    const limiter = new RateLimiter(config.maxCallsPerSession);

    // Drop a session's call count once the session is deleted, so the limiter does not keep one
    // entry per session for the life of the server.
    const events = new AbortController();
    void (async () => {
      for await (const event of ctx.event.subscribe({ types: ["session.deleted"], signal: events.signal })) {
        limiter.reset(event.data.sessionID);
      }
    })().catch((error: unknown) => {
      if (!events.signal.aborted) console.warn(`[oc-advisor] Stopped listening for deleted sessions: ${String(error)}`);
    });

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

    return () => events.abort();
  },
});
