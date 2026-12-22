import { Link } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { FlatList, Image, Pressable, RefreshControl, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { deviceLocale, dictionary, type Dictionary } from '@/i18n';
import { webURL, type MyTicket } from '@/lib/api/client';
import { formatWhen, seatText } from '@/lib/format';
import { useSession } from '@/lib/session';
import { useMyTickets } from '@/lib/tickets';
import { useCanScan } from '@/lib/use-door';
import { fonts, themedStyles, useColors, widths } from '@/theme';

/** The signed-in person's tickets, soonest event first. They stay on the phone for use offline. */
export default function MyTickets() {
  const styles = useStyles();
  const colors = useColors();
  const locale = deviceLocale();
  const t = dictionary(locale);
  const { user, signOut } = useSession();
  const { tickets, savedAt, offline, refreshing, refresh } = useMyTickets();
  const canScan = useCanScan();
  const reduced = useReducedMotion();
  // On a tablet the tickets sit two side by side.
  const { width } = useWindowDimensions();
  const columns = width >= widths.columns ? 2 : 1;
  // Half a row each, so a ticket left alone on the last row stays as wide as the others.
  const cell = columns > 1 ? [styles.cell, { maxWidth: (Math.min(width, widths.content) - 2 * 20 - 12) / 2 }] : styles.cell;
  const time = savedAt ? new Intl.DateTimeFormat(locale === 'de' ? 'de-DE' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(savedAt)) : '';

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.column}>
        <View style={styles.header}>
          <View style={styles.brand}>
            <Image source={require('@/../assets/images/logo.png')} style={styles.logo} accessibilityIgnoresInvertColors />
            <Text style={styles.title}>{t.tickets.title}</Text>
          </View>
          <View style={styles.actions}>
            {canScan && (
              <Link href="/door" asChild>
                <Pressable>
                  {({ pressed }) => (
                    <View style={[styles.scan, pressed && styles.pressed]}>
                      <Text style={styles.scanText}>{t.door.open}</Text>
                    </View>
                  )}
                </Pressable>
              </Link>
            )}
            <Pressable accessibilityRole="button" onPress={signOut} hitSlop={8}>
              <Text style={styles.signOut}>{t.account.signOut}</Text>
            </Pressable>
          </View>
        </View>
        {offline && tickets && (
          <View style={styles.offline} accessibilityRole="alert">
            <Text style={styles.offlineText}>{t.tickets.offline.replace('{time}', time)}</Text>
          </View>
        )}
        <FlatList
          data={tickets ?? []}
          key={columns}
          numColumns={columns}
          columnWrapperStyle={columns > 1 ? styles.columns : undefined}
          keyExtractor={(ticket) => ticket.id}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing && tickets !== undefined} onRefresh={refresh} tintColor={colors.primary} />}
          renderItem={({ item, index }) => (
            <Animated.View entering={reduced ? undefined : FadeInDown.delay(Math.min(index, 8) * 60).duration(280)} style={cell}>
              <Row t={t} ticket={item} label={t.tickets.open} locale={locale} />
            </Animated.View>
          )}
          ListFooterComponent={
            <Pressable accessibilityRole="link" onPress={() => WebBrowser.openBrowserAsync(`${webURL}/${locale}/account`)} hitSlop={8}>
              <Text style={styles.manage}>{t.account.manage}</Text>
            </Pressable>
          }
          ListEmptyComponent={
            tickets === undefined ? (
              <Text style={styles.note}>{t.tickets.loading}</Text>
            ) : (
              <View style={styles.empty}>
                <Text style={styles.emptyTitle}>{t.tickets.emptyTitle}</Text>
                <Text style={styles.note}>{t.tickets.empty.replace('{email}', user?.email ?? '')}</Text>
              </View>
            )
          }
        />
      </View>
    </SafeAreaView>
  );
}

function Row({ t, ticket, label, locale }: { t: Dictionary; ticket: MyTicket; label: string; locale: 'en' | 'de' }) {
  const styles = useStyles();
  return (
    <Link href={{ pathname: '/tickets/[id]', params: { id: ticket.id } }} asChild>
      <Pressable accessibilityHint={label}>
        {({ pressed }) => (
          <View style={[styles.row, pressed && styles.pressed]}>
            <View style={styles.stub}>
              <Text style={styles.stubText}>{ticket.name.slice(0, 1).toUpperCase()}</Text>
            </View>
            <View style={styles.rowText}>
              <Text style={styles.event} numberOfLines={1}>
                {ticket.event.name}
              </Text>
              <Text style={styles.meta} numberOfLines={1}>
                {ticket.name} · {formatWhen(ticket.event.starts_at, ticket.event.time_zone, locale)}
              </Text>
              {ticket.seat ? (
                <Text style={styles.meta} numberOfLines={1}>
                  {seatText(t, ticket.seat)}
                </Text>
              ) : null}
              <Text style={styles.meta} numberOfLines={1}>
                {ticket.event.venue.name}, {ticket.event.venue.city}
              </Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </View>
        )}
      </Pressable>
    </Link>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.surface },
    column: { flex: 1, width: '100%', maxWidth: widths.content, alignSelf: 'center' },
    columns: { gap: 12 },
    cell: { flex: 1 },
    // The actions go under the title where they don't fit beside it, as in German or with large text.
    header: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 10, alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 12 },
    brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    logo: { width: 32, height: 32 },
    title: { fontFamily: fonts.display, fontSize: 26, color: colors.text, letterSpacing: -0.4 },
    actions: { flexDirection: 'row', alignItems: 'center', gap: 16 },
    scan: { backgroundColor: colors.chip, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
    scanText: { fontFamily: fonts.textMedium, fontSize: 14, color: colors.mint },
    signOut: { fontFamily: fonts.textMedium, fontSize: 15, color: colors.primary },
    manage: { fontFamily: fonts.textMedium, fontSize: 15, color: colors.muted, textAlign: 'center', paddingVertical: 12 },
    offline: { marginHorizontal: 20, marginBottom: 4, borderRadius: 12, backgroundColor: colors.warningBg, padding: 12 },
    offlineText: { fontFamily: fonts.text, fontSize: 14, color: colors.warningText },
    list: { padding: 20, gap: 12, flexGrow: 1 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      backgroundColor: colors.background,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.line,
      padding: 14,
    },
    pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
    stub: { width: 48, height: 48, borderRadius: 12, backgroundColor: colors.chip, alignItems: 'center', justifyContent: 'center' },
    stubText: { fontFamily: fonts.display, fontSize: 20, color: colors.mint },
    rowText: { flex: 1, gap: 2 },
    event: { fontFamily: fonts.display, fontSize: 17, color: colors.text },
    meta: { fontFamily: fonts.text, fontSize: 14, color: colors.muted },
    chevron: { fontFamily: fonts.text, fontSize: 28, color: colors.muted },
    empty: { flex: 1, justifyContent: 'center', gap: 8, paddingBottom: 80 },
    emptyTitle: { fontFamily: fonts.display, fontSize: 22, color: colors.text },
    note: { fontFamily: fonts.text, fontSize: 15, color: colors.muted, lineHeight: 22 },
  }),
);
