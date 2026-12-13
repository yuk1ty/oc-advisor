# oc-advisor

An OpenCode plugin that lets a fast, inexpensive executor model (e.g. DeepSeek V4 Flash) consult a smarter, higher-intelligence model (e.g. GLM-5.2, Kimi, Claude) for strategic advice when it gets stuck during a task.

Inspired by Claude Code's `/advisor` tool (the pattern where the executor model asks an advisor model for guidance mid-generation), reimagined for OpenCode.

---

## Overview

oc-advisor provides **two entry points**:

| Entry point | Role | Invoked by |
|-------------|------|------------|
| `/advisor` command | Selects and configures **which upstream model to consult** (the advisor model) | User |
| `ask_advisor` tool | Performs the **actual query** to the advisor model (passes the full conversation transcript and receives strategic advice) | Executor model (autonomous) |

The executor model does **not** get instant advice by invoking `/advisor`. `/advisor` is merely an entry point for selecting and confirming the advisor model. The `ask_advisor` tool is the sole path that performs the actual query.

### Flow

```
User: /advisor         → Shows / guides changes to the advisor settings
User: (lets executor model work)
Executor: (gets stuck)  → Calls ask_advisor tool
                        → Advisor model reads the full conversation history and generates strategic advice
                        → Executor continues based on that advice
```

For design rationale, module boundaries, and internal mechanisms, see [ARCHITECTURE.md](./ARCHITECTURE.md).

---

## Requirements

- [OpenCode](https://opencode.ai) V2 (the V2 plugin API; tested with OpenCode 2.5.1). V1 is not supported.
- Credentials for the provider you want to use as the advisor model, configured in OpenCode (`opencode auth login`)
- Bun, to run the tests

---

## Installation

### A. From npm (recommended)

Register the package in your project's `opencode.json`. OpenCode installs package plugins itself, so no `bun add` is needed:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    "oc-advisor"
  ]
}
```

That's it — the `ask_advisor` tool is now available. The default advisor model (`opencode-go/kimi-k2.7-code`) is used out of the box.

To override options, pass them inline with the plugin entry:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "oc-advisor",
      "options": {
        "advisorModel": "opencode-go/glm-5.2",
        "maxCallsPerSession": 30,
        "transcriptCharBudget": 30000
      }
    }
  ]
}
```

Until the package is published on npm, install it from GitHub instead: use `"github:yuk1ty/oc-advisor"` as the package name in either form above (append `#<branch-or-tag>` to pin a ref). OpenCode installs Git packages itself and loads the TypeScript sources directly, so no build step is involved.

