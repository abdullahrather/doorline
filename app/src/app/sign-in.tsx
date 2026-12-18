import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import {
  ActivityIndicator,
  Image,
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
import { fonts, themedStyles, useColors, widths } from '@/theme';

export default function SignIn() {
  const styles = useStyles();
  const colors = useColors();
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
      <View style={styles.brand}>
        <Image source={require('@/../assets/images/logo.png')} style={styles.logo} accessibilityIgnoresInvertColors />
        <Text style={styles.title}>Doorline</Text>
      </View>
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
          {busy ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.buttonText}>{t.signIn.submit}</Text>}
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

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    container: { flex: 1, justifyContent: 'center', gap: 8, padding: 24, width: '100%', maxWidth: widths.form, alignSelf: 'center' },
    brand: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    logo: { width: 48, height: 48 },
    title: { fontFamily: fonts.display, fontSize: 34, color: colors.text, letterSpacing: -0.5 },
    tagline: { fontFamily: fonts.text, fontSize: 18, color: colors.muted },
    form: { marginTop: 32, gap: 8 },
    heading: { fontFamily: fonts.display, fontSize: 24, color: colors.text, marginBottom: 8 },
    label: { fontFamily: fonts.textMedium, fontSize: 14, color: colors.text },
    input: {
      borderWidth: 1,
      borderColor: colors.input,
      borderRadius: 8,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontFamily: fonts.text,
      fontSize: 16,
      color: colors.text,
    },
    error: { fontFamily: fonts.text, color: colors.danger, fontSize: 14 },
    note: { fontFamily: fonts.text, fontSize: 14, color: colors.muted },
    button: { marginTop: 8, backgroundColor: colors.primary, borderRadius: 8, paddingVertical: 12, alignItems: 'center' },
    busy: { opacity: 0.6 },
    buttonText: { fontFamily: fonts.textMedium, color: colors.onPrimary, fontSize: 16 },
    link: { fontFamily: fonts.textMedium, fontSize: 15, color: colors.primary, textDecorationLine: 'underline', paddingVertical: 4 },
  }),
);
