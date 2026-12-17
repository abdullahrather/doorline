import type { Dictionary } from './en';

const de: Dictionary = {
  tagline: 'Tickets & Einlass',
  fields: { email: 'E-Mail-Adresse', password: 'Passwort' },
  errors: {
    generic: 'Etwas ist schiefgelaufen. Prüfen Sie die Verbindung und versuchen Sie es noch einmal.',
    rateLimited: 'Zu viele Versuche. Bitte warten Sie eine Weile und versuchen Sie es dann noch einmal.',
    missing: 'Geben Sie Ihre E-Mail-Adresse und Ihr Passwort ein.',
  },
  signIn: {
    title: 'Anmelden',
    submit: 'Anmelden',
    invalidCredentials: 'E-Mail-Adresse oder Passwort sind falsch.',
    notVerified: 'Bestätigen Sie zuerst Ihre E-Mail-Adresse mit dem Link, den wir Ihnen geschickt haben.',
    resend: 'Link noch einmal senden',
    resent: 'Wenn die Adresse noch bestätigt werden muss, ist ein neuer Link unterwegs.',
    forgot: 'Passwort vergessen?',
    signUp: 'Konto anlegen',
  },
  account: { signedInAs: 'Angemeldet als', signOut: 'Abmelden' },
  tickets: {
    title: 'Meine Tickets',
    loading: 'Ihre Tickets werden geladen …',
    emptyTitle: 'Noch keine Tickets',
    empty: 'Hier erscheinen Tickets, die Sie mit {email} kaufen, und Tickets, die Ihnen an diese Adresse geschickt werden.',
    offline: 'Keine Verbindung. Das sind Ihre Tickets vom {time}.',
    open: 'Ticket öffnen',
    for: 'Für {name}',
    atDoor: 'Zeigen Sie diesen Code am Einlass. Solange er zu sehen ist, leuchtet der Bildschirm mit voller Helligkeit.',
    back: 'Zurück',
    gone: 'Dieses Ticket ist nicht mehr auf diesem Telefon. Gehen Sie zurück und ziehen Sie die Liste nach unten, um sie neu zu laden.',
    qr: 'Einlasscode',
  },
};

export default de;
