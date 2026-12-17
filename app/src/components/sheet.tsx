import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, SlideInDown, useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, fonts } from '@/theme';

/** A sheet that springs up from the bottom over a dimmed screen; tapping outside closes it. */
export function Sheet({ title, closeLabel, onClose, children }: { title: string; closeLabel: string; onClose(): void; children: ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Animated.View entering={reduced ? undefined : FadeIn.duration(160)} style={[StyleSheet.absoluteFill, styles.backdrop]}>
          <Pressable style={styles.fill} onPress={onClose} accessibilityLabel={closeLabel} />
        </Animated.View>
        <Animated.View entering={reduced ? undefined : SlideInDown.springify().damping(18)} style={styles.sheet}>
          <SafeAreaView edges={['bottom']} style={styles.inner}>
            <View style={styles.handle} />
            <View style={styles.head}>
              <Text style={styles.title} accessibilityRole="header">
                {title}
              </Text>
              <Pressable accessibilityRole="button" onPress={onClose} hitSlop={12}>
                <Text style={styles.close}>{closeLabel}</Text>
              </Pressable>
            </View>
            {children}
          </SafeAreaView>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  backdrop: { backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '85%', backgroundColor: colors.night, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  inner: { paddingHorizontal: 20, paddingTop: 10, gap: 14 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: fonts.display, fontSize: 22, color: '#FFFFFF' },
  close: { fontFamily: fonts.textMedium, fontSize: 16, color: colors.mint },
});
