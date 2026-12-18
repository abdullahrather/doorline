import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

import { qrPath } from '@/lib/qr';
import { colors, fonts } from '@/theme';

/** A ticket's entry code, black on white with the quiet zone scanners need. */
export function QrCode({ value, size, label }: { value: string; size: number; label: string }) {
  const { size: modules, d } = useMemo(() => qrPath(value), [value]);
  const quiet = 4;
  const box = modules + 2 * quiet;
  return (
    <Svg width={size} height={size} viewBox={`${-quiet} ${-quiet} ${box} ${box}`} accessibilityRole="image" accessibilityLabel={label}>
      <Rect x={-quiet} y={-quiet} width={box} height={box} fill="#FFFFFF" />
      <Path d={d} fill={colors.night} />
    </Svg>
  );
}

/**
 * One admission as a pass, as on the website: what it is above the tear line, its code below.
 * `notch` is the colour behind the card, which shows through the notches.
 */
export function TicketPass({
  event,
  when,
  name,
  seat,
  footer,
  code,
  codeLabel,
  qrSize,
  notch,
}: {
  event: string;
  when: string;
  name: string;
  /** Where it sits, written out, for a seated ticket. */
  seat?: string;
  footer: string;
  code: string;
  codeLabel: string;
  qrSize: number;
  notch: string;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <Text style={styles.event} numberOfLines={2}>
          {event.toUpperCase()}
        </Text>
        <Text style={styles.name}>{name}</Text>
        {seat ? (
          <View style={styles.seat}>
            <Text style={styles.seatText}>{seat}</Text>
          </View>
        ) : null}
        <Text style={styles.when}>{when}</Text>
      </View>
      <View style={styles.tear}>
        <View style={[styles.notch, styles.left, { backgroundColor: notch }]} />
        <View style={styles.dashes} />
        <View style={[styles.notch, styles.right, { backgroundColor: notch }]} />
      </View>
      <View style={styles.bottom}>
        <QrCode value={code} size={qrSize} label={codeLabel} />
        <Text style={styles.footer}>{footer}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 20, overflow: 'hidden', alignSelf: 'stretch' },
  top: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 16, gap: 4 },
  event: { fontFamily: fonts.textMedium, fontSize: 12, letterSpacing: 0.6, color: '#0B122080' },
  name: { fontFamily: fonts.display, fontSize: 22, color: colors.night },
  seat: { alignSelf: 'flex-start', marginTop: 2, marginBottom: 2, borderRadius: 8, backgroundColor: colors.night, paddingHorizontal: 8, paddingVertical: 4 },
  seatText: { fontFamily: fonts.textMedium, fontSize: 14, color: colors.mint },
  when: { fontFamily: fonts.text, fontSize: 15, color: '#0B1220B3' },
  tear: { height: 24, justifyContent: 'center' },
  dashes: { marginHorizontal: 16, borderTopWidth: 2, borderStyle: 'dashed', borderColor: '#0B122026' },
  notch: { position: 'absolute', width: 24, height: 24, borderRadius: 12, top: 0 },
  left: { left: -12 },
  right: { right: -12 },
  bottom: { alignItems: 'center', gap: 10, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 20 },
  footer: { fontFamily: fonts.textMedium, fontSize: 13, color: '#0B122099' },
});
