import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { deviceLocale, dictionary } from '@/i18n';
import { useSession } from '@/lib/session';
import { colors, fonts } from '@/theme';

export default function Account() {
  const t = dictionary(deviceLocale());
  const { user, signOut } = useSession();
  return (
    <View style={styles.container}>
      <View style={styles.brand}>
        <Image source={require('@/../assets/images/logo.png')} style={styles.logo} accessibilityIgnoresInvertColors />
        <Text style={styles.title}>Doorline</Text>
      </View>
      <Text style={styles.tagline}>{t.tagline}</Text>
      <View style={styles.account}>
        <Text style={styles.label}>{t.account.signedInAs}</Text>
        <Text style={styles.name}>{user?.name}</Text>
        <Text style={styles.email}>{user?.email}</Text>
      </View>
      <Pressable accessibilityRole="button" onPress={signOut} style={styles.button}>
        <Text style={styles.buttonText}>{t.account.signOut}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', gap: 8, padding: 24 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logo: { width: 48, height: 48 },
  title: { fontFamily: fonts.display, fontSize: 34, color: colors.text, letterSpacing: -0.5 },
  tagline: { fontFamily: fonts.text, fontSize: 18, color: colors.muted },
  account: { marginTop: 32, gap: 2 },
  label: { fontFamily: fonts.text, fontSize: 14, color: colors.muted },
  name: { fontFamily: fonts.textMedium, fontSize: 18, color: colors.text },
  email: { fontFamily: fonts.text, fontSize: 16, color: colors.muted },
  button: { marginTop: 24, alignSelf: 'flex-start', paddingVertical: 8 },
  buttonText: { fontFamily: fonts.textMedium, fontSize: 16, color: colors.primary, textDecorationLine: 'underline' },
});
