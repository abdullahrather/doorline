// A stand-in for an AI model with an OpenAI-compatible API: the same answer every time, after a
// moment, so the browser checks need no model. Notes with "no answer" in them get an error.
import { createServer } from "node:http";

const draft = {
  name: "Harbour Lights",
  description: "Three bands play by the water.\n\nBring a jacket: it takes place in any weather.",
  missing: ["When do doors open?", "Is the site open to wheelchairs?"],
};

createServer(async (request, response) => {
  let body = "";
  for await (const chunk of request) body += chunk;
  const failing = body.includes("no answer");
  setTimeout(() => {
    response.writeHead(failing ? 500 : 200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(failing ? { error: { message: "overloaded" } } : { model: "stand-in", choices: [{ finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(draft) } }] }));
  }, 300);
}).listen(8300);
