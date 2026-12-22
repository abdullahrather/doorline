// A stand-in for an AI model with an OpenAI-compatible API: the same answer to each kind of question, after a
// moment, so the browser checks need no model. Notes with "no answer" in them get an error.
import { createServer } from "node:http";

const draft = {
  name: "Harbour Lights",
  description: "Three bands play by the water.\n\nBring a jacket: it takes place in any weather.",
  missing: ["When do doors open?", "Is the site open to wheelchairs?"],
};

const translation = { name: "Papiermonde – Live", description: "Die Paper Moons spielen ihr ganzes neues Album." };

createServer(async (request, response) => {
  let body = "";
  for await (const chunk of request) body += chunk;
  const failing = body.includes("no answer");
  const answer = body.includes('"event_translation"') ? translation : draft;
  setTimeout(() => {
    response.writeHead(failing ? 500 : 200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(failing ? { error: { message: "overloaded" } } : { model: "stand-in", choices: [{ finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(answer) } }] }));
  }, 300);
}).listen(8300);