Or keep the string entry and put the options in a side-file at `.opencode/oc-advisor.json` (see [How to override](#how-to-override)).

The `/advisor` command is not part of the package: it ships as [`.opencode/command/advisor.md`](./.opencode/command/advisor.md) in this repository. Copy it to your project's `.opencode/commands/` (or `~/.config/opencode/commands/`) to use it elsewhere.

### B. Global usage (personal)

To use the plugin across all projects, add it to your global OpenCode config:

```bash
opencode plugin add oc-advisor
```

or edit `~/.config/opencode/opencode.json` by hand, with the same `plugins` entry as above (inline options included).

For global options without inline options, place a side-file at `$XDG_CONFIG_HOME/opencode/oc-advisor.json` (`~/.config/opencode/oc-advisor.json` when `XDG_CONFIG_HOME` is unset):

```json
{
  "advisorModel": "opencode-go/glm-5.2"
}
```

The plugin checks the nearest project-local side-file first; if absent, it falls back to the global one; if neither is present, defaults apply.

### C. Using a local clone in another project (pre-publish / development)

To use your clone in another project, install its dependencies once:

```bash
bun install
```

Then point the other project's `opencode.json` at the clone's directory. OpenCode loads a local plugin directory through its `package.json` `exports`, i.e. the TypeScript entry `.opencode/plugin/advisor.ts`, so source edits apply without a build:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "/path/to/oc-advisor",
      "options": { "advisorModel": "opencode-go/glm-5.2" }
    }
  ]
}
```

Configured local paths must be directories.

### D. From source (for development / contributors)

Clone this repository and run OpenCode directly from it. OpenCode discovers `.opencode/plugin/advisor.ts` and loads the TypeScript source, so source edits take effect without a build:

```bash
git clone https://github.com/yuk1ty/oc-advisor.git
cd oc-advisor
bun install
opencode
```

To run the unit tests on `src/`:

```bash
bun test
```

The package ships the TypeScript sources (`.opencode/plugin/` and `src/`) plus documentation; OpenCode V2 loads them directly, so there is no build step. `@opencode/plugin` is a regular dependency, installed with the package.

> Do not add `build`, `prepare`, `prepack` or install lifecycle scripts to `package.json`: npm then "prepares" Git installs by spawning `npm install`, and that step fails inside OpenCode 2.5.1, so installing from GitHub would break.

---

## Configuring the Advisor Model

### Defaults

| Setting | Default |
|---------|---------|
| `advisorModel` | `opencode-go/kimi-k2.7-code` |
| `maxCallsPerSession` | `20` |
| `transcriptCharBudget` | `20000` |

The default is Kimi K2.7 Code, available under the OpenCode Go provider (confirmed via the [OpenCode Go models list](https://opencode.ai/docs/go/)).

### How to override

Pass options inline with the plugin entry in `opencode.json` (see [Installation](#a-from-npm-recommended)). Non-empty inline options take precedence over any side-file.

Without inline options, the plugin reads a side-file. Create or edit `.opencode/oc-advisor.json` in your project root (the plugin uses the nearest one from the directory OpenCode runs in, so it is also found from subdirectories):

```json
{
  "advisorModel": "opencode-go/glm-5.2",
  "maxCallsPerSession": 30,
  "transcriptCharBudget": 30000
}
```

For global use, place the file at `$XDG_CONFIG_HOME/opencode/oc-advisor.json` (`~/.config/opencode/oc-advisor.json` when `XDG_CONFIG_HOME` is unset). Project-local settings take precedence over global; both take precedence over the built-in defaults.

### Example advisor models

| Model | Setting string | Intended use |
|-------|----------------|--------------|
| Kimi K2.7 Code (default) | `opencode-go/kimi-k2.7-code` | Coding-focused, available via OpenCode Go subscription |
| GLM-5.2 | `opencode-go/glm-5.2` | General-purpose high-intelligence model in OpenCode Go |
| DeepSeek V4 Pro | `opencode-go/deepseek-v4-pro` | Reasoning-heavy tasks |
| Claude Opus | `anthropic/claude-opus-4-20250514` | Anthropic alternative (requires Anthropic provider auth) |

### ⚠️ Important configuration notes

- Inline options (`{"package": "oc-advisor", "options": {...}}`) are the V2 way to configure the plugin. The side-file exists because V1 only accepted package names in the plugin array; it is kept as a fallback for compatibility.
- The side-file is optional. If absent, defaults are used. If present but unreadable or invalid (unparseable JSON, non-object root, invalid `advisorModel`), the plugin logs a warning (`[oc-advisor] Ignoring invalid …`) to the OpenCode server log and defaults apply.
- `advisorModel` must use the `provider/model` format (e.g. `opencode-go/kimi-k2.7-code`), like OpenCode model references. It is split on the first `/` into provider ID and model ID, so IDs like `lmstudio/google/gemma-3n-e4b` (where the model side contains `/`) are also supported. An optional `#variant` suffix selects one of the model's variants, such as a reasoning effort (e.g. `anthropic/claude-sonnet-5-5#high`); the available names depend on the model.
- An invalid `advisorModel` (no `/`, empty string, etc.) in inline options makes the plugin fail to load.

---

## `/advisor` Command — Model Selection & Configuration

`/advisor` is a command to **check the current advisor configuration and guide configuration changes**.

```
/advisor
```

When executed, the executor model looks for the active settings (inline `options` of the `oc-advisor` entry in `opencode.json`, then `.opencode/oc-advisor.json`, then the global side-file, then the defaults) and returns:

