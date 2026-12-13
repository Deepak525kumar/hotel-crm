import { ActivityIndicator, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';

/**
 * The three room-board states that are not the board: loading, a failed
 * load, and "check in first". Before 2026-12-14 the last two showed the old
 * typed screen instead, which is what made the app appear to switch UIs
 * mid-shift (lib/board-mode.ts).
 */
export function BoardGate({ mode, onRetry }: { mode: 'loading' | 'failed' | 'checkin'; onRetry: () => unknown }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  if (mode === 'loading') {
    return (
      <ThemedView style={styles.center}>
        <ActivityIndicator color={theme.text} />
      </ThemedView>
    );
  }
  if (mode === 'failed') {
    return (
      <ThemedView style={styles.center}>
        <ThemedText style={styles.msg}>{t('common.loadFailed', 'Failed to load')}</ThemedText>
        <Button label={t('common.retry', 'Retry')} onPress={() => void onRetry()} />
      </ThemedView>
    );
  }
  return (
    <ThemedView style={styles.center}>
      <ThemedText style={styles.msg}>{t('roomBoard.checkInFirst')}</ThemedText>
      <Button label={t('roomBoard.goHome')} onPress={() => router.navigate('/(app)/shifts')} />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
  msg: { textAlign: 'center' },
});
