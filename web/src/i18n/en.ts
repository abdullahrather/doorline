const en = {
  meta: {
    title: "Doorline – Event tickets & check-in",
    description: "Sell tickets to your events, keep them in the app, and scan them at the door, even offline.",
  },
  nav: { home: "Doorline home", signIn: "Sign in", signUp: "Create account", otherLanguage: "Deutsch" },
  home: {
    tagline: "Event tickets & check-in",
    intro: "Sell tickets to your events, keep them in the app, and scan them at the door, even offline.",
  },
  fields: { name: "Name", email: "Email address", password: "Password", newPassword: "New password" },
  hints: { password: "At least 10 characters." },
  reasons: {
    invalid: "This doesn't look right.",
    required: "Fill this in.",
    too_short: "Use at least 10 characters.",
    too_long: "This is too long.",
  },
  errors: {
    generic: "Something went wrong. Please try again.",
    rateLimited: "Too many attempts. Please wait a while and try again.",
  },
  signUp: {
    title: "Create your account",
    submit: "Create account",
    done: "Almost there. We've sent a link to {email}. Open it to confirm your email address.",
    haveAccount: "Already have an account?",
  },
  resend: { question: "No email?", submit: "Send the link again", done: "If the address needs confirming, a new link is on its way." },
  signIn: {
    title: "Sign in",
    submit: "Sign in",
    invalidCredentials: "The email address or password is wrong.",
    notVerified: "Confirm your email address first, with the link we sent you.",
    forgot: "Forgot your password?",
    noAccount: "New to Doorline?",
  },
  verify: {
    title: "Confirm your email address",
    intro: "One click and your account is ready.",
    submit: "Confirm my email address",
    done: "Your email address is confirmed. You can sign in now.",
    failed: "This link doesn't work any more. It may have been used already or be older than 24 hours.",
  },
  forgot: {
    title: "Forgot your password?",
    intro: "Enter your email address and we'll send you a link to choose a new password.",
    submit: "Send the link",
    done: "If there's an account for {email}, a link is on its way. It works for one hour.",
  },
  reset: {
    title: "Choose a new password",
    intro: "Every device signed in to your account will be signed out.",
    submit: "Save the new password",
    done: "Your password is changed. Sign in with the new one.",
    failed: "This link doesn't work any more. It may have been used already or be older than one hour.",
    requestNew: "Ask for a new link",
  },
  account: {
    title: "Your account",
    loading: "Loading your account…",
    signedInAs: "Signed in as",
    signOut: "Sign out",
  },
};

export default en;
export type Dictionary = typeof en;
