import { Alert, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { BackLink } from '@/components/BackLink';
import { ReworkPanel } from '@/components/ReworkPanel';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * Reached from the rework push notification, which carries the rework
 * assignment id. The content is ReworkPanel, the same one the room screen
 * shows for a room a checker sent back, so both entry points look alike.
 */
export default function ReworkScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const { id, notes } = useLocalSearchParams<{ id: string; notes?: string }>();
  const done = () =>
    Alert.alert(t('common.submitted'), t('quality.reworkDone', { when: '' }).trim(), [
      { text: t('common.ok'), onPress: () => (router.canGoBack() ? router.back() : router.replace('/')) },
    ]);
  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <BackLink />
        <ThemedText type="subtitle">{t('quality.reworkTitle')}</ThemedText>
        <ReworkPanel id={String(id)} notes={notes} onDone={done} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: Spacing.three, gap: Spacing.three },
});