1. Where the settings come from, and the current values of `advisorModel` / `maxCallsPerSession` / `transcriptCharBudget`
2. How to change them (edit that same place)
3. Alternative model candidates
4. A note clarifying that `/advisor` is for configuration only, not for direct advisor queries

OpenCode commands cannot rewrite config files directly (a command template is just a user message to the LLM). Therefore, the user follows the guidance and edits the settings by hand. OpenCode V2 reloads configuration and plugins when its watched config directories change; run `/reload` or restart OpenCode if a change is not picked up.

---

## `ask_advisor` Tool — The Sole Query Path

A tool that the executor model calls autonomously. It is registered in OpenCode's tool list as `ask_advisor`.

When the tool executes, it:

1. Checks the **per-session call limit**. If the limit is reached, it returns a block response immediately (no advisor model query → no cost).
2. Reads the session's active context with `ctx.session.context()` and maps the V2 messages onto a transcript: user, synthetic and assistant text, plus the summary of the latest compaction. Reasoning, tool calls, skills, system instructions and shell output are left out.
3. Truncates the transcript to `transcriptCharBudget` characters (**discards the oldest content, keeps the most recent N characters**).
4. Runs one **stateless** generation on the advisor model with `ctx.experimental.generate.text()`. Nothing is stored in any session, so **neither the advisor's prompt nor its response pollutes the user's session history**. Stopping the executor cancels the request.
5. On success, commits the quota slot; on any failure, refunds it.
6. Returns the advisor's response text as the tool result, with `metadata.title` set to `Advisor Response (<model>)`. The executor model receives the advice and continues working.

Tool arguments:

| Argument | Type | Description |
|----------|------|-------------|
| `question` | string (required) | The specific question or decision to ask the advisor |
| `context` | string (optional) | Additional context (file paths, code snippets, prior decisions, constraints) |

### How to make the executor call the tool

The executor model may not call the advisor on its own. To ensure it does, give an explicit instruction:

```
This is a design decision point, so use the ask_advisor tool
to consult the advisor on "mutex vs RWLock — which should we adopt?",
and proceed with the implementation based on its advice.
```

---

## Abuse Limits

To prevent LLM abuse and cost explosions, two limits are enforced:

### 1. Per-session call limit (`maxCallsPerSession`)

Maximum number of `ask_advisor` calls per session. Default: **20**.

- When the limit is reached, subsequent calls return `Advisor call limit (20) reached...` (with `metadata.title` `Advisor blocked`) without invoking the advisor model.
- The limit is per-session; starting a new session resets it.
- Implemented via the `RateLimiter` class (`Map<sessionID, count>`). Calls that are denied do not increment the counter, so hammering the limit has no side effects.
- **Failure refund**: If transcript retrieval or advisor inference fails, or the call is cancelled, the consumed slot is immediately refunded (`refund`). Consecutive transient failures will never permanently disable the advisor. A slot is only committed when the advisor response is successfully extracted.

### 2. Transcript character budget (`transcriptCharBudget`)

Character limit for the transcript sent to the advisor. Default: **20,000 characters**.

- When the conversation grows long, **the oldest content is discarded and the most recent N characters** are kept.
- Prevents output token explosions from long transcripts.

### Configuration example

`.opencode/oc-advisor.json`:

```json
{
  "advisorModel": "opencode-go/glm-5.2",
  "maxCallsPerSession": 30,
  "transcriptCharBudget": 30000
}
```

---

## Tests

### Requirements

- Bun (install per the Bun documentation)

### Running

```bash
bun install
bun test
```

Watch mode:

```bash
bun run test:watch
```

### Coverage

Only pure logic (`src/`) is unit-tested. Tests live under `test/`:

| Test file | Module |
|-----------|--------|
| `test/model_id.test.ts` | `src/model_id.ts` |
| `test/config.test.ts` | `src/config.ts` |
| `test/rate_limiter.test.ts` | `src/rate_limiter.ts` |
| `test/transcript.test.ts` | `src/transcript.ts` |
| `test/session_messages.test.ts` | `src/session_messages.ts` |
| `test/prompt.test.ts` | `src/prompt.ts` |

