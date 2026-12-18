import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk/700Bold';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { useColorScheme } from 'react-native';

import { SessionProvider, useSession } from '@/lib/session';
import { colors, useColors } from '@/theme';

export default function RootLayout() {
  return (
    <SessionProvider>
      <Screens />
    </SessionProvider>
  );
}

function Screens() {
  const { user } = useSession();
  const [fontsLoaded] = useFonts({ Inter_400Regular, Inter_500Medium, SpaceGrotesk_700Bold });
  const c = useColors();
  const scheme = useColorScheme();
  // Nothing to show until the fonts are loaded and the stored session is checked; the splash
  // screen stays up.
  if (user === undefined || !fontsLoaded) return null;
  // The status bar's icons are dark on light screens and light on dark ones; the night screens are always dark.
  const night = { contentStyle: { backgroundColor: colors.night }, statusBarStyle: 'light' } as const;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.background }, statusBarStyle: scheme === 'dark' ? 'light' : 'dark' }}>
      <Stack.Protected guard={user !== null}>
        <Stack.Screen name="index" />
        <Stack.Screen name="tickets/[id]" options={{ ...night, animation: 'slide_from_bottom' }} />
        <Stack.Screen name="door/index" options={night} />
        <Stack.Screen name="door/[event]" options={{ ...night, animation: 'fade' }} />
      </Stack.Protected>
      <Stack.Protected guard={user === null}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
  );
}
