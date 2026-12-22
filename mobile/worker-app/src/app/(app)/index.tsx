import { useState } from 'react';
import { formatDay } from '@/lib/calendar-dates';
import { ORLA_CLEARANCE } from '@/components/ChatLauncher';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import useSWR from 'swr';

import { useReworkOnBoard } from '@/hooks/use-room-board';
import { isHiddenRework } from '@/lib/rework-visibility';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';

import { POLL_INTERVAL_MS } from '@/constants/polling';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Badge, Button, Card, EmptyState, ScreenHeader, SectionHeader, StatTile } from '@/components/ui';
import { NotificationBell } from '@/components/NotificationBell';
import { assignmentStatusTone } from '@/lib/assignment-status-tone';
import { useAuthStore } from '@/stores/auth-store';
import { api } from '@/lib/api';
import { Spacing } from '@/constants/theme';
import { greetingKeyForHour, workerDisplayName } from '@/lib/greeting';
import type { WorkerAssignment } from '@/types/api';

/**
 * Home.
 *
 * Rebuilt on the shared UI primitives (`components/ui`) rather than inline
 * styles. The previous version hardcoded `#FFFFFF` card backgrounds and
 * `#38A169`/`#3182CE` status pills, so in dark mode every card was a white
 * slab and the shift text on it was unreadable.
 *
 * Also absorbs the Jobs tab: with the tab bar down to three, open jobs are a
 * section here with a link to the full list.
 */

function shiftWhen(shift: WorkerAssignment): string {
  // From the assignment, not work_request: the latter is null for
  // calendar-placed shifts, which is all of them in production, so this line
  // used to render " – " with the date missing entirely.
  const day = shift.day ?? shift.work_request?.shift_date;
  return [
    day ? formatDay(day as string) : null,
    shift.shift_start_time && shift.shift_end_time
      ? `${shift.shift_start_time} – ${shift.shift_end_time}`
      : null,
  ]
    .filter(Boolean)
    .join('  ·  ');
}

// APPLE-W1 (2026-12-20): Home asks for every upcoming shift, soonest first,
// so the "Upcoming" tile counts all of them; the list shows only the next few.
// Before, it showed whichever 20 were booked most recently, and today's shift
// (booked weeks earlier) was not among them.
const HOME_SHIFT_COUNT = 5;

