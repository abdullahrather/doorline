import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, useReducedMotion, ZoomIn } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { deviceLocale, dictionary, type Dictionary, type Locale } from '@/i18n';
import type { Door, Verdict } from '@/lib/door';
import { useDoor } from '@/lib/use-door';
import { colors, fonts } from '@/theme';

/** How long a green result stays before the next ticket can be scanned. */
const WELCOME_MS = 1600;
/** The camera keeps seeing the code just scanned; it is ignored for this long after the result goes. */
const SAME_CODE_MS = 2500;

/** The door scanner for one event: camera, the result of each scan, and the sync state. */
export default function Scanner() {
  const locale = deviceLocale();
  const t = dictionary(locale);
  const { event: eventId, organisation } = useLocalSearchParams<{ event: string; organisation: string }>();
  const { door, online, gone, deviceId, scan } = useDoor(organisation, eventId);
  const [permission, requestPermission] = useCameraPermissions();
  const [result, setResult] = useState<Verdict | null>(null);
  const last = useRef({ code: '', at: 0 });

  function scanned(code: string) {
    if (result || (code === last.current.code && Date.now() - last.current.at < SAME_CODE_MS)) return;
    const verdict = scan(code);
    if (!verdict) return;
    last.current = { code, at: Date.now() };
    setResult(verdict);
    void Haptics.notificationAsync(
      verdict.kind === 'in'
        ? Haptics.NotificationFeedbackType.Success
        : verdict.kind === 'wrong_entrance'
          ? Haptics.NotificationFeedbackType.Warning
          : Haptics.NotificationFeedbackType.Error,
    );
  }

  function next() {
    last.current.at = Date.now();
    setResult(null);
  }

  useEffect(() => {
    if (result?.kind !== 'in') return;
    const timer = setTimeout(next, WELCOME_MS);
    return () => clearTimeout(timer);
  }, [result]);

  const ready = door && !gone && permission?.granted;
  return (
    <View style={styles.screen}>
      {ready && (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={result ? undefined : ({ data }) => scanned(data)}
        />
      )}
      <SafeAreaView style={styles.overlay} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <View style={styles.top}>
            <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={12}>
              <Text style={styles.back}>‹ {t.door.back}</Text>
            </Pressable>
            {door && <Status t={t} door={door} online={online} />}
          </View>
          {door && (
            <Text style={styles.event} numberOfLines={1} accessibilityRole="header">
              {door.list.event.name}
            </Text>
          )}
        </View>
        <View style={styles.middle}>
          {gone ? (
            <Message text={t.door.gone} />
          ) : door === undefined ? (
            <Message text={t.door.loadingList} />
          ) : door === null ? (
            <Message text={t.door.noList} />
          ) : !permission ? null : !permission.granted ? (
            <View style={styles.ask}>
              <Text style={styles.askTitle}>{t.door.cameraTitle}</Text>
              <Text style={styles.message}>{t.door.cameraText}</Text>
              <Pressable accessibilityRole="button" onPress={requestPermission} style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
                <Text style={styles.buttonText}>{t.door.allowCamera}</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <View style={styles.frame} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                {(['tl', 'tr', 'bl', 'br'] as const).map((corner) => (
                  <View key={corner} style={[styles.corner, styles[corner]]} />
                ))}
              </View>
              <Text style={styles.aim}>{t.door.aim}</Text>
            </>
          )}
        </View>
      </SafeAreaView>
      {result && door && <Result t={t} locale={locale} door={door} deviceId={deviceId} verdict={result} onNext={next} />}
    </View>
  );
}

function Status({ t, door, online }: { t: Dictionary; door: Door; online: boolean }) {
  const waiting = door.pending.length;
  const inside = Object.keys(door.checkIns).length;
  return (
    <View style={styles.status} accessibilityRole="text">
      <View style={[styles.dot, { backgroundColor: online ? colors.mint : '#F59E0B' }]} />
      <Text style={styles.statusText}>
        {online ? t.door.online : t.door.offline_short} · {t.door.checkedIn.replace('{count}', String(inside))}
        {waiting > 0 ? ` · ${t.door.waiting.replace('{count}', String(waiting))}` : ''}
      </Text>
    </View>
  );
}

function Message({ text }: { text: string }) {
  return <Text style={[styles.message, styles.center]}>{text}</Text>;
}

const tones = {
  in: { background: '#15803D', mark: '✓' },
  used: { background: '#B91C1C', mark: '!' },
  wrong_entrance: { background: '#B45309', mark: '→' },
  invalid: { background: '#B91C1C', mark: '✕' },
} as const;

