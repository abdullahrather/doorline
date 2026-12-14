import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { deviceLocale, dictionary } from '@/i18n';
import { api, webURL } from '@/lib/api/client';
import { useSession, type SignInProblem } from '@/lib/session';

export default function SignIn() {
  const locale = deviceLocale();
  const t = dictionary(locale);
  const { signIn } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<SignInProblem | 'missing' | null>(null);
  const [resent, setResent] = useState(false);

  const messages: Record<SignInProblem | 'missing', string> = {
    invalid_credentials: t.signIn.invalidCredentials,
    email_not_verified: t.signIn.notVerified,
    rate_limited: t.errors.rateLimited,
    failed: t.errors.generic,
    missing: t.errors.missing,
  };

  async function submit() {
    if (!email.trim() || !password) return setProblem('missing');
    setBusy(true);
    setResent(false);
    const result = await signIn(email.trim(), password);
    // On success this screen is gone; only a problem needs showing.
    if (result) {
      setProblem(result);
      setBusy(false);
    }
  }

  async function resend() {
    await api.POST('/auth/resend-verification', { body: { email: email.trim() } }).catch(() => undefined);
    setResent(true);
  }

  // Creating an account and choosing a new password happen on the website, in the same language.
  const openWeb = (page: string) => WebBrowser.openBrowserAsync(`${webURL}/${locale}/${page}`);

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.container}>
      <Text style={styles.title}>Doorline</Text>
      <Text style={styles.tagline}>{t.tagline}</Text>

      <View style={styles.form}>
        <Text style={styles.heading} accessibilityRole="header">
          {t.signIn.title}
        </Text>
        <Text style={styles.label}>{t.fields.email}</Text>
        <TextInput
          accessibilityLabel={t.fields.email}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="username"
          style={styles.input}
        />
        <Text style={styles.label}>{t.fields.password}</Text>
        <TextInput
          accessibilityLabel={t.fields.password}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="current-password"
          textContentType="password"
          onSubmitEditing={submit}
          style={styles.input}
        />
        {problem && (
          <Text accessibilityRole="alert" style={styles.error}>
            {messages[problem]}
          </Text>
        )}
        {problem === 'email_not_verified' &&
          (resent ? (
            <Text style={styles.note}>{t.signIn.resent}</Text>
          ) : (
            <Pressable accessibilityRole="button" onPress={resend}>
              <Text style={styles.link}>{t.signIn.resend}</Text>
            </Pressable>
          ))}
        <Pressable accessibilityRole="button" onPress={submit} disabled={busy} style={[styles.button, busy && styles.busy]}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{t.signIn.submit}</Text>}
        </Pressable>
        <Pressable accessibilityRole="link" onPress={() => openWeb('forgot-password')}>
          <Text style={styles.link}>{t.signIn.forgot}</Text>
        </Pressable>
        <Pressable accessibilityRole="link" onPress={() => openWeb('sign-up')}>
          <Text style={styles.link}>{t.signIn.signUp}</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', gap: 8, padding: 24 },
  title: { fontSize: 32, fontWeight: '600' },
  tagline: { fontSize: 18, opacity: 0.7 },
  form: { marginTop: 32, gap: 8 },
  heading: { fontSize: 22, fontWeight: '600', marginBottom: 8 },
  label: { fontSize: 14, fontWeight: '500' },
  input: { borderWidth: 1, borderColor: '#d4d4d8', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  error: { color: '#dc2626', fontSize: 14 },
  note: { fontSize: 14, opacity: 0.8 },
  button: { marginTop: 8, backgroundColor: '#18181b', borderRadius: 6, paddingVertical: 12, alignItems: 'center' },
  busy: { opacity: 0.6 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '500' },
  link: { fontSize: 15, fontWeight: '500', textDecorationLine: 'underline', paddingVertical: 4 },
});
