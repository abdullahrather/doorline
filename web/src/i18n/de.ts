import type { Dictionary } from "./en";

const de: Dictionary = {
  meta: {
    title: "Doorline – Tickets & Einlass",
    description: "Verkaufen Sie Tickets für Ihre Veranstaltungen, behalten Sie sie in der App und scannen Sie sie am Einlass, auch offline.",
  },
  nav: { home: "Doorline-Startseite", signIn: "Anmelden", signUp: "Konto anlegen", otherLanguage: "English" },
  home: {
    tagline: "Tickets & Einlass",
    intro: "Verkaufen Sie Tickets für Ihre Veranstaltungen, behalten Sie sie in der App und scannen Sie sie am Einlass, auch offline.",
  },
  fields: { name: "Name", email: "E-Mail-Adresse", password: "Passwort", newPassword: "Neues Passwort" },
  hints: { password: "Mindestens 10 Zeichen." },
  reasons: {
    invalid: "Das sieht nicht richtig aus.",
    required: "Bitte ausfüllen.",
    too_short: "Bitte mindestens 10 Zeichen verwenden.",
    too_long: "Das ist zu lang.",
  },
  errors: {
    generic: "Etwas ist schiefgelaufen. Bitte versuchen Sie es noch einmal.",
    rateLimited: "Zu viele Versuche. Bitte warten Sie eine Weile und versuchen Sie es dann noch einmal.",
  },
  signUp: {
    title: "Konto anlegen",
    submit: "Konto anlegen",
    done: "Fast geschafft. Wir haben einen Link an {email} geschickt. Öffnen Sie ihn, um Ihre E-Mail-Adresse zu bestätigen.",
    haveAccount: "Sie haben schon ein Konto?",
  },
  resend: { question: "Keine E-Mail?", submit: "Link noch einmal senden", done: "Wenn die Adresse noch bestätigt werden muss, ist ein neuer Link unterwegs." },
  signIn: {
    title: "Anmelden",
    submit: "Anmelden",
    invalidCredentials: "E-Mail-Adresse oder Passwort sind falsch.",
    notVerified: "Bestätigen Sie zuerst Ihre E-Mail-Adresse mit dem Link, den wir Ihnen geschickt haben.",
    forgot: "Passwort vergessen?",
    noAccount: "Neu bei Doorline?",
  },
  verify: {
    title: "E-Mail-Adresse bestätigen",
    intro: "Ein Klick und Ihr Konto ist bereit.",
    submit: "E-Mail-Adresse bestätigen",
    done: "Ihre E-Mail-Adresse ist bestätigt. Sie können sich jetzt anmelden.",
    failed: "Dieser Link funktioniert nicht mehr. Vielleicht wurde er schon benutzt oder ist älter als 24 Stunden.",
  },
  forgot: {
    title: "Passwort vergessen?",
    intro: "Geben Sie Ihre E-Mail-Adresse ein. Wir schicken Ihnen einen Link, mit dem Sie ein neues Passwort wählen.",
    submit: "Link senden",
    done: "Wenn es ein Konto für {email} gibt, ist ein Link unterwegs. Er gilt eine Stunde.",
  },
  reset: {
    title: "Neues Passwort wählen",
    intro: "Alle Geräte, die mit Ihrem Konto angemeldet sind, werden abgemeldet.",
    submit: "Neues Passwort speichern",
    done: "Ihr Passwort ist geändert. Melden Sie sich mit dem neuen an.",
    failed: "Dieser Link funktioniert nicht mehr. Vielleicht wurde er schon benutzt oder ist älter als eine Stunde.",
    requestNew: "Neuen Link anfordern",
  },
  account: {
    title: "Ihr Konto",
    loading: "Ihr Konto wird geladen …",
    signedInAs: "Angemeldet als",
    signOut: "Abmelden",
  },
};

export default de;
