import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import useSWR from 'swr';

import {
  Card,
  EmptyState,
  MaxContentWidth,
  RatingTierBadge,
  ScreenHeader,
  SkeletonList,
  Spacing,
  ThemedText,
  ThemedView,
  api,
  scopeOf,
  useAuthStore,
} from '@hotel-crm/mobile-shared';

import { BackLink } from '@/components/BackLink';
import { LAUNCHER_CLEARANCE } from '@/components/ChatLauncher';
import { HotelPicker } from '@/components/HotelPicker';
import { canChooseHotel, hotelFilterFor } from '@/lib/hotel-filter';
import { ScopeNote } from '@/components/ScopeNote';
import { score } from '@/lib/format-metrics';

/**
 * The full ranking, scoped server-side.
 *
 * `/analytics/leaderboard`, behind `analytics:read` -- NOT `/quality/
 * leaderboard`, which is a different response shape behind a different token.
 * A manager holds analytics:read and never quality:write.
 *
 * An RM or admin narrows it with HotelPicker, which hits
 * /analytics/leaderboard/by-hotel/:id; the server re-checks that hotel
 * against the caller's scope and answers 403 outside it. A hotel manager gets
 * no picker -- the unfiltered call is already scoped to their one hotel.
 */
export default function Leaderboard() {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const scope = scopeOf(user);
  const [refreshing, setRefreshing] = useState(false);
  const [hotelId, setHotelId] = useState<string | null>(null);

  const { data, error, isLoading, mutate } = useSWR(['analytics/leaderboard', hotelId], () =>
    api.analytics.leaderboard(hotelFilterFor(hotelId))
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

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.safe}>
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />
          }
        >
          <BackLink />
          <ScreenHeader
            title={t('nav.leaderboard')}
            subtitle={t('leaderboard.topPerformers')}
          />
          {canChooseHotel(scope) ? (
            <HotelPicker scope={scope} value={hotelId} onChange={setHotelId} />
          ) : (
            <ScopeNote scope={scope} />
          )}

          {isLoading ? (
            <SkeletonList rows={8} />
          ) : error ? (
            <EmptyState title={t('analytics.leaderboardLoadFailed')} />
          ) : rows.length === 0 ? (
            <EmptyState
              title={t('analytics.noRankedWorkers')}
              body={t('analytics.noRankedWorkersDescription')}
            />
          ) : (
            <Card>
              {rows.map((row) => (
                <View key={row.worker_id} style={styles.row}>
                  <ThemedText type="smallBold" style={styles.position}>
                    {row.position}
                  </ThemedText>
                  <View style={styles.body}>
                    <ThemedText type="smallBold" numberOfLines={1}>
                      {row.name}
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                      {t('analytics.completedShifts')}: {row.completed_tasks}/{row.total_tasks} ·{' '}
                      {t('analytics.avgRating')}: {score(row.average_rating)}
                    </ThemedText>
                  </View>
                  {/* Shared with the other two apps so a tier never renders a
                      different colour here than it does to the worker. */}
                  {row.rating_tier ? <RatingTierBadge tier={row.rating_tier} /> : null}
                </View>
              ))}
            </Card>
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
    gap: Spacing.three,
    // Audit MA-8 / RM-A13 (2026-12-20): row 8 of the ranking sat under the
    // floating Orla button; reserve the same space the room board reserves.
    paddingBottom: LAUNCHER_CLEARANCE,
    maxWidth: MaxContentWidth,
    width: '100%',
    alignSelf: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.two,
  },
  position: { width: 24 },
  body: { flex: 1, flexShrink: 1, minWidth: 0, gap: 2 },
});
