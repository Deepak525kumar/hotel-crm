import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { router } from 'expo-router';
import useSWR from 'swr';

import {
  Badge,
  Card,
  EmptyState,
  Input,
  MaxContentWidth,
  Radius,
  ScreenHeader,
  SectionHeader,
  SkeletonList,
  Spacing,
  ThemedText,
  ThemedView,
  UserAvatar,
  api,
  scopeOf,
  useAuthStore,
  useTheme,
  type WorkerAssignment,
} from '@hotel-crm/mobile-shared';

import { BackLink } from '@/components/BackLink';
import { canChooseHotel } from '@/lib/hotel-filter';
import { ASSIGNMENT_STATUSES, assignmentStatusLabel, assignmentTone } from '@/lib/assignment-format';
import { checkedInAt, groupByHotel, shortDay } from '@/lib/assignment-groups';
import { useDebounced } from '@/lib/use-debounced';

/**
 * Assignments: who works where and when.
 *
 * 2026-12-14 redesign (owner: "not very good and functional … search tab …
 * card should look better … hotel wise options"). Before, search, hotel and
 * status were hidden in a filter sheet, and each row showed only the hotel
 * name -- never WHO the shift was for. Now:
 * - search is always on screen (worker, hotel or city; the server matches all
 *   three);
 * - hotels and statuses are one-tap chips; the hotel chips only appear for a
 *   caller who can choose (an RM or admin -- a hotel manager has one hotel);
 * - with every hotel shown, the list is grouped under a header per hotel;
 * - a card shows the worker, day, time, status, check-in time and rework.
 */
export default function Assignments() {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [hotelId, setHotelId] = useState<string | null>(null);
  const scope = scopeOf(useAuthStore((s) => s.user));
  const choosable = canChooseHotel(scope);
  // Debounced so a search does not fire a request per keystroke. Every round
  // trip here is on a hotel's mobile data.
  const q = useDebounced(search, 350);

  const { data: hotels } = useSWR(choosable ? 'crm/hotels' : null, () => api.crm.hotels());
  const { data, error, isLoading, mutate } = useSWR(['assignments', status, q, hotelId], () =>
    api.assignments.listFiltered({ status: status ?? undefined, q: q || undefined, hotelId: hotelId ?? undefined })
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
  // Grouping only when more than one hotel can appear: under a hotel filter,
  // or for a hotel manager, one header repeating the obvious is noise.
  const grouped = choosable && !hotelId ? groupByHotel(rows) : null;

  const chip = (key: string, label: string, active: boolean, onPress: () => void) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={label}
      onPress={onPress}
      style={[
        styles.chip,
        {
          backgroundColor: active ? theme.primary : theme.backgroundElement,
          borderColor: active ? theme.primary : theme.border,
        },
      ]}
    >
      <ThemedText type="small" style={{ color: active ? theme.onPrimary : theme.text }} numberOfLines={1}>
        {label}
      </ThemedText>
    </Pressable>
  );

  const card = (row: WorkerAssignment) => {
    const name = row.worker_name ?? '—';
    const when = [shortDay(row.day, i18n.language), row.shift_start_time ? `${row.shift_start_time}–${row.shift_end_time ?? ''}` : null]
      .filter(Boolean)
      .join(' · ');
    const inAt = checkedInAt(row, i18n.language);
    return (
      <Pressable
        key={row.id}
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${row.hotel?.name ?? ''}, ${when}`}
        onPress={() => router.push(`/assignment/${row.id}`)}
        style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}
      >
        <Card>
          <View style={styles.cardRow}>
            <UserAvatar userId={row.worker_id} name={name} size={40} />
            <View style={styles.cardText}>
              <ThemedText type="smallBold" numberOfLines={1}>
                {name}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                {grouped ? when : [row.hotel?.name, when].filter(Boolean).join(' · ')}
              </ThemedText>
              {inAt ? (
                <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                  {t('attendance.checkedInAt', { time: inAt })}
                </ThemedText>
              ) : null}
            </View>
            <View style={styles.badges}>
              <Badge label={assignmentStatusLabel(row.status, t)} tone={assignmentTone(row.status)} />
              {row.rework_of_assignment_id ? <Badge label={t('roomBoard.reworkNeeded')} tone="danger" /> : null}
            </View>
          </View>
        </Card>
      </Pressable>
    );
  };

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.safe}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />}
        >
          <BackLink />
          <ScreenHeader title={t('nav.assignments')} />

          <Input
            value={search}
            onChangeText={setSearch}
            placeholder={t('assignments.searchHint')}
            accessibilityLabel={t('common.search')}
          />

          {choosable && (hotels?.length ?? 0) > 1 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {chip('all-hotels', t('filters.allHotels'), hotelId === null, () => setHotelId(null))}
              {(hotels ?? []).map((h) => chip(`hotel-${h.id}`, h.name, hotelId === h.id, () => setHotelId(h.id)))}
            </ScrollView>
          ) : null}

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {chip('all-status', t('common.all'), status === null, () => setStatus(null))}
            {ASSIGNMENT_STATUSES.map((s) => chip(`status-${s}`, assignmentStatusLabel(s, t), status === s, () => setStatus(s)))}
          </ScrollView>

          {isLoading ? (
            <SkeletonList rows={6} />
          ) : error ? (
            <EmptyState title={t('common.loadFailed')} />
          ) : rows.length === 0 ? (
            <EmptyState title={t('assignments.noneFound')} />
          ) : grouped ? (
            grouped.map((g) => (
              <View key={g.hotelId || 'none'} style={styles.group}>
                <SectionHeader title={`${g.hotelName} · ${g.rows.length}`} />
                {g.rows.map(card)}
              </View>
            ))
          ) : (
            rows.map(card)
          )}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  safe: { flex: 1 },
  content: {
    padding: Spacing.three,
    gap: Spacing.two,
    maxWidth: MaxContentWidth,
    width: '100%',
    alignSelf: 'center',
  },
  chips: { gap: Spacing.two, paddingVertical: Spacing.one },
  chip: {
    borderWidth: 1,
    borderRadius: Radius.full,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    minHeight: 34,
    justifyContent: 'center',
  },
  group: { gap: Spacing.two },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  cardText: { flex: 1, minWidth: 0, gap: 2 },
  badges: { alignItems: 'flex-end', gap: Spacing.one },
});
