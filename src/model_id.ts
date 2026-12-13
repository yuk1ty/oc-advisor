export class InvalidModelError extends Error {
  readonly raw: string;

  constructor(raw: string) {
    super(`Invalid model id: ${raw}`);
    this.name = "InvalidModelError";
    this.raw = raw;
  }
}

export type ModelID = {
  readonly providerID: string;
  readonly modelID: string;
  readonly variant?: string;
};

// Same shape as OpenCode model references: `provider/model` or `provider/model#variant`.
// The provider ends at the first `/`; a `#` after it starts the variant.
export function parseModelID(raw: string): ModelID {
  const i = raw.indexOf("/");
  const v = i <= 0 ? -1 : raw.indexOf("#", i + 1);
  const providerID = raw.slice(0, Math.max(i, 0));
  const modelID = v === -1 ? raw.slice(i + 1) : raw.slice(i + 1, v);
  const variant = v === -1 ? undefined : raw.slice(v + 1);
  if (
    i <= 0 ||
    modelID.length === 0 ||
    providerID.includes("#") ||
    (variant !== undefined && (variant.length === 0 || variant.includes("#")))
  ) {
    throw new InvalidModelError(raw);
  }
  return variant === undefined ? { providerID, modelID } : { providerID, modelID, variant };
}