export default function HomeScreen() {
  const { t } = useTranslation();
  const { user } = useAuthStore();
  const router = useRouter();

  const { data: stats, isLoading: statsLoading, isValidating: statsValidating, mutate: mutateStats } =
    useSWR(user ? `/analytics/myStats/${user.id}` : null, () => api.analytics.myStats(), { refreshInterval: POLL_INTERVAL_MS });

  const {
    data: assignments,
    isLoading: assignmentsLoading,
    isValidating: assignmentsValidating,
    mutate: mutateAssignments,
  } = useSWR(user ? `/assignments/list/${user.id}` : null, () => api.assignments.list({ upcoming: true, limit: 100 }), { refreshInterval: POLL_INTERVAL_MS });

  // Open jobs are listed here, not just linked to: the dashboard is where a
  // worker without shifts actually looks for work, and this section previously
  // showed only a sentence and a button.
  const { data: openJobs, isValidating: jobsValidating, mutate: mutateJobs } = useSWR(
    user ? `/work-requests/open/${user.id}` : null,
    () => api.workRequests.list({ status: 'OPEN', limit: 3 }),
    { refreshInterval: POLL_INTERVAL_MS }
  );

  const reworkOnBoard = useReworkOnBoard();
  const upcoming = Array.isArray(assignments)
    ? assignments.filter(
        (s) => ['CONFIRMED', 'IN_PROGRESS'].includes(s.status) && !isHiddenRework(s, reworkOnBoard)
      )
    : [];

  const loading = statsLoading || assignmentsLoading;
  // THE SPINNER MUST MEAN "YOU PULLED", NOT "A POLL RAN".
  //
  // `refreshing` was wired to SWR's `isValidating`, and these screens poll
  // every 5 seconds -- so the pull-to-refresh spinner appeared, on its own,
  // every 5 seconds. Reported as the home screen "automatically reloading or
  // refreshing after a few seconds", on both apps, and that is exactly what it
  // looked like.
  //
  // Background revalidation is meant to be INVISIBLE: SWR keeps showing the
  // last data and swaps it when the new data lands. Announcing it with the
  // manual-refresh control turns a quiet update into a UI that never settles.
  // Driven by an explicit user action now, so the two cannot be confused.
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([mutateStats(), mutateAssignments(), mutateJobs()]);
    } finally {
      setRefreshing(false);
    }
  };

  const name = workerDisplayName(user?.first_name);

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        >
          <ScreenHeader
            subtitle={t(greetingKeyForHour(new Date().getHours()))}
            title={name ? name : t('home.greetingNoName')}
            action={<NotificationBell />}
          />

          {loading ? (
            <ActivityIndicator style={styles.loader} />
          ) : (
            <>
              <SectionHeader title={t('profile.overview')} />
              <View style={styles.statsGrid}>
                <StatTile label={t('shifts.upcoming')} value={upcoming.length} tone="primary" />
                <StatTile label={t('status.completed')} value={stats?.completed_assignments ?? 0} />
              </View>
              <View style={styles.statsGrid}>
                <StatTile label={t('shifts.roomsCompleted')} value={stats?.rooms_completed ?? 0} />
                <StatTile
                  label={t('fields.rating')}
                  value={stats?.average_rating ? stats.average_rating.toFixed(1) : '—'}
                  tone={stats?.average_rating ? 'success' : 'neutral'}
                />
              </View>

              <SectionHeader
                title={t('shifts.upcomingTitle')}
                action={
                  upcoming.length > 0 ? (
                    <ThemedText
                      type="small"
                      themeColor="textSecondary"
                      onPress={() => router.push('/(app)/shifts')}
                    >
                      {t('home.viewAll')}
                    </ThemedText>
                  ) : null
                }
              />

              {upcoming.length === 0 ? (
                /* No action here: the Open Jobs section directly below is the
                   answer to "no upcoming shifts", and offered the same button
                   twice within one screen. */
                <EmptyState title={t('home.noUpcomingShifts')} body={t('home.noUpcomingShiftsBody')} />
              ) : (
                upcoming.slice(0, HOME_SHIFT_COUNT).map((shift, index) => (
                  <Animated.View entering={FadeInUp.delay(index * 80)} key={shift.id}>
                    <Pressable
                      onPress={() => router.push(`/shift/${shift.id}`)}
                      accessibilityRole="button"
                      style={({ pressed }) => [{ opacity: pressed ? 0.7 : 1 }]}
                    >
                    <Card style={styles.shiftCard}>
                      <View style={styles.shiftTop}>
                        <ThemedText type="smallBold" style={styles.shiftTitle}>
                          {shift.work_request?.position ?? t('common.shift')}
                        </ThemedText>
                        <Badge
                          label={shift.status.replace('_', ' ')}
                          tone={assignmentStatusTone(shift.status)}
                        />
                      </View>
                      {shift.hotel?.name ? (
                        <ThemedText type="small" themeColor="textSecondary">
                          {shift.hotel.name}
                        </ThemedText>
                      ) : null}
                      <ThemedText type="small" themeColor="textSecondary">
                        {shiftWhen(shift)}
                      </ThemedText>
                    </Card>
                    </Pressable>
                  </Animated.View>
                ))
              )}

              <SectionHeader title={t('home.openJobs')} />
              {Array.isArray(openJobs) && openJobs.length > 0 ? (
                openJobs.map((job) => (
                  <Pressable
                    key={job.id}
                    onPress={() => router.push(`/job/${job.id}`)}
                    accessibilityRole="button"
                    style={({ pressed }) => [{ opacity: pressed ? 0.7 : 1 }]}
                  >
                    <Card style={styles.shiftCard}>
                      <ThemedText type="smallBold">{job.position ?? t('common.shift')}</ThemedText>
                      {job.hotel?.name ? (
                        <ThemedText type="small" themeColor="textSecondary">
                          {job.hotel.name}
                        </ThemedText>
                      ) : null}
                      <ThemedText type="small" themeColor="textSecondary">
                        {job.shift_date ? formatDay(job.shift_date) : ''}
                      </ThemedText>
                    </Card>
                  </Pressable>
                ))
              ) : (
                <Card>
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('marketplace.noneOpen')}
                  </ThemedText>
                </Card>
              )}
              <Button
                label={t('home.browseJobs')}
                variant="secondary"
                onPress={() => router.push('/(app)/marketplace')}
              />
            </>
          )}
        </ScrollView>
      </SafeAreaView>
      {/* Outside SafeAreaView so it floats over the scrolling content rather
          than scrolling with it. Renders nothing when the backend does not
          serve the chatbot, which is production today. */}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1 },
  content: { paddingHorizontal: Spacing.three, paddingTop: Spacing.three, paddingBottom: ORLA_CLEARANCE, gap: Spacing.two },
  header: { gap: Spacing.half, marginBottom: Spacing.two },
  loader: { marginTop: Spacing.five },
  statsGrid: { flexDirection: 'row', gap: Spacing.two },
  shiftCard: { marginBottom: Spacing.two },
  shiftTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two },
  shiftTitle: { flex: 1 },
});
