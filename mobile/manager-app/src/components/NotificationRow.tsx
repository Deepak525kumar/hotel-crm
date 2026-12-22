import { Pressable, StyleSheet, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useTranslation } from 'react-i18next';

import { Radius, Spacing, ThemedText, useTheme } from '@hotel-crm/mobile-shared';

import { notificationIcon } from '@/lib/notification-view';
import { formatDateTimeLabel } from '@hotel-crm/mobile-shared';

/**
 * One notification in the list (owner, 2026-12-14): an icon for what it is
 * about, the title bold with a dot while unread, two lines of the message,
 * and when it arrived. Tapping opens notification/[id]. Same design as the
 * worker and checker apps' list rows.
 */
export function NotificationRow({
  n,
  onPress,
}: {
  n: { title: string; message: string; type: string; read_at?: string | null; created_at: string };
  onPress: () => void;
}) {
  const theme = useTheme();
  const { i18n } = useTranslation();
  const unread = !n.read_at;
  const icon = notificationIcon(n.type);
  const when = formatDateTimeLabel(n.created_at, i18n.language);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${n.title}. ${n.message}`}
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
            {n.title}
          </ThemedText>
          {unread ? <View style={[styles.dot, { backgroundColor: theme.primary }]} /> : null}
        </View>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
          {n.message}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" style={styles.time}>
          {when}
        </ThemedText>
      </View>
      <ThemedText themeColor="textSecondary">›</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, borderRadius: Radius.md, padding: Spacing.three },
  iconWrap: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  flex: { flex: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  time: { fontSize: 11 },
});
