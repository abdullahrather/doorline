"use client";

import Link from "next/link";
import { useActionState, type ReactNode } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";
import {
  deleteAccount,
  forgotPassword,
  resendVerification,
  resetPassword,
  signIn,
  signUp,
  verifyEmail,
  type FormState,
} from "@/lib/accounts";
import { buttonClass, inputClass, linkClass } from "./styles";

type FormProps = { t: Dictionary; lang: Locale };

export function Field({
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
        className={inputClass}
      />
      {hint && (
        <p id={`${name}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${name}-error`} className="animate-enter text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function Submit({ pending, children }: { pending: boolean; children: ReactNode }) {
  return (
    <button type="submit" disabled={pending} aria-busy={pending || undefined} className={buttonClass()}>
      {pending && <Spinner />}
      {children}
    </button>
  );
}

export function Spinner() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-4 animate-spin" fill="none">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.3" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/** A checkout's main button. While its work runs, a light sweeps along it and it can't be pressed again. */
export function ProgressButton({ busy, disabled, children }: { busy: boolean; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="submit"
      disabled={busy || disabled}
      aria-busy={busy || undefined}
      className={`${buttonClass()} relative w-full overflow-hidden aria-busy:cursor-progress aria-busy:opacity-100`}
    >
      {busy && (
        <span aria-hidden className="absolute inset-y-0 left-0 w-1/2 animate-sweep bg-linear-to-r from-transparent via-white/30 to-transparent" />
      )}
      {busy && <Spinner />}
      {children}
    </button>
  );
}

export function Message({ state }: { state: FormState }) {
  return (
    <p role="alert" className="animate-enter rounded-lg bg-danger-bg px-3 py-2.5 text-sm text-danger empty:hidden">
      {state.error}
    </p>
  );
}

export function Done({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="flex animate-enter items-start gap-3 rounded-xl bg-success-bg p-4 text-success-fg">
      <svg aria-hidden viewBox="0 0 20 20" className="mt-0.5 size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <circle cx="10" cy="10" r="8.25" />
        <path d="m6.5 10.25 2.25 2.25 4.75-5" />
      </svg>
      <p>{children}</p>
    </div>
  );
}

function fill(template: string, email = "") {
  return template.replace("{email}", email);
}

/** Deleting an account: folded away, and only with the password. */
export function DeleteAccountForm({ t, lang }: FormProps) {
  const [state, action, pending] = useActionState(deleteAccount, {});
  return (
    <details className="disclosure group/disclosure">
      <summary className={`${buttonClass("danger")} w-fit cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>{t.account.deleteOpen}</summary>
      <form action={action} className="flex flex-col gap-4 pt-4" noValidate>
        <input type="hidden" name="lang" value={lang} />
        <Field name="password" label={t.account.deletePassword} type="password" autoComplete="current-password" state={state} />
        <Message state={state} />
        <button type="submit" disabled={pending} aria-busy={pending || undefined} className={buttonClass("danger")}>
          {pending && <Spinner />}
          {t.account.deleteSubmit}
        </button>
      </form>
    </details>
  );
}

function ResendLink({ t, lang, email }: FormProps & { email: string }) {
  const [state, action, pending] = useActionState(resendVerification, {});
  if (state.done) return <Done>{t.resend.done}</Done>;
  return (
    <form action={action} className="flex flex-wrap items-center gap-2 text-sm">
      <input type="hidden" name="lang" value={lang} />
      <input type="hidden" name="email" value={email} />
      <span>{t.resend.question}</span>
      <button type="submit" disabled={pending} className={`${linkClass} disabled:opacity-60`}>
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
      <p className="mt-2 border-t border-line pt-6 text-center text-sm text-muted">
        {t.signUp.haveAccount}{" "}
        <Link href={`/${lang}/sign-in`} className={linkClass}>
          {t.nav.signIn}
        </Link>
      </p>
    </form>
  );
}

export function SignInForm({ t, lang, next = "" }: FormProps & { next?: string }) {
  const [state, action, pending] = useActionState(signIn, {});
  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-col gap-4" noValidate>
        <input type="hidden" name="lang" value={lang} />
        <input type="hidden" name="next" value={next} />
        <Field name="email" label={t.fields.email} type="email" autoComplete="email" state={state} />
        <Field name="password" label={t.fields.password} type="password" autoComplete="current-password" state={state} />
        <Message state={state} />
        <Submit pending={pending}>{t.signIn.submit}</Submit>
      </form>
      {state.unverified && <ResendLink t={t} lang={lang} email={state.values?.email ?? ""} />}
      <p className="text-sm">
        <Link href={`/${lang}/forgot-password`} className={linkClass}>
          {t.signIn.forgot}
        </Link>
      </p>
      <p className="border-t border-line pt-6 text-center text-sm text-muted">
        {t.signIn.noAccount}{" "}
        <Link href={`/${lang}/sign-up`} className={linkClass}>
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
        <Link href={`/${lang}/sign-in`} className={linkClass}>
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
        <Link href={`/${lang}/sign-in`} className={linkClass}>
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
        <Link href={`/${lang}/forgot-password`} className={`text-sm ${linkClass}`}>
          {t.reset.requestNew}
        </Link>
      )}
    </div>
  );
}
