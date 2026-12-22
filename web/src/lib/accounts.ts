"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDictionary, type Dictionary } from "@/i18n/dictionaries";
import { api, type ApiError } from "./api/client";
import { localeOf, reach, safeNext, text, type FormState } from "./form-data";
import { SESSION_COOKIE, sessionToken } from "./session";

export type { FormState };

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
  redirect(safeNext(text(form, "next")) ?? `/${lang}/account`);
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

export async function deleteAccount(_: FormState, form: FormData): Promise<FormState> {
  const lang = localeOf(form);
  const t = getDictionary(lang);
  const token = await sessionToken();
  if (!token) redirect(`/${lang}/sign-in`);
  const password = text(form, "password");
  if (!password) return { fields: { password: t.reasons.required } };
  const result = await reach(() => api.POST("/me/deletion", { body: { password }, headers: { Authorization: `Bearer ${token}` } }));
  if (!result) return { error: t.errors.generic };
  const { response, error } = result;
  if (response.status === 401) redirect(`/${lang}/sign-in`);
  if (response.status === 409) return { error: error?.code === "last_owner" ? t.account.lastOwner : t.account.upcomingEvents };
  if (response.status !== 204) return failed(t, response.status, error);
  (await cookies()).delete(SESSION_COOKIE);
  redirect(`/${lang}/account/deleted`);
}
