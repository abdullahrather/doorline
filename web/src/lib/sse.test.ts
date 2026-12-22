import { expect, it } from "vitest";
import { streamEvents } from "./sse";

it("reads events cut at any byte, also inside a letter", async () => {
  const bytes = new TextEncoder().encode('event: text\ndata: {"text":"schön\\n\\n"}\n\nevent: done\ndata: {}\n\n');
  for (let size = 1; size <= bytes.length; size++) {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
        controller.close();
      },
    });
    const events = [];
    for await (const event of streamEvents(body)) events.push(event);
    expect(events).toEqual([
      { event: "text", data: { text: "schön\n\n" } },
      { event: "done", data: {} },
    ]);
  }
});

it("closes the body when the reader stops early", async () => {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    start: (controller) => controller.enqueue(new TextEncoder().encode("event: text\ndata: {}\n\n")),
    cancel: () => {
      cancelled = true;
    },
  });
  for await (const event of streamEvents(body)) {
    expect(event.event).toBe("text");
    break;
  }
  expect(cancelled).toBe(true);
});
