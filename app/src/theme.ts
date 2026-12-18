import { useColorScheme } from 'react-native';

// Doorline's colours and fonts, as on the website (web/src/app/[lang]/globals.css), light and dark.
const light = {
  background: '#FFFFFF',
  text: '#0B1220',
  muted: '#4B5563',
  line: '#E5E7EB',
  input: '#6B7280',
  primary: '#15803D',
  onPrimary: '#FFFFFF',
  danger: '#B91C1C',
  night: '#0B1220',
  mint: '#34D399',
  surface: '#F6F7F9',
  /** The dark chips (scan button, ticket stubs) that stand out on the screen. */
  chip: '#0B1220',
  warningBg: '#FEF3C7',
  warningText: '#78350F',
};

export type Palette = typeof light;

const dark: Palette = {
  background: '#111A2C',
  text: '#F3F4F6',
  muted: '#A7B0C0',
  line: '#233049',
  input: '#6B7A93',
  primary: '#34D399',
  onPrimary: '#0B1220',
  danger: '#F87171',
  night: '#0B1220',
  mint: '#34D399',
  surface: '#0B1220',
  chip: '#172238',
  warningBg: '#3A2A0A',
  warningText: '#FDE68A',
};

/** The light colours; the door and ticket screens are dark in both modes and use their night and mint. */
export const colors = light;

/** The colours for the phone's light or dark mode. */
export function useColors(): Palette {
  return useColorScheme() === 'dark' ? dark : light;
}

/** A screen's styles made from the colours of the phone's mode, once per mode. */
export function themedStyles<T>(make: (c: Palette) => T): () => T {
  const made = new Map<Palette, T>();
  return function useStyles() {
    const c = useColors();
    if (!made.has(c)) made.set(c, make(c));
    return made.get(c)!;
  };
}

/** Widths in points: from columns on, a list shows two side by side; content and forms stop growing at theirs. */
export const widths = { columns: 700, content: 960, list: 720, form: 440 };

export const fonts = {
  text: 'Inter_400Regular',
  textMedium: 'Inter_500Medium',
  display: 'SpaceGrotesk_700Bold',
};
