import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { NotificationBell } from '@/components/NotificationBell';
import { ATTENDANCE_TONE } from '@/components/ShiftAttendanceCard';
import { Badge, Card, EmptyState, ScreenHeader } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/lib/api';
import { calendarDateOf, calendarTimeOf, formatDay } from '@/lib/calendar-dates';
import { formatDuration } from '@/lib/attendance-format';
import { isPlaceholder, minutesOf, recordInstant, summarize } from '@/lib/attendance-view';
import { useAuthStore } from '@/stores/auth-store';
import type { AttendanceRecord } from '@/types/api';

/**
 * The checker's own attendance history.
 *
 * The web app has had an attendance view since Epic 3; mobile had the check-in
 * action but no way to look back at what was recorded, so a worker disputing a
 * shift's hours had nothing to point at.
 *
 * 2026-12-14 (owner: "cards that are empty with say expected … shift
 * details"): placeholder records written when a shift is planned are left
 * out (see isPlaceholder); a 30-day summary sits on top; each card names the
 * hotel and shows planned hours, in/out, worked time, lateness and whether a
 * manager has verified it -- fields the API sent all along.
 */
export default function AttendanceScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const { user } = useAuthStore();
  const [items, setItems] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      // Own records only -- GET /attendance is cross-hotel for a checker by
      // design (it backs the verification queue elsewhere in the app), so
      // this screen must scope to self explicitly. See listMine's own note.
      const res = await api.attendance.listMine(user.id, { per_page: 50 });
      setItems(Array.isArray(res) ? res : []);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const rows = useMemo(() => items.filter((a) => !isPlaceholder(a)), [items]);
  // Recomputed per load, not per render: "now" only matters to the day.
  const summary = useMemo(() => summarize(rows, new Date()), [rows]);

  const header = (
    <Card>
      <ThemedText type="small" themeColor="textSecondary">
        {t('attendance.summaryTitle')}
      </ThemedText>
      <View style={styles.stats}>
        <Stat label={t('attendance.summaryShifts')} value={String(summary.shifts)} />
        <Stat label={t('attendance.summaryHours')} value={formatDuration(summary.minutes)} />
        <Stat label={t('attendance.summaryLate')} value={String(summary.late)} warn={summary.late > 0} />
      </View>
    </Card>
  );

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <ScreenHeader title={t('nav.attendance')} action={<NotificationBell />} />

        {loading ? (
          <ActivityIndicator style={styles.loader} />
        ) : (
          <FlatList
            data={rows}
            keyExtractor={(i) => i.id}
            contentContainerStyle={styles.list}
            ListHeaderComponent={rows.length > 0 ? header : null}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  void load();
                }}
              />
            }
            ListEmptyComponent={<EmptyState title={t('attendance.noneFound')} />}
            renderItem={({ item }) => {
              const minutes = minutesOf(item);
              const when = recordInstant(item);
              const late = item.minutes_late ?? 0;
              return (
                // The record alone does not say which shift it belongs to;
                // the shift screen has the full detail, so the card links there.
                <Pressable
                  onPress={() => router.push(`/shift/${item.assignment_id}`)}
                  accessibilityRole="button"
                  accessibilityLabel={t('attendance.viewAssignment')}
                  style={({ pressed }) => [{ opacity: pressed ? 0.7 : 1 }]}
                >
                  <Card>
                    <View style={styles.row}>
                      <View style={styles.titleCol}>
                        <ThemedText type="smallBold" numberOfLines={1}>
                          {when ? formatDay(calendarDateOf(when)) : '—'}
                        </ThemedText>
                        {item.hotel?.name ? (
                          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                            {item.hotel.name}
                          </ThemedText>
                        ) : null}
                      </View>
                      <Badge label={t(`attendance.status${item.status}`, item.status)} tone={ATTENDANCE_TONE[item.status]} />
                    </View>
                    {item.expected_start && item.expected_end ? (
                      <ThemedText type="small" themeColor="textSecondary">
                        {t('attendance.planned', {
                          from: calendarTimeOf(item.expected_start),
                          to: calendarTimeOf(item.expected_end),
                        })}
                      </ThemedText>
                    ) : null}
                    <View style={styles.times}>
                      <ThemedText type="small">
                        {item.check_in_at ? calendarTimeOf(item.check_in_at) : '—'} –{' '}
                        {item.check_out_at ? calendarTimeOf(item.check_out_at) : t('attendance.stillCheckedIn')}
                      </ThemedText>
                      {minutes !== null ? (
                        <ThemedText type="small" themeColor="textSecondary">
                          {formatDuration(minutes)}
                        </ThemedText>
                      ) : null}
                    </View>
                    {late > 0 || item.is_verified ? (
                      <View style={styles.tags}>
                        {late > 0 ? <Badge label={t('attendance.lateBy', { count: late })} tone="warning" /> : null}
                        {item.is_verified ? (
                          <ThemedText type="small" style={{ color: theme.success }}>
                            ✓ {t('attendance.verified')}
                          </ThemedText>
                        ) : null}
                      </View>
                    ) : null}
                  </Card>
                </Pressable>
              );
            }}
          />
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  const theme = useTheme();
  return (
    <View style={styles.stat}>
      <ThemedText type="subtitle" style={warn ? { color: theme.warning } : undefined}>
        {value}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1, paddingHorizontal: Spacing.three, paddingTop: Spacing.three },
  loader: { marginTop: Spacing.five },
  list: { gap: Spacing.two, paddingBottom: Spacing.five },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two },
  titleCol: { flex: 1, minWidth: 0 },
  times: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.two },
  stats: { flexDirection: 'row', justifyContent: 'space-between', marginTop: Spacing.two },
  stat: { flex: 1, alignItems: 'center', gap: 2 },
});
