import { Pressable, StyleSheet, Text, View } from 'react-native';

import { deviceLocale, dictionary } from '@/i18n';
import { useSession } from '@/lib/session';

export default function Account() {
  const t = dictionary(deviceLocale());
  const { user, signOut } = useSession();
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Doorline</Text>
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
  title: { fontSize: 32, fontWeight: '600' },
  tagline: { fontSize: 18, opacity: 0.7 },
  account: { marginTop: 32, gap: 2 },
  label: { fontSize: 14, opacity: 0.6 },
  name: { fontSize: 18, fontWeight: '500' },
  email: { fontSize: 16, opacity: 0.8 },
  button: { marginTop: 24, alignSelf: 'flex-start', paddingVertical: 8 },
  buttonText: { fontSize: 16, fontWeight: '500', textDecorationLine: 'underline' },
});
