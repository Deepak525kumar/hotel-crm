import { useEffect } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useTranslation } from 'react-i18next';
import useSWR from 'swr';

import { BackLink } from '@/components/BackLink';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button, Card } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/lib/api';
import { notificationDetails, notificationIcon } from '@/lib/notification-view';
import { resolvePushTapRoute } from '@/lib/push-notifications';
import { useNotificationStore } from '@/stores/notification-store';
import { formatDateTimeLabel } from '@/lib/display-dates';

export const NOTIFICATIONS_KEY = '/notifications';

/**
 * One notification, opened (owner, 2026-12-14: notifications must open and
 * show everything they are about). The full message, when it arrived, the
 * facts its payload carries, and -- where there is something to go to --
 * an Open button using the same resolver as tapping the push.
 *
 * Read from the list: there is no GET /notifications/:id, and the list
 * screen has already loaded it (same SWR key). Marked read on open.
 */
export default function NotificationDetail() {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, isLoading, mutate } = useSWR(NOTIFICATIONS_KEY, () => api.notifications.list());
  const n = (Array.isArray(data) ? data : []).find((x) => x.id === String(id));

  // Keyed on id + read_at, not the object: a list revalidation hands back a
  // new object and would re-send the mark-read (review 2026-12-14).
  const nId = n?.id;
  const nRead = n?.read_at ?? null;
  useEffect(() => {
    if (!nId || nRead) return;
    void api.notifications
      .markAsRead(nId)
      .then(() => {
        void mutate();
        void useNotificationStore.getState().refresh();
      })
      .catch(() => undefined);
  }, [nId, nRead, mutate]);

  if (!n) {
    return (
      <ThemedView style={styles.container}>
        <SafeAreaView style={styles.safe}>
          <View style={styles.content}>
            <BackLink />
            {isLoading ? (
              <ActivityIndicator color={theme.text} />
            ) : (
              <ThemedText themeColor="textSecondary">{t('notifications.viewOneFailed')}</ThemedText>
            )}
          </View>
        </SafeAreaView>
      </ThemedView>
    );
  }

  const icon = notificationIcon(n.type);
  const rows = notificationDetails(n.data, n.message);
  const target = resolvePushTapRoute({ type: n.type, ...(n.data ?? {}) });
  const when = formatDateTimeLabel(n.created_at, i18n.language, { weekday: true });

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safe}>
        <ScrollView contentContainerStyle={styles.content}>
          <BackLink />
          <View style={styles.head}>
            <View style={[styles.iconWrap, { backgroundColor: theme.primarySubtle }]}>
              <SymbolView name={{ ...icon, web: icon.android } as never} tintColor={theme.primary} size={26} />
            </View>
            <View style={styles.flex}>
              <ThemedText type="subtitle">{n.title}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {when}
              </ThemedText>
            </View>
          </View>
          <Card>
            <ThemedText>{n.message}</ThemedText>
          </Card>
          {rows.length > 0 ? (
            <Card>
              <ThemedText type="smallBold">{t('notifications.details')}</ThemedText>
              {rows.map((r) => (
                <View key={r.label} style={[styles.row, { borderTopColor: theme.border }]}>
                  <ThemedText type="small" themeColor="textSecondary">
                    {t(r.label)}
                  </ThemedText>
                  <ThemedText type="small" style={styles.value}>
                    {r.value}
                  </ThemedText>
                </View>
              ))}
            </Card>
          ) : null}
          {target !== '/notifications' ? (
            <Button label={t('notifications.open')} onPress={() => router.push(target as never)} />
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safe: { flex: 1 },
  content: { padding: Spacing.three, gap: Spacing.three },
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  iconWrap: { width: 48, height: 48, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1, gap: 2 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.three,
    paddingTop: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  value: { flex: 1, textAlign: 'right', fontWeight: '600' },
});
