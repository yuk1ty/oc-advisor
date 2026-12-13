import { SUMMARY_ROLE, type TranscriptMessage } from "./transcript";

type UnknownRecord = Readonly<Record<string, unknown>>;

type AssistantTextPart = {
  readonly type: "text";
  readonly text: string;
};

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isTextPart(value: unknown): value is AssistantTextPart {
  return isRecord(value) && value.type === "text" && typeof value.text === "string";
}

function stringField(msg: UnknownRecord, key: string): string {
  const value = msg[key];
  return typeof value === "string" ? value : "";
}

// Which V2 message types reach the advisor, and how their text is read. Skills, system
// instructions and shell output are left out: V1 never sent them, and they can be large
// enough to push the conversation itself out of the transcript budget.
function messageText(msg: UnknownRecord): { readonly role: string; readonly text: string } | undefined {
  switch (msg.type) {
    case "user":
    case "synthetic":
      return { role: msg.type, text: stringField(msg, "text") };
    case "assistant":
      return {
        role: "assistant",
        text: Array.isArray(msg.content)
          ? msg.content.filter(isTextPart).map((p) => p.text).join(" ")
          : "",
      };
    case "compaction":
      // The context starts at the latest completed compaction; its summary stands in for everything before it.
      return msg.status === "completed" ? { role: SUMMARY_ROLE, text: stringField(msg, "summary") } : undefined;
    default:
      return undefined;
  }
}

// V2 session messages (`ctx.session.context`) are flat: user/synthetic messages carry `text`,
// assistant messages carry a `content` array of text, reasoning and tool parts.
export function transcriptFromSessionMessages(
  messages: ReadonlyArray<unknown>,
): ReadonlyArray<TranscriptMessage> {
  return messages
    .filter(isRecord)
    .map(messageText)
    .map((m) => (m === undefined ? undefined : { role: m.role, text: m.text.trim() }))
    .filter((m): m is { role: string; text: string } => m !== undefined && m.text.length > 0)
    .map((m) => ({ info: { role: m.role }, parts: [{ type: "text", text: m.text }] }));
}
