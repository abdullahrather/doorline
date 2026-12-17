"use server";

import { api } from "./api/client";
import { reach } from "./form-data";

/** Where a buyer is in the queue. */
export type Place = { admitted: boolean; ahead: number; wait_seconds: number };

/**
 * What went wrong: `busy` (too many tries from the buyer's network), `closed` (the event has no
 * waiting room, or is gone), `over` (the place is unknown or has run out), `invalid` (the puzzle
 * wasn't taken; get a new one) or `offline` (the API didn't answer).
 */
export type QueueProblem = { problem: "busy" | "closed" | "over" | "invalid" | "offline" };

/** A puzzle to solve before joining the event's queue. */
export async function startQueue(slug: string): Promise<{ challenge: string; bits: number } | QueueProblem> {
  const result = await reach(() => api.POST("/public/events/{slug}/queue/challenges", { params: { path: { slug } } }));
  if (!result) return { problem: "offline" };
  if (result.data) return result.data;
  return { problem: result.response.status === 429 ? "busy" : result.response.status === 404 || result.response.status === 409 ? "closed" : "offline" };
}

/** Joins the event's queue with a solved puzzle: the buyer's token and place. */
export async function joinQueue(slug: string, challenge: string, nonce: string): Promise<(Place & { token: string }) | QueueProblem> {
  const result = await reach(() => api.POST("/public/events/{slug}/queue", { params: { path: { slug } }, body: { challenge, nonce } }));
  if (!result) return { problem: "offline" };
  if (result.data) return result.data;
  const status = result.response.status;
  return { problem: status === 422 ? "invalid" : status === 404 || status === 409 ? "closed" : "offline" };
}

/** Where the buyer with token is now. */
export async function checkPlace(slug: string, token: string): Promise<Place | QueueProblem> {
  const result = await reach(() => api.GET("/public/events/{slug}/queue/{token}", { params: { path: { slug, token } } }));
  if (!result) return { problem: "offline" };
  if (result.data) return result.data;
  const status = result.response.status;
  return { problem: status === 404 ? "over" : status === 409 ? "closed" : "offline" };
}
