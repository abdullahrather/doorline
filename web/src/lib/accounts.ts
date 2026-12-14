"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDictionary, type Dictionary } from "@/i18n/dictionaries";
import { defaultLocale, hasLocale, type Locale } from "@/i18n/locales";
import { api, type ApiError } from "./api/client";
import { SESSION_COOKIE, sessionToken } from "./session";

/** What a form shows after it was sent. Passwords are never sent back. */
export type FormState = {
  done?: boolean;
  error?: string;
  fields?: Record<string, string>;
  values?: Record<string, string>;
  /** Sign-in was refused because the email address isn't confirmed yet. */
  unverified?: boolean;
};

function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

function localeOf(form: FormData): Locale {
  const lang = text(form, "lang");
  return hasLocale(lang) ? lang : defaultLocale;
}

/** The form state for an API error: the field reasons in the visitor's language. */
function failed(t: Dictionary, status: number, error: ApiError | undefined, values?: Record<string, string>): FormState {
  if (status === 429) return { error: t.errors.rateLimited, values };
  if (status === 422 && error?.fields) {
    const reasons = t.reasons as Record<string, string>;
    const fields = Object.fromEntries(
      Object.entries(error.fields).map(([field, reason]) => [field, reasons[reason] ?? t.reasons.invalid]),
    );
    return { fields, values };
  }
  return { error: t.errors.generic, values };
}

/** Runs a call to the API; null when the API can't be reached. */
async function reach<T>(call: () => Promise<T>): Promise<T | null> {
  try {
    return await call();
  } catch (error) {
    console.error("Doorline API unreachable", error);
    return null;
  }
}

export async function signUp(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const values = { name: text(form, "name"), email: text(form, "email") };
  const result = await reach(() =>
    api.POST("/auth/signup", { body: { ...values, password: text(form, "password"), locale: lang } }),
  );
  if (!result) return { error: t.errors.generic, values };
  if (result.response.status === 202) return { done: true, values };
  return failed(t, result.response.status, result.error, values);
}

export async function resendVerification(_: FormState, form: FormData): Promise<FormState> {
  const t = getDictionary(localeOf(form));
  const values = { email: text(form, "email") };
  const result = await reach(() => api.POST("/auth/resend-verification", { body: values }));
  if (!result) return { error: t.errors.generic, values };
  if (result.response.status === 202) return { done: true, values };
  return failed(t, result.response.status, result.error, values);
}

export async function signIn(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const values = { email: text(form, "email") };
  const result = await reach(() =>
    api.POST("/auth/login", { body: { ...values, password: text(form, "password"), device_name: "Web" } }),
  );
  if (!result) return { error: t.errors.generic, values };
  const { data, response } = result;
  if (response.status === 401) return { error: t.signIn.invalidCredentials, values };
  if (response.status === 403) return { error: t.signIn.notVerified, unverified: true, values };
  if (!data) return failed(t, response.status, result.error, values);

  (await cookies()).set(SESSION_COOKIE, data.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: new Date(data.expires_at),
  });
  redirect(`/${lang}/account`);
}

export async function verifyEmail(_: FormState, form: FormData): Promise<FormState> {
  const t = getDictionary(localeOf(form));
  const result = await reach(() => api.POST("/auth/verify-email", { body: { token: text(form, "token") } }));
  if (!result) return { error: t.errors.generic };
  if (result.response.status === 204) return { done: true };
  if (result.response.status === 400) return { error: t.verify.failed };
  return failed(t, result.response.status, result.error);
}

export async function forgotPassword(_: FormState, form: FormData): Promise<FormState> {
  const t = getDictionary(localeOf(form));
  const values = { email: text(form, "email") };
  const result = await reach(() => api.POST("/auth/forgot-password", { body: values }));
  if (!result) return { error: t.errors.generic, values };
  if (result.response.status === 202) return { done: true, values };
  return failed(t, result.response.status, result.error, values);
}

export async function resetPassword(_: FormState, form: FormData): Promise<FormState> {
  const t = getDictionary(localeOf(form));
  const result = await reach(() =>
    api.POST("/auth/reset-password", { body: { token: text(form, "token"), password: text(form, "password") } }),
  );
  if (!result) return { error: t.errors.generic };
  if (result.response.status === 204) return { done: true };
  if (result.response.status === 400) return { error: t.reset.failed };
  return failed(t, result.response.status, result.error);
}

export async function signOut(form: FormData): Promise<void> {
  const token = await sessionToken();
  if (token) {
    try {
      await api.POST("/auth/logout", { headers: { Authorization: `Bearer ${token}` } });
    } catch (error) {
      // The cookie goes either way; the session then ends when it expires.
      console.error("Doorline API unreachable", error);
    }
    (await cookies()).delete(SESSION_COOKIE);
  }
  redirect(`/${localeOf(form)}`);
}
