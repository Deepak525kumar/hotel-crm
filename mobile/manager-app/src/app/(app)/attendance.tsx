import { useCallback, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { formatMinutes } from '@/lib/room-plan';
import { router } from 'expo-router';
import useSWR from 'swr';

import {
  Badge,
  BottomSheet,
  BottomTabInset,
  Button,
  DataRow,
  EmptyState,
  FilterBar,
  Input,
  MaxContentWidth,
  ScreenHeader,
  SkeletonList,
  Spacing,
  ThemedView,
  api,
  scopeOf,
  useAuthStore,
} from '@hotel-crm/mobile-shared';

import { FilterChip } from '@/components/FilterChip';
import { HotelPicker } from '@/components/HotelPicker';
import { hotelFilterFor } from '@/lib/hotel-filter';
import { todayInBerlin } from '@/lib/today';
import { useDebounced } from '@/lib/use-debounced';
import {
  attendanceTone,
  clockTime,
  personName,
  rangeFor,
  type AttendanceRange,
} from '@/lib/attendance-format';

const STATUSES = ['PRESENT', 'LATE', 'ABSENT', 'PARTIAL', 'EXCUSED'] as const;

/**
 * Attendance: who checked in and out, and the manager's verification queue.
 *
 * Reachable from More (2026-12-11). It had been hidden on 2026-09-23 and
 * left reachable only from two dashboard cards; the owner asked where a
 * manager sees check-ins and check-outs, and this is that place.
 *
 * Search, status, "unverified" and "still checked in" are all sent to the
 * SERVER: the endpoint pages (20 by default, 100 at most), and until this
 * change the screen silently showed the first 20 rows of the week and
 * filtered only those.
 */
const PAGE = 100;

export default function AttendanceScreen() {
  const { t } = useTranslation();
  const [refreshing, setRefreshing] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim(), 300);
  const [range, setRange] = useState<AttendanceRange>('week');
  const [status, setStatus] = useState<string | null>(null);
  const [unverifiedOnly, setUnverifiedOnly] = useState(false);
  const [stillInOnly, setStillInOnly] = useState(false);
  const [hotelId, setHotelId] = useState<string | null>(null);
  const scope = scopeOf(useAuthStore((s) => s.user));
  const hotel = hotelFilterFor(hotelId);

  const span = useMemo(() => rangeFor(range, todayInBerlin()), [range]);

  const { data, error, isLoading, mutate } = useSWR(
    ['attendance', span.from, span.to, status, hotel, unverifiedOnly, q, stillInOnly],
    () =>
      api.attendance.listTeam({
        from: span.from,
        to: span.to,
        status: status ?? undefined,
        hotelId: hotel,
        isVerified: unverifiedOnly ? false : undefined,
        q: q || undefined,
        open: stillInOnly || undefined,
        perPage: PAGE,
      })
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await mutate();
    } finally {
      setRefreshing(false);
    }
  }, [mutate]);

  const rows = data ?? [];

  const ranges: { value: AttendanceRange; label: string }[] = [
    { value: 'today', label: t('common.today') },
    { value: 'week', label: t('attendance.last7Days') },
    { value: 'month', label: t('common.thisMonth') },
  ];

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />
          }
        >
          <ScreenHeader title={t('nav.attendance')} />
          <Input
            value={search}
            onChangeText={setSearch}
            placeholder={t('attendance.searchPlaceholder')}
            accessibilityLabel={t('common.search')}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            clearButtonMode="while-editing"
          />

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {ranges.map((r) => (
              <FilterChip
                key={r.value}
                label={r.label}
                selected={range === r.value}
                onPress={() => setRange(r.value)}
              />
            ))}
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            <FilterChip
              label={t('attendance.stillCheckedIn')}
              selected={stillInOnly}
              onPress={() => setStillInOnly((v) => !v)}
            />
            <FilterChip
              label={t('status.unverified')}
              selected={unverifiedOnly}
              onPress={() => setUnverifiedOnly((v) => !v)}
            />
            {STATUSES.map((s) => (
              <FilterChip
                key={s}
                label={t(`attendance.status${s}`)}
                selected={status === s}
                // Tapping the selected status again clears it: a way back to
                // "every status" without a separate All tag.
                onPress={() => setStatus((cur) => (cur === s ? null : s))}
              />
            ))}
          </ScrollView>
          <FilterBar activeCount={hotel ? 1 : 0} onPress={() => setFiltersOpen(true)} />

          {isLoading ? (
            <SkeletonList rows={6} />
          ) : error ? (
            <EmptyState title={t('attendance.loadFailed')} />
          ) : rows.length === 0 ? (
            <EmptyState title={t('attendance.noneFound')} />
          ) : (
            rows.map((row) => (
              <DataRow
                key={row.id}
                title={personName(row)}
                subtitle={[row.hotel?.name ?? row.hotel_id, (row.expected_start ?? row.check_in_at ?? '').slice(0, 10)]
                  .filter(Boolean)
                  .join(' · ')}
                meta={
                  t('attendance.inOutTimes', { in: clockTime(row.check_in_at), out: clockTime(row.check_out_at) }) +
                  // Earned time beside clock time (owner, 2026-12-15).
                  (row.earned_minutes !== undefined && (row.rooms_finished ?? 0) > 0
                    ? ` · ${t('roomPlan.earnedLine', { time: formatMinutes(row.earned_minutes), count: row.rooms_finished })}`
                    : '')
                }
                trailing={
                  <View style={styles.trailing}>
                    <Badge
                      label={t(`attendance.status${row.status}`)}
                      tone={attendanceTone(row.status)}
                    />
                    {row.is_verified ? (
                      <Badge label={t('status.verified')} tone="success" />
                    ) : (
                      <Badge label={t('status.unverified')} tone="warning" />
                    )}
                  </View>
                }
                onPress={() => router.push(`/attendance/${row.id}`)}
              />
            ))
          )}
        </ScrollView>

        <BottomSheet
          visible={filtersOpen}
          onClose={() => setFiltersOpen(false)}
          title={t('common.filter')}
          footer={
            /* A way BACK to "no filters" -- see requests.tsx's note. */
            <View style={styles.sheetActions}>
              <Button
                label={t('common.reset')}
                variant="ghost"
                disabled={!hotel}
                style={styles.sheetAction}
                onPress={() => setHotelId(null)}
              />
              <Button
                label={t('common.done')}
                style={styles.sheetAction}
                onPress={() => setFiltersOpen(false)}
              />
            </View>
          }
        >
          <HotelPicker
            scope={scope}
            value={hotelId}
            onChange={setHotelId}
            label={t('fields.hotel')}
            allLabel={t('filters.allHotels')}
          />
        </BottomSheet>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  sheetActions: { flexDirection: 'row', gap: Spacing.two },
  sheetAction: { flex: 1 },
  root: { flex: 1 },
  safe: { flex: 1 },
  content: {
    padding: Spacing.three,
    gap: Spacing.two,
    paddingBottom: BottomTabInset,
    maxWidth: MaxContentWidth,
    width: '100%',
    alignSelf: 'center',
  },
  trailing: { gap: Spacing.one, alignItems: 'flex-end' },
  chips: { flexDirection: 'row', gap: Spacing.two },
});
