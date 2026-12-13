---
description: Show the current advisor model setting and explain how to change it
---
The user invoked `/advisor` to check or change which higher-intelligence model the `ask_advisor` tool consults.

Find the active oc-advisor settings and report, concisely:

1. Where they come from. Check in this order and use the first match:
   - the `options` of the `oc-advisor` entry in the `plugins` array of `opencode.json` / `opencode.jsonc` (workspace root, `.opencode/`, or `~/.config/opencode/`), when that object is non-empty;
   - the nearest `.opencode/oc-advisor.json`, from the current directory up to the filesystem root;
   - `oc-advisor.json` in OpenCode's global config directory: `$XDG_CONFIG_HOME/opencode/`, or `~/.config/opencode/` when `XDG_CONFIG_HOME` is unset;
   - otherwise the defaults: `advisorModel` `opencode-go/kimi-k2.7-code`, `maxCallsPerSession` 20, `transcriptCharBudget` 20000.
2. The current `advisorModel`, `maxCallsPerSession` and `transcriptCharBudget` values (defaults for any key that is not set).
3. How to change the advisor model: edit `advisorModel` in that same place, using the `provider/model` or `provider/model#variant` form (for example `opencode-go/kimi-k2.7-code`, `opencode-go/glm-5.2`, `anthropic/claude-opus-4-20250514`). OpenCode reloads its watched config directories automatically; `/reload` or a restart applies a change it did not pick up.
4. The relationship to the `ask_advisor` tool: this command does **not** query the advisor model. The actual consultation is performed by the executor model via the `ask_advisor` tool when it gets stuck. `/advisor` only reports which model that tool uses.

Important: do not modify any configuration file yourself. Only explain the steps so the user can edit it by hand.

$ARGUMENTS
