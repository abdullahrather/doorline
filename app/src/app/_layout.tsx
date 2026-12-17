import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk/700Bold';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';

import { SessionProvider, useSession } from '@/lib/session';
import { colors } from '@/theme';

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
  // Nothing to show until the fonts are loaded and the stored session is checked; the splash
  // screen stays up.
  if (user === undefined || !fontsLoaded) return null;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
      <Stack.Protected guard={user !== null}>
        <Stack.Screen name="index" />
        <Stack.Screen name="tickets/[id]" options={{ animation: 'slide_from_bottom', contentStyle: { backgroundColor: colors.night } }} />
        <Stack.Screen name="door/index" options={{ contentStyle: { backgroundColor: colors.night } }} />
        <Stack.Screen name="door/[event]" options={{ animation: 'fade', contentStyle: { backgroundColor: colors.night } }} />
      </Stack.Protected>
      <Stack.Protected guard={user === null}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
  );
}
