/** A provider said no. Its status decides what the reader is told; `detail` may be shown, `body` is only for the log. */
export class ProviderError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string,
    body = detail,
  ) {
    super(`API request failed (${status}): ${body}`);
    this.name = "ProviderError";
  }
}

export async function throwIfRefused(response: Response): Promise<void> {
  if (response.ok) return;
  const body = await response.text();
  throw new ProviderError(response.status, readDetail(body), body);
}

/** All three providers put a sentence at `error.message`; anything else, such as a proxy's HTML page, helps nobody. */
function readDetail(body: string): string {
  try {
    const { error } = JSON.parse(body) as { error?: { message?: unknown; details?: unknown } };
    const reasons = JSON.stringify(error?.details ?? "");
    return `${typeof error?.message === "string" ? error.message : ""}${reasons.includes("API_KEY_INVALID") ? " API key not valid" : ""}`.trim();
  } catch {
    return "";
  }
}
