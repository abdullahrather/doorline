import * as Brightness from 'expo-brightness';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions } from 'react-native';
import Animated, { FadeInUp, useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TicketPass } from '@/components/ticket-pass';
import { deviceLocale, dictionary } from '@/i18n';
import { formatWhen, seatText } from '@/lib/format';
import { useSavedTicket } from '@/lib/tickets';
import { colors, fonts, widths } from '@/theme';

/** One ticket, ready for the door: a large code at full brightness, from the phone's own copy. */
export default function TicketScreen() {
  const locale = deviceLocale();
  const t = dictionary(locale);
  const { id } = useLocalSearchParams<{ id: string }>();
  const ticket = useSavedTicket(id);
  const { width } = useWindowDimensions();
  useFullBrightness();
  const reduced = useReducedMotion();

  return (
    <SafeAreaView style={styles.screen}>
      <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={12} style={styles.back}>
        <Text style={styles.backText}>‹ {t.tickets.back}</Text>
      </Pressable>
      <ScrollView contentContainerStyle={styles.content}>
        {ticket === null && <Text style={styles.note}>{t.tickets.gone}</Text>}
        {ticket && (
          <Animated.View entering={reduced ? undefined : FadeInUp.springify().damping(16)} style={styles.passWrap}>
            <Text style={styles.venue}>
              {ticket.event.venue.name} · {ticket.event.venue.address}, {ticket.event.venue.city}
            </Text>
            <TicketPass
              event={ticket.event.name}
              when={formatWhen(ticket.event.starts_at, ticket.event.time_zone, locale)}
              name={ticket.name}
              seat={ticket.seat ? seatText(t, ticket.seat) : undefined}
              footer={t.tickets.for.replace('{name}', ticket.holder_name)}
              code={ticket.code}
              codeLabel={t.tickets.qr}
              qrSize={Math.min(width - 88, 320)}
              notch={colors.night}
            />
            <Text style={styles.note}>{t.tickets.atDoor}</Text>
          </Animated.View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

/** Turns the screen up while this screen shows, so door scanners read the code, and back after. */
function useFullBrightness() {
  useFocusEffect(
    useCallback(() => {
      let before: number | undefined;
      let left = false;
      (async () => {
        try {
          before = await Brightness.getBrightnessAsync();
          if (!left) await Brightness.setBrightnessAsync(1);
        } catch {
          // Without brightness control the code still shows.
        }
      })();
      return () => {
        left = true;
        // Android lets the app hand brightness back to the system; iOS gets the old level back.
        if (Platform.OS === 'android') Brightness.restoreSystemBrightnessAsync().catch(() => undefined);
        else if (before !== undefined) Brightness.setBrightnessAsync(before).catch(() => undefined);
      };
    }, []),
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.night },
  back: { paddingHorizontal: 20, paddingVertical: 12, alignSelf: 'flex-start' },
  backText: { fontFamily: fonts.textMedium, fontSize: 16, color: '#FFFFFFD9' },
  content: { flexGrow: 1, justifyContent: 'center', padding: 24, paddingTop: 0 },
  passWrap: { gap: 16, alignItems: 'center', width: '100%', maxWidth: widths.form, alignSelf: 'center' },
  venue: { fontFamily: fonts.text, fontSize: 14, color: '#FFFFFFB3', textAlign: 'center' },
  note: { fontFamily: fonts.text, fontSize: 14, lineHeight: 20, color: '#FFFFFFB3', textAlign: 'center' },
});
