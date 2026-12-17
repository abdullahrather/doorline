"use client";

import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe, type Appearance, type Stripe } from "@stripe/stripe-js";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore, type FormEvent } from "react";
import type { Locale } from "@/i18n/locales";
import { Spinner } from "../../forms";
import { buttonClass } from "../../styles";

const hold = 10 * 60 * 1000;

/** How long the tickets stay held, counting down, with a bar that empties. At zero the page shows the expired order. */
export function HoldTimer({ expiresAt, label }: { expiresAt: string; label: string }) {
  const router = useRouter();
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const end = Date.parse(expiresAt);
    const tick = () => {
      const now = Math.max(0, end - Date.now());
      setLeft(now);
      if (now === 0) {
        clearInterval(timer);
        router.refresh();
      }
    };
    const timer = setInterval(tick, 1000);
    tick();
    return () => clearInterval(timer);
  }, [expiresAt, router]);

  const seconds = left === null ? null : Math.ceil(left / 1000);
  const text = seconds === null ? "–:––" : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const low = seconds !== null && seconds < 120;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between">
        <span className="text-sm text-muted">{label}</span>
        <span role="timer" className={`font-display text-2xl font-bold tabular-nums ${low ? "text-danger" : ""}`}>
          {text}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
        <div
          className={`h-full rounded-full transition-[width] duration-1000 ease-linear ${low ? "bg-danger" : "bg-primary"}`}
          style={{ width: `${left === null ? 100 : Math.min(100, (left / hold) * 100)}%` }}
        />
      </div>
    </div>
  );
}

/** After Stripe sent the buyer back: asks again until Stripe's message has confirmed the order. */
export function Confirming({ waiting, slow }: { waiting: string; slow: string }) {
  const router = useRouter();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    // Stripe's return address carries the payment's client secret; it isn't needed any more.
    const url = new URL(window.location.href);
    url.searchParams.delete("payment_intent_client_secret");
    window.history.replaceState(null, "", url);
  }, []);
  useEffect(() => {
    if (tries >= 30) return;
    const timer = setTimeout(() => {
      setTries((n) => n + 1);
      router.refresh();
    }, 2000);
    return () => clearTimeout(timer);
  }, [tries, router]);
  return (
    <p role="status" className="flex items-center gap-3 rounded-xl bg-surface-2 p-4">
      {tries < 30 && <Spinner />}
      {tries < 30 ? waiting : slow}
    </p>
  );
}

const stripes = new Map<string, Promise<Stripe | null>>();

/** Stripe.js for a key, loaded once. */
function stripeFor(publishableKey: string): Promise<Stripe | null> {
  let stripe = stripes.get(publishableKey);
  if (!stripe) {
    stripe = loadStripe(publishableKey);
    stripes.set(publishableKey, stripe);
  }
  return stripe;
}

const darkQuery = "(prefers-color-scheme: dark)";
function onSchemeChange(callback: () => void) {
  const query = window.matchMedia(darkQuery);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

/** Stripe's form in the site's colours, light or dark like the page. */
function useAppearance(): Appearance {
  const dark = useSyncExternalStore(onSchemeChange, () => window.matchMedia(darkQuery).matches, () => false);
  return useMemo(() => {
    if (typeof document === "undefined") return {};
    const css = getComputedStyle(document.documentElement);
    const token = (name: string) => css.getPropertyValue(name).trim();
    return {
      theme: dark ? "night" : "stripe",
      variables: {
        colorPrimary: token("--primary"),
        colorBackground: token("--surface"),
        colorText: token("--foreground"),
        colorDanger: token("--danger"),
        borderRadius: "8px",
      },
    };
  }, [dark]);
}

/** Stripe's Payment Element and the Pay button. Stripe takes the buyer away for checks such as 3-D Secure, then back here. */
export function PaymentForm({
  publishableKey,
  clientSecret,
  lang,
  pay,
  failed,
}: {
  publishableKey: string;
  clientSecret: string;
  lang: Locale;
  pay: string;
  failed: string;
}) {
  const appearance = useAppearance();
  return (
    <Elements key={appearance.theme} stripe={stripeFor(publishableKey)} options={{ clientSecret, locale: lang, appearance }}>
      <Checkout pay={pay} failed={failed} />
    </Elements>
  );
}

function Checkout({ pay, failed }: { pay: string; failed: string }) {
  const stripe = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!stripe || !elements) return;
    setBusy(true);
    setError(null);
    const url = new URL(window.location.href);
    url.search = "";
    // On success Stripe goes to the return address, so this only comes back with an error.
    const result = await stripe.confirmPayment({ elements, confirmParams: { return_url: url.toString() } });
    const shown = result.error.type === "card_error" || result.error.type === "validation_error";
    setError(shown ? (result.error.message ?? failed) : failed);
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <PaymentElement options={{ layout: "tabs" }} />
      {error && (
        <p role="alert" className="animate-enter rounded-xl bg-danger-bg p-3 text-sm text-danger">
          {error}
        </p>
      )}
      <button type="submit" disabled={!stripe || busy} aria-busy={busy || undefined} className={`${buttonClass()} w-full`}>
        {busy && <Spinner />}
        {pay}
      </button>
    </form>
  );
}