/** The full-screen answer to a scan, readable at arm's length and in the dark. */
function Result({
  t,
  locale,
  door,
  deviceId,
  verdict,
  onNext,
}: {
  t: Dictionary;
  locale: Locale;
  door: Door;
  deviceId: string;
  verdict: Verdict;
  onNext(): void;
}) {
  const reduced = useReducedMotion();
  const tone = tones[verdict.kind];
  let title: string;
  let lines: string[] = [];
  switch (verdict.kind) {
    case 'in':
      title = t.door.in;
      lines = [verdict.ticket?.holder ?? t.door.newTicket, verdict.typeName ?? ''];
      break;
    case 'used': {
      title = t.door.used;
      const time = new Intl.DateTimeFormat(locale === 'de' ? 'de-DE' : 'en-GB', { timeStyle: 'short', timeZone: door.list.event.time_zone }).format(
        new Date(verdict.checkIn.scanned_at),
      );
      const where = verdict.checkIn.device_id === deviceId ? t.door.here : t.door.elsewhere;
      lines = [verdict.ticket?.holder ?? '', t.door.usedAt.replace('{time}', time).replace('{where}', where)];
      break;
    }
    case 'wrong_entrance':
      title = t.door.wrongEntrance;
      lines = [verdict.ticket?.holder ?? '', t.door.wrongEntranceText];
      break;
    default:
      title = t.door.invalid;
      lines = [t.door.reasons[verdict.reason]];
  }
  return (
    <Animated.View entering={reduced ? undefined : FadeIn.duration(120)} style={[StyleSheet.absoluteFill, { backgroundColor: tone.background }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${title}. ${lines.filter(Boolean).join('. ')}. ${t.door.next}`} onPress={onNext} style={styles.result}>
        <Animated.View entering={reduced ? undefined : ZoomIn.springify().damping(14)} style={styles.mark}>
          <Text style={[styles.markText, { color: tone.background }]}>{tone.mark}</Text>
        </Animated.View>
        <Text style={styles.resultTitle} accessibilityRole="header">
          {title}
        </Text>
        {lines.filter(Boolean).map((line, i) => (
          <Text key={i} style={i === 0 && verdict.kind !== 'invalid' ? styles.resultName : styles.resultLine}>
            {line}
          </Text>
        ))}
        <Text style={styles.resultHint}>{t.door.next}</Text>
      </Pressable>
    </Animated.View>
  );
}

const CORNER = 36;
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.night },
  overlay: { flex: 1, paddingHorizontal: 20 },
  header: { marginTop: 8, borderRadius: 18, backgroundColor: 'rgba(11,18,32,0.86)', padding: 14, gap: 10 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  back: { fontFamily: fonts.textMedium, fontSize: 16, color: colors.mint },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    flexShrink: 1,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { fontFamily: fonts.textMedium, fontSize: 13, color: '#FFFFFF' },
  event: { fontFamily: fonts.display, fontSize: 22, color: '#FFFFFF' },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20 },
  frame: { width: 250, height: 250 },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: colors.mint },
  tl: { top: 0, left: 0, borderTopWidth: 5, borderLeftWidth: 5, borderTopLeftRadius: 18 },
  tr: { top: 0, right: 0, borderTopWidth: 5, borderRightWidth: 5, borderTopRightRadius: 18 },
  bl: { bottom: 0, left: 0, borderBottomWidth: 5, borderLeftWidth: 5, borderBottomLeftRadius: 18 },
  br: { bottom: 0, right: 0, borderBottomWidth: 5, borderRightWidth: 5, borderBottomRightRadius: 18 },
  aim: {
    fontFamily: fonts.textMedium,
    fontSize: 15,
    color: '#FFFFFF',
    backgroundColor: 'rgba(11,18,32,0.72)',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    overflow: 'hidden',
  },
  ask: { gap: 12, alignItems: 'center', paddingHorizontal: 12 },
  askTitle: { fontFamily: fonts.display, fontSize: 22, color: '#FFFFFF', textAlign: 'center' },
  message: { fontFamily: fonts.text, fontSize: 16, lineHeight: 24, color: 'rgba(255,255,255,0.8)', textAlign: 'center' },
  center: { paddingHorizontal: 12 },
  button: { marginTop: 8, backgroundColor: colors.primary, borderRadius: 12, paddingHorizontal: 22, paddingVertical: 14 },
  buttonText: { fontFamily: fonts.textMedium, fontSize: 16, color: colors.onPrimary },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  result: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, gap: 10 },
  mark: { width: 120, height: 120, borderRadius: 60, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', marginBottom: 18 },
  markText: { fontFamily: fonts.display, fontSize: 64, lineHeight: 72 },
  resultTitle: { fontFamily: fonts.display, fontSize: 44, color: '#FFFFFF', textAlign: 'center', letterSpacing: -0.5 },
  resultName: { fontFamily: fonts.display, fontSize: 26, color: '#FFFFFF', textAlign: 'center' },
  resultLine: { fontFamily: fonts.text, fontSize: 18, lineHeight: 26, color: 'rgba(255,255,255,0.92)', textAlign: 'center' },
  resultHint: { position: 'absolute', bottom: 48, fontFamily: fonts.textMedium, fontSize: 15, color: 'rgba(255,255,255,0.8)' },
});
