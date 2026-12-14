"use client";

import Link from "next/link";
import { useActionState, type ReactNode } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";
import {
  forgotPassword,
  resendVerification,
  resetPassword,
  signIn,
  signUp,
  verifyEmail,
  type FormState,
} from "@/lib/accounts";

type FormProps = { t: Dictionary; lang: Locale };

function Field({
  name,
  label,
  type = "text",
  autoComplete,
  hint,
  state,
}: {
  name: string;
  label: string;
  type?: string;
  autoComplete: string;
  hint?: string;
  state: FormState;
}) {
  const error = state.fields?.[name];
  const described = [hint && `${name}-hint`, error && `${name}-error`].filter(Boolean).join(" ");
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={name} className="text-sm font-medium">
        {label}
      </label>
      <input
        id={name}
        name={name}
        type={type}
        autoComplete={autoComplete}
        required
        defaultValue={state.values?.[name]}
        aria-invalid={error ? true : undefined}
        aria-describedby={described || undefined}
        className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/20 aria-invalid:border-red-600 dark:border-zinc-700 dark:focus:border-zinc-100"
      />
      {hint && (
        <p id={`${name}-hint`} className="text-sm text-zinc-500">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${name}-error`} className="text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

function Submit({ pending, children }: { pending: boolean; children: ReactNode }) {
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-md bg-zinc-900 px-4 py-2 font-medium text-white hover:bg-zinc-700 disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
    >
      {children}
    </button>
  );
}

function Message({ state }: { state: FormState }) {
  return (
    <p role="alert" className="text-sm text-red-600 empty:hidden">
      {state.error}
    </p>
  );
}

function Done({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="rounded-md bg-emerald-50 p-4 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
      {children}
    </p>
  );
}

function fill(template: string, email = "") {
  return template.replace("{email}", email);
}

function ResendLink({ t, lang, email }: FormProps & { email: string }) {
  const [state, action, pending] = useActionState(resendVerification, {});
  if (state.done) return <Done>{t.resend.done}</Done>;
  return (
    <form action={action} className="flex flex-wrap items-center gap-2 text-sm">
      <input type="hidden" name="lang" value={lang} />
      <input type="hidden" name="email" value={email} />
      <span>{t.resend.question}</span>
      <button type="submit" disabled={pending} className="font-medium underline disabled:opacity-60">
        {t.resend.submit}
      </button>
      <Message state={state} />
    </form>
  );
}

export function SignUpForm({ t, lang }: FormProps) {
  const [state, action, pending] = useActionState(signUp, {});
  if (state.done) {
    return (
      <div className="flex flex-col gap-4">
        <Done>{fill(t.signUp.done, state.values?.email)}</Done>
        <ResendLink t={t} lang={lang} email={state.values?.email ?? ""} />
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="lang" value={lang} />
      <Field name="name" label={t.fields.name} autoComplete="name" state={state} />
      <Field name="email" label={t.fields.email} type="email" autoComplete="email" state={state} />
      <Field
        name="password"
        label={t.fields.password}
        type="password"
        autoComplete="new-password"
        hint={t.hints.password}
        state={state}
      />
      <Message state={state} />
      <Submit pending={pending}>{t.signUp.submit}</Submit>
      <p className="text-sm">
        {t.signUp.haveAccount}{" "}
        <Link href={`/${lang}/sign-in`} className="font-medium underline">
          {t.nav.signIn}
        </Link>
      </p>
    </form>
  );
}

export function SignInForm({ t, lang }: FormProps) {
  const [state, action, pending] = useActionState(signIn, {});
  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-col gap-4" noValidate>
        <input type="hidden" name="lang" value={lang} />
        <Field name="email" label={t.fields.email} type="email" autoComplete="email" state={state} />
        <Field name="password" label={t.fields.password} type="password" autoComplete="current-password" state={state} />
        <Message state={state} />
        <Submit pending={pending}>{t.signIn.submit}</Submit>
      </form>
      {state.unverified && <ResendLink t={t} lang={lang} email={state.values?.email ?? ""} />}
      <p className="text-sm">
        <Link href={`/${lang}/forgot-password`} className="font-medium underline">
          {t.signIn.forgot}
        </Link>
      </p>
      <p className="text-sm">
        {t.signIn.noAccount}{" "}
        <Link href={`/${lang}/sign-up`} className="font-medium underline">
          {t.nav.signUp}
        </Link>
      </p>
    </div>
  );
}

export function VerifyEmailForm({ t, lang, token }: FormProps & { token: string }) {
  const [state, action, pending] = useActionState(verifyEmail, {});
  if (state.done) {
    return (
      <div className="flex flex-col gap-4">
        <Done>{t.verify.done}</Done>
        <Link href={`/${lang}/sign-in`} className="font-medium underline">
          {t.nav.signIn}
        </Link>
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={lang} />
      <input type="hidden" name="token" value={token} />
      <Message state={state} />
      <Submit pending={pending}>{t.verify.submit}</Submit>
    </form>
  );
}

export function ForgotPasswordForm({ t, lang }: FormProps) {
  const [state, action, pending] = useActionState(forgotPassword, {});
  if (state.done) return <Done>{fill(t.forgot.done, state.values?.email)}</Done>;
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="lang" value={lang} />
      <Field name="email" label={t.fields.email} type="email" autoComplete="email" state={state} />
      <Message state={state} />
      <Submit pending={pending}>{t.forgot.submit}</Submit>
    </form>
  );
}

export function ResetPasswordForm({ t, lang, token }: FormProps & { token: string }) {
  const [state, action, pending] = useActionState(resetPassword, {});
  if (state.done) {
    return (
      <div className="flex flex-col gap-4">
        <Done>{t.reset.done}</Done>
        <Link href={`/${lang}/sign-in`} className="font-medium underline">
          {t.nav.signIn}
        </Link>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-col gap-4" noValidate>
        <input type="hidden" name="lang" value={lang} />
        <input type="hidden" name="token" value={token} />
        <Field
          name="password"
          label={t.fields.newPassword}
          type="password"
          autoComplete="new-password"
          hint={t.hints.password}
          state={state}
        />
        <Message state={state} />
        <Submit pending={pending}>{t.reset.submit}</Submit>
      </form>
      {state.error && (
        <Link href={`/${lang}/forgot-password`} className="text-sm font-medium underline">
          {t.reset.requestNew}
        </Link>
      )}
    </div>
  );
}
