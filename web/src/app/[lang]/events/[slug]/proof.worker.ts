// Solves the waiting room's puzzle away from the page, so it stays smooth meanwhile.
import { solve } from "@/lib/proof-of-work";

self.onmessage = async (event: MessageEvent<{ challenge: string; bits: number }>) => {
  self.postMessage(await solve(event.data.challenge, event.data.bits));
};
