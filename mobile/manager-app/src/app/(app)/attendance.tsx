import { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { router } from 'expo-router';
import useSWR from 'swr';

import {
  Badge,
  BottomSheet,
  BottomTabInset,
  Button,
  Elevation,
  EmptyState,
  FilterBar,
  Input,
  MaxContentWidth,
  Radius,
  ScreenHeader,
  SkeletonList,
  Spacing,
  ThemedText,
  ThemedView,
  api,
  scopeOf,
  useAuthStore,
  useTheme,
  type Attendance,
} from '@hotel-crm/mobile-shared';

import { FilterChip } from '@/components/FilterChip';
import { HotelPicker } from '@/components/HotelPicker';
import { hotelFilterFor } from '@/lib/hotel-filter';
import { formatMinutes } from '@/lib/room-plan';
import { todayInBerlin } from '@/lib/today';
import { useDebounced } from '@/lib/use-debounced';
import {
  attendanceSummary,
  attendanceTone,
  clockTime,
  groupByShiftDay,
  initialsOf,
  isStillCheckedIn,
  personName,
  rangeFor,
  type AttendanceRange,
} from '@/lib/attendance-format';

/** Statuses offered in the filter sheet. LATE and ABSENT are also summary tiles. */
const STATUSES = ['PRESENT', 'LATE', 'ABSENT', 'PARTIAL', 'EXCUSED'] as const;

/**
 * Attendance: who checked in and out, and the manager's verification queue.
 *
 * Reachable from More (2026-12-11). It had been hidden on 2026-09-23 and
 * left reachable only from two dashboard cards; the owner asked where a
 * manager sees check-ins and check-outs, and this is that place.
 *
 * Search, status, "unverified" and "still checked in" are all sent to the
 * SERVER: the endpoint pages (20 by default, 100 at most), and until that
 * change the screen silently showed the first 20 rows of the week and
 * filtered only those.
 *
 * REDESIGN (owner, 2026-12-17: "its UI is still not good, improve it"). The
 * old screen was a search box, two rows of chips and a filter bar stacked
 * above a flat list whose every row carried two badges, so the one thing a
 * manager opens it for -- who is here now, and what still needs verifying --
 * was the hardest thing to see. Now:
 *  - a segmented range control instead of three chips;
 *  - four summary tiles (on site, unverified, late, absent) that are also the
 *    quick filters, counted from the unfiltered range so the numbers do not
 *    collapse to "the filter you just tapped";
 *  - rows grouped under their shift day, as cards with initials, the hotel,
 *    in -> out times, a live "on site" mark, and verification as one quiet
 *    line instead of a second badge;
 *  - the rarer statuses and the hotel moved into the filter sheet.
 *
 * Rows are dated by `day` (the shift's day). They used to be dated by
 * expected_start, which calendar shifts never have -- the same gap that made
 * this list empty on 2026-12-17 (backend attendance list fix, same day).
 */
const PAGE = 100;

type QuickFilter = 'onSite' | 'unverified' | 'LATE' | 'ABSENT';

export default function AttendanceScreen() {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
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
  const today = todayInBerlin();

  const span = useMemo(() => rangeFor(range, today), [range, today]);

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

  // The tiles count the whole range (hotel and search still apply), so a
  // tapped tile keeps showing the other three numbers. With no quick filter
  // active this is the same key as the list above, so SWR serves it from
  // cache instead of a second request.
  const anyQuick = status !== null || unverifiedOnly || stillInOnly;
  const { data: baseData, mutate: mutateBase } = useSWR(
    ['attendance', span.from, span.to, null, hotel, false, q, false],
    () =>
      api.attendance.listTeam({ from: span.from, to: span.to, hotelId: hotel, q: q || undefined, perPage: PAGE })
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([mutate(), anyQuick ? mutateBase() : undefined]);
    } finally {
      setRefreshing(false);
    }
  }, [mutate, mutateBase, anyQuick]);

  const rows = useMemo(() => data ?? [], [data]);
  const summary = useMemo(() => attendanceSummary((anyQuick ? baseData : data) ?? []), [anyQuick, baseData, data]);
  const groups = useMemo(() => groupByShiftDay(rows), [rows]);

  const quickActive = (f: QuickFilter) =>
    f === 'onSite' ? stillInOnly : f === 'unverified' ? unverifiedOnly : status === f;
  const toggleQuick = (f: QuickFilter) => {
    if (f === 'onSite') setStillInOnly((v) => !v);
    else if (f === 'unverified') setUnverifiedOnly((v) => !v);
    else setStatus((cur) => (cur === f ? null : f));
  };

  const ranges: { value: AttendanceRange; label: string }[] = [
    { value: 'today', label: t('common.today') },
    { value: 'week', label: t('attendance.last7Days') },
    { value: 'month', label: t('common.thisMonth') },
  ];

  const tiles: { key: QuickFilter; label: string; value: number; tone: 'success' | 'warning' | 'danger' | 'primary' }[] = [
    { key: 'onSite', label: t('attendance.stillCheckedIn'), value: summary.onSite, tone: 'success' },
    { key: 'unverified', label: t('status.unverified'), value: summary.unverified, tone: 'primary' },
    { key: 'LATE', label: t('status.late'), value: summary.late, tone: 'warning' },
    { key: 'ABSENT', label: t('status.absent'), value: summary.absent, tone: 'danger' },
  ];
  const toneColor = { success: theme.success, warning: theme.warning, danger: theme.danger, primary: theme.primary };
  const toneSubtle = {
    success: theme.successSubtle,
    warning: theme.warningSubtle,
    danger: theme.dangerSubtle,
    primary: theme.primarySubtle,
  };

  const dayLabel = (day: string) => {
    if (day === today) return t('common.today');
    const d = new Date(`${day}T12:00:00Z`);
    return d.toLocaleDateString(i18n.language, { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
  };

  const sheetFilterCount = (hotel ? 1 : 0) + (status && status !== 'LATE' && status !== 'ABSENT' ? 1 : 0);

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />}
        >
          <ScreenHeader title={t('nav.attendance')} />

          <View
            style={[styles.segment, { backgroundColor: theme.backgroundSelected }]}
            accessibilityRole="tablist"
          >
            {ranges.map((r) => {
              const on = range === r.value;
              return (
                <Pressable
                  key={r.value}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  onPress={() => setRange(r.value)}
                  style={[styles.segmentItem, on && [styles.segmentOn, { backgroundColor: theme.backgroundElement }]]}
                >
                  <ThemedText type={on ? 'smallBold' : 'small'} themeColor={on ? 'text' : 'textSecondary'}>
                    {r.label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.tiles}>
            {tiles.map((tile) => {
              const on = quickActive(tile.key);
              return (
                <Pressable
                  key={tile.key}
                  testID={`tile-${tile.key}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${tile.label}: ${tile.value}`}
                  onPress={() => toggleQuick(tile.key)}
                  style={[
                    styles.tile,
                    {
                      backgroundColor: on ? toneSubtle[tile.tone] : theme.backgroundElement,
                      borderColor: on ? toneColor[tile.tone] : theme.border,
                    },
                  ]}
                >
                  <ThemedText style={[styles.tileValue, { color: toneColor[tile.tone] }]}>{tile.value}</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
                    {tile.label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>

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
          <FilterBar activeCount={sheetFilterCount} onPress={() => setFiltersOpen(true)} />

          {isLoading ? (
            <SkeletonList rows={6} />
          ) : error ? (
            <EmptyState title={t('attendance.loadFailed')} />
          ) : rows.length === 0 ? (
            <EmptyState title={t('attendance.noneFound')} />
          ) : (
            groups.map((g) => (
              <View key={g.day} style={styles.group}>
                <View style={styles.groupHeader}>
                  <ThemedText type="smallBold" themeColor="textSecondary">
                    {g.day ? dayLabel(g.day) : '—'}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {g.rows.length}
                  </ThemedText>
                </View>
                {g.rows.map((row) => (
                  <AttendanceCard key={row.id} row={row} />
                ))}
              </View>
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
                disabled={!hotel && !status}
                style={styles.sheetAction}
                onPress={() => {
                  setHotelId(null);
                  setStatus(null);
                }}
              />
              <Button label={t('common.done')} style={styles.sheetAction} onPress={() => setFiltersOpen(false)} />
            </View>
          }
        >
          <View style={styles.sheetChips}>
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
          </View>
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

function AttendanceCard({ row }: { row: Attendance }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const name = personName(row);
  const onSite = isStillCheckedIn(row);
  const earned = (row.rooms_finished ?? 0) > 0 && row.earned_minutes !== undefined;

  return (
    <Pressable
      testID={`attendance-${row.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${t(`attendance.status${row.status}`)}`}
      onPress={() => router.push(`/attendance/${row.id}`)}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: theme.backgroundElement, borderColor: theme.border, opacity: pressed ? 0.85 : 1 },
      ]}
    >
      <View style={[styles.avatar, { backgroundColor: theme.primarySubtle }]}>
        <ThemedText type="smallBold" style={{ color: theme.primary }}>
          {initialsOf(name)}
        </ThemedText>
      </View>

      <View style={styles.cardBody}>
        <View style={styles.cardTop}>
          <ThemedText numberOfLines={1} style={styles.cardName}>
            {name}
          </ThemedText>
          <Badge label={t(`attendance.status${row.status}`)} tone={attendanceTone(row.status)} />
        </View>

        {row.hotel?.name ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {row.hotel.name}
          </ThemedText>
        ) : null}

        <View style={styles.timeRow}>
          {onSite ? <View testID="on-site-dot" style={[styles.dot, { backgroundColor: theme.success }]} /> : null}
          <ThemedText type="small">
            {t('attendance.inOutTimes', { in: clockTime(row.check_in_at), out: clockTime(row.check_out_at) })}
          </ThemedText>
        </View>

        {earned ? (
          <ThemedText type="small" themeColor="textSecondary">
            {/* Earned time beside clock time (owner, 2026-12-15). */}
            {t('roomPlan.earnedLine', { time: formatMinutes(row.earned_minutes ?? 0), count: row.rooms_finished })}
          </ThemedText>
        ) : null}

        <ThemedText type="small" style={{ color: row.is_verified ? theme.success : theme.warning }}>
          {row.is_verified ? `✓ ${t('status.verified')}` : t('status.unverified')}
        </ThemedText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  safe: { flex: 1 },
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    paddingBottom: BottomTabInset,
    maxWidth: MaxContentWidth,
    width: '100%',
    alignSelf: 'center',
  },
  segment: { flexDirection: 'row', borderRadius: Radius.md, padding: Spacing.half },
  segmentItem: { flex: 1, alignItems: 'center', paddingVertical: Spacing.two, borderRadius: Radius.sm },
  segmentOn: { ...Elevation.sm },
  tiles: { flexDirection: 'row', gap: Spacing.two },
  tile: {
    flex: 1,
    borderWidth: 1,
    borderRadius: Radius.lg,
    paddingVertical: Spacing.two + Spacing.one,
    paddingHorizontal: Spacing.two,
    gap: Spacing.half,
    minHeight: 76,
  },
  tileValue: { fontSize: 24, lineHeight: 28, fontWeight: '700' },
  group: { gap: Spacing.two },
  groupHeader: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: Spacing.one },
  card: {
    flexDirection: 'row',
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: Radius.lg,
    borderWidth: 1,
    ...Elevation.sm,
  },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  cardBody: { flex: 1, minWidth: 0, gap: Spacing.half + Spacing.one },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  cardName: { flex: 1, minWidth: 0, fontWeight: '600' },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  dot: { width: 8, height: 8, borderRadius: 4 },
  sheetChips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, marginBottom: Spacing.three },
  sheetActions: { flexDirection: 'row', gap: Spacing.two },
  sheetAction: { flex: 1 },
});
