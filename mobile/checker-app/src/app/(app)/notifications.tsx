import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useTranslation } from 'react-i18next';
import useSWR from 'swr';

import { NOTIFICATIONS_KEY } from '@/app/notification/[id]';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { ORLA_CLEARANCE } from '@/components/ChatLauncher';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/lib/api';
import { notificationIcon } from '@/lib/notification-view';
import { useNotificationStore } from '@/stores/notification-store';
import type { Notification } from '@/types/api';
import { formatDateTimeLabel } from '@/lib/display-dates';

/**
 * The notifications list. Every row opens the notification
 * (notification/[id]) -- owner, 2026-12-14: tapping used to mark a row read
 * and, for most types, do nothing else, so a notification was a sentence
 * with nothing behind it. Rows carry an icon for what they are about, and
 * unread rows read bold with a dot.
 */
function Row({ item, onPress }: { item: Notification; onPress: () => void }) {
  const theme = useTheme();
  const { i18n } = useTranslation();
  const unread = !item.read_at;
  const icon = notificationIcon(item.type);
  const when = formatDateTimeLabel(item.created_at, i18n.language);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${item.title}. ${item.message}`}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: unread ? theme.primarySubtle : theme.backgroundElement, opacity: pressed ? 0.8 : 1 },
      ]}
    >
      <View style={[styles.iconWrap, { backgroundColor: theme.background }]}>
        <SymbolView name={{ ...icon, web: icon.android } as never} tintColor={theme.primary} size={22} />
      </View>
      <View style={styles.body}>
        <View style={styles.titleRow}>
          <ThemedText type={unread ? 'smallBold' : 'small'} numberOfLines={1} style={styles.flex}>
            {item.title}
          </ThemedText>
          {unread ? <View style={[styles.dot, { backgroundColor: theme.primary }]} /> : null}
        </View>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
          {item.message}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" style={styles.time}>
          {when}
        </ThemedText>
      </View>
      <ThemedText themeColor="textSecondary">›</ThemedText>
    </Pressable>
  );
}

export default function NotificationsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const { data, isLoading, error, mutate } = useSWR(NOTIFICATIONS_KEY, () => api.notifications.list());
  const [refreshing, setRefreshing] = useState(false);
  const [marking, setMarking] = useState(false);
  const items = Array.isArray(data) ? data : [];
  const unread = items.filter((n) => !n.read_at);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await mutate();
    } finally {
      setRefreshing(false);
    }
  };

  // There is no mark-all endpoint; one call per unread row, settled so a
  // single failure does not hide the rest.
  const markAll = async () => {
    setMarking(true);
    try {
      await Promise.allSettled(unread.map((n) => api.notifications.markAsRead(n.id)));
      await mutate();
      void useNotificationStore.getState().refresh();
    } finally {
      setMarking(false);
    }
  };

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safe}>
        <View style={styles.header}>
          <ThemedText type="subtitle">{t('notifications.title')}</ThemedText>
          {unread.length > 0 ? (
            <Pressable onPress={() => void markAll()} disabled={marking} accessibilityRole="button" hitSlop={8}>
              <ThemedText type="small" style={{ color: theme.primary, opacity: marking ? 0.5 : 1 }}>
                {t('notifications.markAllRead')}
              </ThemedText>
            </Pressable>
          ) : null}
        </View>
        {isLoading ? (
          <ActivityIndicator style={styles.loader} color={theme.text} />
        ) : (
          <FlatList
            data={items}
            keyExtractor={(i) => i.id}
            renderItem={({ item }) => <Row item={item} onPress={() => router.push(`/notification/${item.id}` as never)} />}
            ListEmptyComponent={
              <View style={[styles.empty, { backgroundColor: theme.backgroundElement }]}>
                <SymbolView name={{ ios: 'bell.slash', android: 'notifications_off', web: 'notifications_off' } as never} tintColor={theme.textSecondary} size={32} />
                <ThemedText type="small" themeColor="textSecondary">
                  {error ? t('notifications.loadFailed') : t('notifications.allCaughtUp')}
                </ThemedText>
              </View>
            }
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
            contentContainerStyle={[styles.list, { paddingBottom: ORLA_CLEARANCE }]}
            showsVerticalScrollIndicator={false}
          />
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safe: { flex: 1, paddingHorizontal: Spacing.three, paddingTop: Spacing.three },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: Spacing.three },
  loader: { marginTop: Spacing.six },
  list: { gap: Spacing.two, paddingBottom: Spacing.six },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, borderRadius: Radius.md, padding: Spacing.three },
  iconWrap: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  flex: { flex: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  time: { fontSize: 11 },
  empty: { borderRadius: Radius.md, padding: Spacing.five, alignItems: 'center', gap: Spacing.two, marginTop: Spacing.four },
});
