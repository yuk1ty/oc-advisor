# Architecture

This document describes the design rationale, module boundaries, and key mechanisms of oc-advisor.

---

## Design Principles

### Actions / Calculations / Data Separation

The plugin follows the "Grokking Simplicity" principle, clearly separating three layers:

#### Calculations (pure functions) — `src/`

Functions with input → output semantics that involve no server I/O, state mutation, or time dependence.

| File | Responsibility |
|------|----------------|
| `src/model_id.ts` | Splits a `provider/model` or `provider/model#variant` string into `{providerID, modelID, variant?}`. Throws `InvalidModelError` on invalid input. |
| `src/config.ts` | `parseAdvisorConfig(opts?)` normalizes plugin options into a type-safe `AdvisorConfig`: ignores unknown keys, validates types, falls back to defaults per field. `parseAdvisorConfigJSON(text)` parses side-file contents and returns `{ ok: true, config }` or `{ ok: false, error }` for malformed JSON, a non-object root, or an invalid `advisorModel`. |
| `src/rate_limiter.ts` | `RateLimiter` class. Implements a two-phase commit (`tryAcquire` → `commit` / `refund`) to refund quota on I/O failure. State is held in `Map<string, number>`. |
| `src/session_messages.ts` | `transcriptFromSessionMessages` maps OpenCode V2 session messages onto transcript messages (see [Transcript Mapping](#transcript-mapping)). `isTextPart` recognizes an assistant text part. |
| `src/transcript.ts` | `extractTranscript` (message array → string), `truncate` (keep most recent N chars), `truncateEnd` (keep the first N chars), the composite `extractTranscriptThenTruncate`, and `extractTranscriptWithinBudget`, which the plugin uses (see [Transcript Truncation Strategy](#transcript-truncation-strategy)). |
| `src/prompt.ts` | `buildAdvisorPrompt({transcript, question, context?})` → `{system, user}`. |
| `src/index.ts` | Public API re-export. |

#### Actions (side effects) — `.opencode/plugin/advisor.ts`

The thin glue layer that imports pure modules and wires them into OpenCode through the V2 plugin API (`Plugin.define({ id, setup })` from `@opencode/plugin`). It performs:
- Reading `ctx.options`, or `readFileSync()` of `.opencode/oc-advisor.json` and the global side-file (I/O — reads configuration at plugin setup, warns about an unreadable or invalid side-file)
- `ctx.tool.transform()` + `editor.add()` (registers `ask_advisor` with a JSON Schema input)
- `ctx.session.context({ sessionID })` (I/O — reads the session's active context messages)
- `ctx.experimental.generate.text()` (I/O — runs advisor inference, cancelled through the tool call's `signal`)
- `RateLimiter` state changes (`tryAcquire` / `commit` / `refund`)
- Dependency on the tool context (session ID, abort signal)

#### Data — `opencode.json`, `AdvisorConfig`, type definitions

Immutable configuration values and type definitions.

---

## How Advisor Inference Works

`ask_advisor` calls `ctx.experimental.generate.text({ model: { providerID, id }, prompt })`, a **stateless** model generation: OpenCode runs one request on the advisor model and returns its text without storing anything in any session. The advisor's prompt and response therefore **never enter the user's session history**, and later `ask_advisor` calls do not re-read earlier advisor exchanges as part of the transcript.

`generate.text` accepts a single prompt and no separate system message, so the advisor system prompt from `buildAdvisorPrompt` is prepended to the user section, separated by `---`.

The tool call's `signal` is passed to the request: when the user stops the executor, the advisor request is cancelled, its quota slot is refunded, and the tool returns an error result.

The tool result carries the advice as `content`. V2 tool results have no `title` field, so the V1 titles (`Advisor Response (<model>)`, `Advisor blocked`, `Advisor error`) are kept in `metadata.title`.

### Why not post to the user session?

An earlier V1 design posted the advisor prompt to `ctx.sessionID` directly. The advisor's prompt (with the full transcript) and its response were appended to the user's visible history, and every later call re-read those copies as part of the transcript. The V1 plugin then used a throwaway child session to avoid this; the stateless V2 generation removes the need for one.

---

## Transcript Mapping

`ctx.session.context()` returns the session's active context: every message from the latest completed compaction onward. V2 messages are flat, typed objects rather than V1's `{ info, parts }` pairs. `transcriptFromSessionMessages` keeps:

| Message type | Text sent to the advisor | Label |
|--------------|--------------------------|-------|
| `user`, `synthetic` | `text` | `[user]`, `[synthetic]` |
| `assistant` | the `text` parts of `content`, joined with spaces; reasoning and tool parts are skipped | `[assistant]` |
| `compaction` with `status: "completed"` | `summary`, which stands in for the conversation before it | `[summary]` |

Other types (`skill`, `system`, `shell`, agent/model switches, `idle`) are dropped, as are non-object entries and messages whose text is empty. V1 never sent skill bodies, system instructions, or shell output to the advisor, and they can be large enough to push the conversation out of the transcript budget.

---

## Rate Limiting: Two-Phase Commit

A naive counter (`count++` on every call) has a critical flaw: if the advisor I/O fails (network blip, provider 5xx, expired auth), the quota slot is consumed with no advice delivered. After enough consecutive failures, the user permanently loses advisor access for that session.

To prevent this, oc-advisor uses a **two-phase commit**:

1. **`tryAcquire(sessionID)`** — If the session is under the cap, increment the counter and reserve a slot. If at cap, deny without incrementing.
2. **`commit(sessionID)`** — Called only after the advisor response is successfully extracted. Releases the reservation (counter stays).
3. **`refund(sessionID)`** — Called on any I/O failure. Decrements the counter and releases the reservation, allowing the next call to proceed.

This guarantees that the quota reflects **actual successful advice deliveries**, not mere attempts.

---

## Transcript Truncation Strategy

The transcript sent to the advisor must fit in `transcriptCharBudget` characters (default: 20,000). `extractTranscriptWithinBudget` returns it unchanged when it fits. Otherwise it keeps:

1. **The head**, within half the budget: the compaction summary when the context starts with one, and the first user message. Without a compaction, that message is the task; after one, the summary carries the task and the message is the first request since. The user message keeps at least half of the head, so a long summary cannot crowd it out; each line is cut at its end (`…`) when too long.
2. An `[… earlier messages omitted …]` marker, so the advisor knows the middle is missing.
3. **The most recent other messages**, cut from the start (`truncate`) to fill the rest of the budget.

Rationale: the most recent messages are the most relevant for the advisor's strategic guidance, but keeping only the tail of a long session drops the task statement and the compaction summary first, and those are what the advice should be measured against. If there is no head to keep, or the budget is too small for the head and the marker, the transcript falls back to its most recent `transcriptCharBudget` characters.

---

## Model ID Parsing

Model IDs follow the `provider/model` format. The parser splits on the **first** `/` only, so that providers like `lmstudio` whose model IDs contain `/` (e.g., `lmstudio/google/gemma-3n-e4b`) are handled correctly:

- `"opencode-go/kimi-k2.7-code"` → `{ providerID: "opencode-go", modelID: "kimi-k2.7-code" }`
- `"lmstudio/google/gemma-3n-e4b"` → `{ providerID: "lmstudio", modelID: "google/gemma-3n-e4b" }`
- `"openai/gpt-6.1-sol#high"` → `{ providerID: "openai", modelID: "gpt-6.1-sol", variant: "high" }`

As in OpenCode model references, a `#` after the provider starts a variant (for example a reasoning effort), which is passed to `generate.text` as `model.variant`. OpenCode rejects a variant the model does not offer with `Variant unavailable`.

Invalid inputs (no `/`, empty provider or model, empty string, empty variant, more than one `#`) throw `InvalidModelError` immediately, so callers can validate before any I/O occurs.

---

## Configuration

OpenCode V2 passes inline plugin options to the plugin as `ctx.options`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "oc-advisor",
      "options": {
        "advisorModel": "opencode-go/kimi-k2.7-code",
        "maxCallsPerSession": 20,
        "transcriptCharBudget": 20000
      }
    }
  ]
}
```

Non-empty inline options take precedence and are parsed with `parseAdvisorConfig`; an invalid `advisorModel` there makes the plugin fail to load.

### Side-file fallback

V1 only accepted package names in the plugin array, so options lived in a side-file. It is still read when the plugin is registered without options (`"plugins": ["oc-advisor"]`):

- Project-local: `.opencode/oc-advisor.json`, looked up from the plugin's location directory up to the filesystem root, the same directories OpenCode discovers `.opencode/` in (`sideFilePaths`)
- Global: `$XDG_CONFIG_HOME/opencode/oc-advisor.json` (`~/.config/opencode/oc-advisor.json` when `XDG_CONFIG_HOME` is unset), the same directory OpenCode reads its global config from

The first file that exists wins: the nearest project-local file, then the global file, then the defaults. A side-file that cannot be read or is invalid (unparseable JSON, non-object root, invalid `advisorModel`) is reported with a `console.warn` in the OpenCode server log, and the defaults apply.

File reading is an Action (it lives in `.opencode/plugin/advisor.ts`, not in `src/`). The pure parsing logic (`parseAdvisorConfigJSON`) is a Calculation and is unit-tested in `test/config.test.ts`.

---

## `/advisor` Command: Configuration, Not Query

The `/advisor` command is intentionally **not** a direct query to the advisor model. It only displays the current advisor configuration and guides the user on how to change it.

Rationale: OpenCode commands are templates that become user messages to the LLM — they cannot rewrite config files programmatically. Therefore, the command's role is safely limited to "show current settings + explain how to edit." The user follows the guidance and edits the plugin options in `opencode.json` or the side-file by hand. OpenCode V2 reloads configuration and plugins when its watched config directories change; `/reload` or a restart applies a change it did not pick up.

The actual advisor query is performed exclusively by the `ask_advisor` tool, which the executor model calls autonomously when it needs strategic guidance.