The glue layer (`advisor.ts`), `command/advisor.md`, and `opencode.json` are not unit-tested (they depend on side effects). They are covered by manual smoke tests.

### Type checking

```bash
./node_modules/.bin/tsc --noEmit
```

Confirmed zero errors under strict mode.

---

## Troubleshooting

| Symptom | Cause / Fix |
|---------|------------|
| OpenCode won't start (`ConfigInvalidError`) | `opencode.json` has an **unknown top-level key**. Do not create keys like `advisor_model`; put the settings in the plugin entry's `options` or in the side-file. |
| `Plugin must export a default definition with an id and an effect or setup function` | You are loading a V1 build of oc-advisor. Update to a version built on the V2 plugin API. |
| Advisor doesn't respond / auth error | The advisor provider's credentials are not configured. Run `opencode auth list` to check authentication for the target provider. |
| `Model not found: <provider>/<model>` | The advisor model is not available in this project. Pick an ID listed by `opencode models`. |
| Invalid advisor model ID | Verify that `advisorModel` is in `provider/model` (or `provider/model#variant`) format and not empty. `Variant unavailable` means the model has no variant of that name. Strings without `/` are rejected: inline options fail to load, a side-file is ignored with a warning in the server log. |
| Advisor call limit reached | `ask_advisor` output shows `Advisor call limit (20) reached`. Raise `maxCallsPerSession` or start a new session. |
| Side-file settings ignored | Inline `options` take precedence over the side-file. Otherwise check the OpenCode server log for `[oc-advisor] Ignoring invalid …`. |
| Config changes not applied | OpenCode reloads watched config directories automatically; run `/reload` or restart OpenCode if a change is not picked up. |
| `ask_advisor` not in tool list | The `plugins` entry in `opencode.json` is wrong (V1 used `plugin`), or a local path points to a file instead of a directory. Check the OpenCode server log for the plugin's load error. |

---

## Manual Smoke Test

A procedure for verifying the implementation.

### Prerequisites

1. `bun install` succeeds.
2. `bun test` is all green.
3. `./node_modules/.bin/tsc --noEmit` reports zero errors.

### Steps

1. **`opencode.json` validation**
   - Launch `opencode` in this directory and confirm it starts without `ConfigInvalidError`.

2. **`/advisor` command**
   - Type `/advisor` in the TUI.
   - Confirm the current advisor settings (`advisorModel` / `maxCallsPerSession` / `transcriptCharBudget`), where they come from, and change instructions are displayed.
   - Confirm **no sub-agent launch or direct query occurs**.

3. **`ask_advisor` tool**
   - Give the executor model an instruction that explicitly triggers the tool:
     ```
     Use the ask_advisor tool to consult the advisor on
     "are there any concurrency pitfalls in this design?"
     ```
   - Confirm the tool executes and the advisor model's response is returned as tool output.
   - Confirm the tool call's `metadata.title` is something like `Advisor Response (opencode-go/kimi-k2.7-code)`.

4. **Abuse limit**
   - Call `ask_advisor` `maxCallsPerSession + 1` times in the same session (repeat "ask the advisor again" etc.).
   - Confirm the N+1th call is rejected with `Advisor call limit (20) reached for this session.`

5. **Model switching**
   - Change `advisorModel` in the plugin options (or the side-file) to e.g. `opencode-go/glm-5.2`.
   - Run `/reload` if OpenCode did not reload on its own.
   - Call `ask_advisor` again and confirm the title becomes `Advisor Response (opencode-go/glm-5.2)`.

6. **Invalid side-file**
   - Without inline options, write `{ "advisorModel": "no-slash" }` to `.opencode/oc-advisor.json`.
   - Confirm the server log shows `[oc-advisor] Ignoring invalid …` and the default model is used.

---

## License

MIT

---

## References

- Claude Code advisor tool: https://platform.claude.com/docs/en/agents-and-tools/tool-use/advisor-tool
- OpenCode Plugins: https://opencode.ai/docs/plugins
- OpenCode Commands: https://opencode.ai/docs/commands
- OpenCode Go models list: https://opencode.ai/docs/go/
- OpenCode config schema: https://opencode.ai/config.json