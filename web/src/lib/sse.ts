/** One server-sent event with JSON data. */
export type StreamEvent = { event: string; data: Record<string, string> };

/** Reads a body of server-sent events, however its pieces are cut. */
export async function* streamEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      rest += decoder.decode(value, { stream: true });
      const blocks = rest.split("\n\n");
      rest = blocks.pop()!;
      for (const block of blocks) {
        const field = (name: string) => block.split("\n").find((line) => line.startsWith(`${name}: `))?.slice(name.length + 2);
        yield { event: field("event") ?? "message", data: JSON.parse(field("data") ?? "{}") };
      }
    }
  } finally {
    // Also when the caller stops early, so the server stops too.
    await reader.cancel().catch(() => {});
  }
}
