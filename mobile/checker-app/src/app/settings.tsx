import { Alert, Linking, Pressable, StyleSheet, ScrollView } from 'react-native';
import { useRef, useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BackLink } from '@/components/BackLink';
import { ORLA_CLEARANCE } from '@/components/ChatLauncher';
import { LanguagePicker } from '@/components/LanguagePicker';
import { ThemePicker } from '@/components/ThemePicker';
import { api } from '@/lib/api';
import { translateApiError } from '@/lib/api-error-i18n';
import { useTheme } from '@/hooks/use-theme';
import { useAuthStore } from '@/stores/auth-store';
import { Spacing } from '@/constants/theme';
import { PRIVACY_URL } from '@/constants/app-config';

/**
 * Settings.
 *
 * A stack route reached from the profile header, deliberately NOT a bottom tab:
 * the tab bar is for things a worker touches during a shift, and settings is
 * not one of them. Adding a fifth tab would also push the tab labels tighter on
 * a small phone for a screen visited about once.
 *
 * Groups the two preferences that were previously either buried or missing:
 * language (which used to sit at the bottom of the profile screen, below the
 * fold on a small phone) and appearance (which did not exist on mobile at all,
 * while the web app has always had a theme toggle).
 */
export default function SettingsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const email = useAuthStore((s) => s.user?.email);
  const [sending, setSending] = useState(false);
  const router = useRouter();
  const logout = useAuthStore((s) => s.logout);
  const [deleting, setDeleting] = useState(false);
  // A ref, not just state: an Alert button's onPress keeps the closure from the
  // render that opened the dialog, so a second tap on the confirm button can
  // run before `deleting` re-renders as true. The ref is read synchronously.
  const deletingRef = useRef(false);

  // A3 / App Store 5.1.1(v), owner D2+D21, 2026-12-23: account deletion must be
  // startable from inside the app. The server deactivates the account and revokes
  // every session when the request is filed, so on success the local sign-out
  // only clears this device, and its own server revoke failing is harmless. On
  // failure we stay signed in: the server may not have filed anything.
  const confirmDeleteAccount = async () => {
    if (deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(true);
    try {
      await api.users.requestDeletion();
      Alert.alert(t('settings.deleteAccountDone'));
      await logout();
      router.replace('/(auth)/login');
    } catch (error) {
      Alert.alert(translateApiError(error, t, 'settings.deleteAccountFailed'));
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  };

  const deleteAccount = () => {
    if (deletingRef.current) return;
    Alert.alert(t('settings.deleteAccountTitle'), t('settings.deleteAccountBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('settings.deleteAccount'), style: 'destructive', onPress: () => void confirmDeleteAccount() },
    ]);
  };

  // Emails a reset link rather than changing the password in place: there is no
  // authenticated change-password endpoint, and the emailed token is what
  // proves control of the address. Signed in, the app had no route to this at
  // all.
  const resetPassword = () => {
    if (!email || sending) return;
    Alert.alert(t('settings.resetPassword'), t('settings.resetPasswordBody', { email }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.send'),
        onPress: async () => {
          setSending(true);
          try {
            await api.auth.requestPasswordReset(email);
            Alert.alert(t('settings.resetPasswordSent'));
          } catch (error) {
            Alert.alert(translateApiError(error, t, 'settings.resetPasswordFailed'));
          } finally {
            setSending(false);
          }
        },
      },
    ]);
  };

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        {/* The root Stack sets headerShown: false, so every screen supplies its
            own back affordance — BackLink is the shared one, and it flips the
            arrow for RTL locales. */}
        <BackLink />
        <ThemedText type="subtitle" style={styles.header}>
          {t('settings.title', 'Settings')}
        </ThemedText>
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: ORLA_CLEARANCE }]} showsVerticalScrollIndicator={false}>
          <ThemePicker />
          <ThemedView style={styles.separator} />
          <LanguagePicker />
          <ThemedView style={styles.separator} />
          <Pressable
            onPress={resetPassword}
            disabled={!email || sending}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.resetRow,
              { borderColor: theme.backgroundSelected, opacity: pressed || sending ? 0.6 : 1 },
            ]}
          >
            <ThemedText type="smallBold">{t('settings.resetPassword')}</ThemedText>
          </Pressable>
          <ThemedView style={styles.separator} />
          {/* The public privacy policy (A2, owner D1, 2026-12-23). */}
          <Pressable
            onPress={() => void Linking.openURL(PRIVACY_URL)}
            accessibilityRole="link"
            style={({ pressed }) => [
              styles.resetRow,
              { borderColor: theme.backgroundSelected, opacity: pressed ? 0.6 : 1 },
            ]}
          >
            <ThemedText type="smallBold">{t('settings.privacyPolicy')}</ThemedText>
          </Pressable>
          <ThemedView style={styles.separator} />
          <Pressable
            onPress={deleteAccount}
            disabled={deleting}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.resetRow,
              { borderColor: theme.danger, opacity: pressed || deleting ? 0.6 : 1 },
            ]}
          >
            <ThemedText type="smallBold" style={{ color: theme.danger }}>
              {t('settings.deleteAccount')}
            </ThemedText>
          </Pressable>
          <ThemedText type="small" themeColor="textSecondary" style={styles.footer}>
            {t('settings.storedOnDevice', 'These preferences are saved on this device. Your language also syncs to your account.')}
          </ThemedText>
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1 },
  header: { paddingHorizontal: Spacing.three, marginBottom: Spacing.two },
  content: { padding: Spacing.three, paddingBottom: Spacing.five },
  separator: { height: Spacing.four },
  resetRow: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Spacing.two,
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
  },
  footer: { marginTop: Spacing.three },
});
