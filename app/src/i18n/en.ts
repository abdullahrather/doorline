const en = {
  tagline: 'Event tickets & check-in',
  fields: { email: 'Email address', password: 'Password' },
  errors: {
    generic: "Something went wrong. Check your connection and try again.",
    rateLimited: 'Too many attempts. Please wait a while and try again.',
    missing: 'Enter your email address and password.',
  },
  signIn: {
    title: 'Sign in',
    submit: 'Sign in',
    invalidCredentials: 'The email address or password is wrong.',
    notVerified: 'Confirm your email address first, with the link we sent you.',
    resend: 'Send the link again',
    resent: 'If the address needs confirming, a new link is on its way.',
    forgot: 'Forgot your password?',
    signUp: 'Create an account',
  },
  account: { signedInAs: 'Signed in as', signOut: 'Sign out' },
  tickets: {
    title: 'My tickets',
    loading: 'Loading your tickets…',
    emptyTitle: 'No tickets yet',
    empty: 'Tickets you buy with {email}, and tickets people send to that address, show up here.',
    offline: 'No connection. These are your tickets as of {time}.',
    open: 'Open ticket',
    for: 'For {name}',
    atDoor: 'Show this code at the door. The screen is at full brightness while it shows.',
    back: 'Back',
    gone: 'This ticket isn\'t on this phone any more. Go back and pull down to refresh.',
    qr: 'Entry code',
  },
};

export default en;
export type Dictionary = typeof en;
