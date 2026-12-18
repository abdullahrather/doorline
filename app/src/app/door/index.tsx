import { Link, router } from 'expo-router';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { deviceLocale, dictionary } from '@/i18n';
import { formatWhen } from '@/lib/format';
import { useDoorEvents, type DoorEvent } from '@/lib/use-door';
import { colors, fonts, widths } from '@/theme';

/** The events the person can check tickets for. */
export default function DoorEvents() {
  const locale = deviceLocale();
  const t = dictionary(locale);
  const { events, offline } = useDoorEvents();
  const reduced = useReducedMotion();

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.column}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={12}>
            <Text style={styles.back}>‹ {t.tickets.back}</Text>
          </Pressable>
          <Text style={styles.title} accessibilityRole="header">
            {t.door.title}
          </Text>
          <Text style={styles.note}>{t.door.pick}</Text>
        </View>
        {offline && (
          <View style={styles.offline} accessibilityRole="alert">
            <Text style={styles.offlineText}>{t.door.offline}</Text>
          </View>
        )}
        <FlatList
          data={events ?? []}
          keyExtractor={(item) => item.event.id}
          contentContainerStyle={styles.list}
          renderItem={({ item, index }) => (
            <Animated.View entering={reduced ? undefined : FadeInDown.delay(Math.min(index, 8) * 60).duration(280)}>
              <Row item={item} locale={locale} />
            </Animated.View>
          )}
          ListEmptyComponent={<Text style={styles.note}>{events === undefined ? t.door.loading : t.door.none}</Text>}
        />
      </View>
    </SafeAreaView>
  );
}

function Row({ item, locale }: { item: DoorEvent; locale: 'en' | 'de' }) {
  const { event } = item;
  return (
    <Link href={{ pathname: '/door/[event]', params: { event: event.id, organisation: item.organisationId } }} asChild>
      <Pressable>
        {({ pressed }) => (
          <View style={[styles.row, pressed && styles.pressed]}>
            <View style={styles.rowText}>
              <Text style={styles.event} numberOfLines={1}>
                {event.name}
              </Text>
              <Text style={styles.meta} numberOfLines={1}>
                {formatWhen(event.starts_at, event.time_zone, locale)}
                {item.organisation ? ` · ${item.organisation}` : ''}
              </Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </View>
        )}
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.night },
  column: { flex: 1, width: '100%', maxWidth: widths.list, alignSelf: 'center' },
  header: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12, gap: 6 },
  back: { fontFamily: fonts.textMedium, fontSize: 16, color: colors.mint },
  title: { fontFamily: fonts.display, fontSize: 30, color: '#FFFFFF', letterSpacing: -0.4, marginTop: 8 },
  note: { fontFamily: fonts.text, fontSize: 15, lineHeight: 22, color: 'rgba(255,255,255,0.7)' },
  offline: { marginHorizontal: 20, marginBottom: 4, borderRadius: 12, backgroundColor: '#FEF3C7', padding: 12 },
  offlineText: { fontFamily: fonts.text, fontSize: 14, color: '#78350F' },
  list: { padding: 20, gap: 12, flexGrow: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    padding: 16,
  },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  rowText: { flex: 1, gap: 4 },
  event: { fontFamily: fonts.display, fontSize: 18, color: '#FFFFFF' },
  meta: { fontFamily: fonts.text, fontSize: 14, color: 'rgba(255,255,255,0.7)' },
  chevron: { fontFamily: fonts.text, fontSize: 28, color: colors.mint },
});
