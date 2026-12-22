"use client";

import { useEffect, useRef, useState } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import type { components } from "@/lib/api/schema";
import { streamEvents } from "@/lib/sse";
import { Spinner } from "./forms";
import { buttonClass, inputClass } from "./styles";

type Exchange = {
  question: string;
  answer: string;
  /** The answer reads an event's report. */
  looked: boolean;
  state: "busy" | "done" | "stopped" | "failed";
  /** Why it failed, in words. */
  error?: string;
};

/** What the API takes: at most this many questions, the new one included, and characters in a question and an answer. */
type Limits = { questions: number; question: number; answer: number };

/** The words that differ from one use to the next. */
type Words = {
  suggestions: string[];
  hint: string;
  /** Too many questions in the last hour. */
  limit: string;
  signedOut?: string;
  /** While the model looks something up, and once it has. */
  reading?: string;
  looked?: string;
};

/** The conversation as the API takes it: the exchanges with an answer, then the new question. */
function turns(exchanges: Exchange[], question: string, limits: Limits): components["schemas"]["QuestionTurn"][] {
  const answered = exchanges.filter((e) => e.answer.trim()).slice(1 - limits.questions);
  return [
    ...answered.flatMap((e) => [
      { from: "person" as const, text: e.question },
      { from: "model" as const, text: e.answer.slice(0, limits.answer) },
    ]),
    { from: "person", text: question },
  ];
}

/** Questions posted to path, with the answers shown as they are written. Leaving the page forgets them. */
export function Conversation({ t, words, path, limits }: { t: Dictionary["conversation"]; words: Words; path: string; limits: Limits }) {
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [question, setQuestion] = useState("");
  const running = useRef<AbortController>(null);
  const end = useRef<HTMLDivElement>(null);
  const last = exchanges.at(-1);
  const busy = last?.state === "busy";

  useEffect(() => () => running.current?.abort(), []);
  // Keep the end of the answer in view as it grows, unless the reader has scrolled away from it.
  useEffect(() => {
    const below = (end.current?.getBoundingClientRect().top ?? 0) - window.innerHeight;
    if (exchanges.length > 0 && below < 200) end.current?.scrollIntoView({ block: "nearest" });
  }, [exchanges]);

  const change = (update: (e: Exchange) => Partial<Exchange>) =>
    setExchanges((all) => all.map((e, i) => (i === all.length - 1 ? { ...e, ...update(e) } : e)));

  async function ask(text: string) {
    text = text.trim();
    if (!text || busy) return;
    const body = JSON.stringify({ turns: turns(exchanges, text, limits) });
    setExchanges((all) => [...all, { question: text, answer: "", looked: false, state: "busy" }]);
    setQuestion("");
    const controller = new AbortController();
    running.current = controller;
    const fail = (error: string) => change(() => ({ state: "failed", error }));
    try {
      const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body, signal: controller.signal });
      if (!response.ok || !response.body) {
        fail((response.status === 429 ? words.limit : response.status === 401 && words.signedOut) || t.failed);
        return;
      }
      for await (const { event, data } of streamEvents(response.body)) {
        if (event === "text") change((e) => ({ answer: e.answer + data.text }));
        if (event === "lookup") change(() => ({ looked: true }));
        if (event === "failed") return fail(data.code === "refused" ? t.refused : t.failed);
        if (event === "done") return change(() => ({ state: "done" }));
      }
      fail(t.failed); // it broke off
    } catch {
      if (controller.signal.aborted) change(() => ({ state: "stopped" }));
      else fail(t.failed);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {exchanges.length === 0 ? (
        <ul className="flex flex-wrap gap-2">
          {words.suggestions.map((suggestion) => (
            <li key={suggestion}>
              <button
                type="button"
                onClick={() => ask(suggestion)}
                className="rounded-full border border-line bg-surface px-4 py-2 text-left text-sm shadow-xs transition-colors hover:border-primary/60"
              >
                {suggestion}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <ol className="flex flex-col gap-8">
          {exchanges.map((e, i) => (
            <li key={i} className="flex animate-enter flex-col gap-3">
              <p className="max-w-[85%] self-end rounded-2xl rounded-br-md bg-primary px-4 py-2.5 break-words whitespace-pre-line text-on-primary">
                <span className="sr-only">{t.you} </span>
                {e.question}
              </p>
              <div className="flex flex-col gap-3 rounded-2xl rounded-bl-md border border-line bg-surface px-5 py-4 shadow-card">
                {e.looked && <p className="text-xs text-muted">{words.looked}</p>}
                {e.answer && (
                  <p className="leading-relaxed break-words whitespace-pre-line">
                    {e.answer}
                    {e.state === "busy" && <span aria-hidden className="ml-1 inline-block h-4 w-1.5 animate-pulse rounded-sm bg-primary align-text-bottom" />}
                  </p>
                )}
                {e.state === "busy" && !e.answer && (
                  <p className="flex items-center gap-2 text-sm text-muted">
                    <Spinner />
                    {e.looked ? words.reading : t.thinking}
                  </p>
                )}
                {e.state === "stopped" && <p className="text-sm text-muted">{t.stopped}</p>}
                {e.error && <p className="text-sm text-danger">{e.error}</p>}
              </div>
            </li>
          ))}
        </ol>
      )}
      {/* The answer itself would be read out piece by piece, so only its start and end are. */}
      <p role="status" className="sr-only">
        {last && { busy: t.thinking, done: t.ready, stopped: t.stopped, failed: last.error }[last.state]}
      </p>
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          ask(question);
        }}
      >
        <label htmlFor="question" className="text-sm font-medium">
          {t.label}
        </label>
        <textarea
          id="question"
          rows={2}
          maxLength={limits.question}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            // Enter sends, also not while a word is being composed; Shift and Enter make a new line.
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            ask(question);
          }}
          aria-describedby="question-hint"
          className={inputClass}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p id="question-hint" className="max-w-md text-sm text-muted">
            {words.hint}
          </p>
          {busy ? (
            <button type="button" onClick={() => running.current?.abort()} className={buttonClass("secondary")}>
              {t.stop}
            </button>
          ) : (
            <button type="submit" disabled={!question.trim()} className={buttonClass()}>
              {t.send}
            </button>
          )}
        </div>
      </form>
      <div ref={end} className="-mt-6 scroll-mb-6" />
    </div>
  );
}
