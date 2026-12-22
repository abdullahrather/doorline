// A stand-in for an AI model with an OpenAI-compatible API: the same answer to each kind of question, after a
// moment, so the browser checks need no model. Notes with "no answer" in them get an error.
import { createServer } from "node:http";

const draft = {
  name: "Harbour Lights",
  description: "Three bands play by the water.\n\nBring a jacket: it takes place in any weather.",
  missing: ["When do doors open?", "Is the site open to wheelchairs?"],
};

const translation = { name: "Papiermonde – Live", description: "Die Paper Moons spielen ihr ganzes neues Album." };

/** Streams an answer about sales: first a wish to read the first event's report, then text a word at a time. */
async function converse(response, body) {
  const { messages } = JSON.parse(body);
  response.writeHead(200, { "Content-Type": "text/event-stream" });
  const send = (delta, finish = null) => response.write(`data: ${JSON.stringify({ choices: [{ delta, finish_reason: finish }] })}\n\n`);
  const pause = () => new Promise((resolve) => setTimeout(resolve, 60));
  await pause();
  const report = messages.at(-1);
  if (report.role !== "tool") {
    const event = messages[0].content.match(/"id":"([^"]+)"/)[1];
    send({ tool_calls: [{ index: 0, id: "call_1", function: { name: "event_report", arguments: JSON.stringify({ event_id: event }) } }] });
    send({}, "tool_calls");
  } else {
    const { totals } = JSON.parse(report.content);
    // Asked for something long, it goes on until it is stopped.
    const words = messages.some((m) => m.content === "Tell me everything.") ? Array(500).fill("more") : `${totals.tickets_sold} tickets are sold so far.`.split(" ");
    for (const [i, word] of words.entries()) {
      if (response.destroyed) return;
      send({ content: i ? ` ${word}` : word });
      await pause();
    }
    send({}, "stop");
  }
  response.end("data: [DONE]\n\n");
}

createServer(async (request, response) => {
  let body = "";
  for await (const chunk of request) body += chunk;
  if (body.includes('"stream":true')) return converse(response, body);
  const failing = body.includes("no answer");
  const answer = body.includes('"event_translation"') ? translation : draft;
  setTimeout(() => {
    response.writeHead(failing ? 500 : 200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(failing ? { error: { message: "overloaded" } } : { model: "stand-in", choices: [{ finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(answer) } }] }));
  }, 300);
}).listen(8300);
