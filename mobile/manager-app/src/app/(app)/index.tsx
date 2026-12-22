import { NotificationBell } from '@/components/NotificationBell';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { router } from 'expo-router';
import useSWR from 'swr';

import {
  ApiError,
  BottomTabInset,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  MaxContentWidth,
  ScreenHeader,
  SectionHeader,
  SkeletonList,
  Spacing,
  ThemedText,
  ThemedView,
  api,
  scopeOf,
  useAuthStore,
  useTheme,
  type User,
  type WorkerAssignment,
} from '@hotel-crm/mobile-shared';

import { ActionCard } from '@/components/ActionCard';
import { DayShape } from '@/components/DayShape';
import { LAUNCHER_CLEARANCE } from '@/components/ChatLauncher';
import { HotelPicker } from '@/components/HotelPicker';
import { ScopeNote } from '@/components/ScopeNote';
import { HotelDayList, type RowActions } from '@/components/home/HotelDayList';
import { WeekStrip } from '@/components/home/WeekStrip';
import { addDays } from '@/lib/agenda';
import {
  ACTION_TOKENS,
  CALENDAR_ROUTE,
  RAISE_JOB_ROUTE,
  WEEK_DAYS,
  absenceNames,
  buildHotelDays,
  buildWeekStrip,
  canAct,
  nowHHmmInBerlin,
  placeWorkerParams,
  raiseJobParams,
  upcomingOpenJobRequests,
  weekKeys,
} from '@/lib/dashboard';
import { fulfilPayslip } from '@/lib/dashboard-actions';
import { canChooseHotel, hotelFilterFor } from '@/lib/hotel-filter';
import { todayInBerlin } from '@/lib/today';

const PAGE = 100;
/** Payslip requests handled inline; the rest are one tap away on Payslips. */
const INLINE_PAYSLIPS = 3;
/** Directory pages read for names and phones: 1,000 people is past any group we serve. */
const DIRECTORY_MAX_PAGES = 10;

/**
 * "Not for me" is a state, not a failure: the review queue answers 403 for an
 * unscoped caller on purpose, and job requests 404 while
 * FEATURE_JOBDISPATCH_PHASE2 is off. Either means nothing to do.
 */
function notApplicable(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 403 || error.status === 404);
}

/** Re-evaluated each minute so a shift's start passing turns its row amber without a pull. */
function useBerlinClock(): string {
  const [now, setNow] = useState(() => nowHHmmInBerlin());
  useEffect(() => {
    const id = setInterval(() => setNow(nowHHmmInBerlin()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/**
 * Home.
 *
 * Renamed from "Today" 2026-09-23 because a grid of KPI tiles answers "how
 * are we doing" when the question a supervisor opens the app with, mid-shift,
 * is "what needs me". Rebuilt 2026-12-06 to carry the web dashboard's bands
 * (PR #705, frontend/app/(protected)/dashboard/page.tsx); the logic is
 * ported in lib/dashboard.ts and must be kept in step with the web's.
 *
 *   1. TODAY     — per hotel, who is in and who is missing, BY NAME.
 *   2. NEEDS ME  — only non-zero items; hidden entirely when nothing waits.
 *   3. FILL GAPS — "raise" / "place" on the absent rows of band 1.
 *   4. TOMORROW  — names per hotel, read-only.
 *   5. THE WEEK  — shifts per hotel x 7 Berlin days, thin days marked.
 *
 * "How we are doing" (rates + top five) went, by owner decision 2026-12-04
 * on the web: neither answers "what needs me today". Analytics and
 * Leaderboard keep them, one tap away in More.
 *
 * The reads fail independently, on purpose: assignments are the roster and
 * their failure is the band's error; attendance only refines a person's
 * state; the directory only adds phones and absence names; job requests
 * only add "unfilled" markers.
 */
export default function Home() {
  const { t } = useTranslation();
  const theme = useTheme();
  const user = useAuthStore((s) => s.user);
  const scope = scopeOf(user);
  const [refreshing, setRefreshing] = useState(false);
  // One Berlin day for every band, computed once, so a render straddling
  // midnight cannot show today's attendance beside tomorrow's job requests.
  const today = useMemo(() => todayInBerlin(), []);
  const tomorrow = addDays(today, 1);
  const weekEnd = addDays(today, WEEK_DAYS - 1);
  const days = useMemo(() => weekKeys(today), [today]);
  const now = useBerlinClock();

  const [hotelId, setHotelId] = useState<string | null>(null);
  const hotel = hotelFilterFor(hotelId);

  // ONE paged read behind Today, Tomorrow and the week, so the three bands
  // can never disagree about who is on. The hotel is in the key: SWR would
  // otherwise serve the group-wide roster after an RM narrowed to one hotel.
  const assignments = useSWR(['assignments-week', today, weekEnd, hotel], async () => {
    const all: WorkerAssignment[] = [];
    for (let page = 1; ; page += 1) {
      const batch = await api.assignments.listFiltered({
        from: today,
        to: weekEnd,
        page,
        perPage: PAGE,
        hotelId: hotel,
      });
      all.push(...batch);
      if (batch.length < PAGE) break;
    }
    return all;
  });
  const attendance = useSWR(['attendance', today, hotel], () =>
    api.attendance.listTeam({ from: today, to: today, hotelId: hotel, perPage: PAGE })
  );
  // Not narrowed: an absence carries no hotel (a worker is off for the day,
  // not off from a hotel), and GET /calendar/absences takes no hotel_id.
  const absences = useSWR(['absences', today, today], () =>
    api.calendar.teamAbsences({ from: today, to: today })
  );
  const directory = useSWR(
    canAct(user, ACTION_TOKENS.directory) ? 'directory/users-all' : null,
    async () => {
      const byId = new Map<string, User>();
      for (let page = 1; page <= DIRECTORY_MAX_PAGES; page += 1) {
        const batch = await api.users.list({ page, limit: PAGE });
        for (const u of batch) byId.set(u.id, u);
        if (batch.length < PAGE) break;
      }
      return byId;
    },
    { revalidateOnFocus: false }
  );
  // Not narrowed: the review queue and /hr/payroll take no hotel filter.
  const queue = useSWR('review-queue', () => api.employee.reviewQueue());
  const payslips = useSWR(['hr/payroll', 'REQUESTED'], () =>
    api.hr.listPayroll({ status: 'REQUESTED', limit: PAGE })
  );
  const jobs = useSWR(['work-requests', 'open-broadcasts', hotel], () =>
    // live (D9): every open request, broadcast or not, from today, soonest
    // first -- the server's definition, so this count equals the Requests
    // list's "Open requests" and Analytics. It read is_broadcast=true and
    // showed 0 while Analytics showed 6 for the same hotel (MA-9 / RM-A2).
    api.workRequests.list({
      live: true,
      per_page: PAGE,
      hotelId: hotel,
    })
  );
  // 404 = FEATURE_JOBDISPATCH_PHASE2 off: the raise and place routes 404 too,
  // so the fill-gap actions hide rather than lead to a form that cannot save.
  const jobsAvailable = !(jobs.error instanceof ApiError && jobs.error.status === 404);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        assignments.mutate(),
        attendance.mutate(),
        absences.mutate(),
        queue.mutate(),
        payslips.mutate(),
        jobs.mutate(),
        directory.mutate(),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, [assignments, attendance, absences, queue, payslips, jobs, directory]);

  const roster = assignments.data;
  const dir = directory.data;
  const todayDays = useMemo(
    () =>
      buildHotelDays(
        (roster ?? []).filter((a) => a.day === today),
        attendance.data ?? [],
        dir,
        now
      ),
    [roster, attendance.data, dir, now, today]
  );
  const tomorrowDays = useMemo(
    // The directory too: the server's nested worker_name is preferred, but a
    // row without it would otherwise read "—" on the one band that is names.
    () => buildHotelDays((roster ?? []).filter((a) => a.day === tomorrow), [], dir),
    [roster, tomorrow, dir]
  );
  const openJobs = useMemo(() => jobs.data ?? [], [jobs.data]);
  const weekRows = useMemo(
    () => buildWeekStrip(roster ?? [], openJobs, days),
    [roster, openJobs, days]
  );
  const off = useMemo(
    () => absenceNames(absences.data ?? [], dir ?? new Map()),
    [absences.data, dir]
  );

  // ------------------------------------------------------------- actions --
  const rowActions: RowActions = {
    onRaise:
      jobsAvailable && canAct(user, ACTION_TOKENS.raise)
        ? (hid, p) =>
            router.push({
              pathname: RAISE_JOB_ROUTE,
              params: raiseJobParams({
                hotel_id: hid,
                shift_date: today,
                shift_start_time: p.shiftStart ?? undefined,
                shift_end_time: p.shiftEnd ?? undefined,
                headcount: '1',
              }),
            })
        : undefined,
    onPlace:
      jobsAvailable && canAct(user, ACTION_TOKENS.place)
        ? (hid) =>
            router.push({
              pathname: CALENDAR_ROUTE,
              params: placeWorkerParams({ hotel_id: hid, day: today }),
            })
        : undefined,
  };
  const canFulfil = canAct(user, ACTION_TOKENS.fulfil);
  const [fulfilling, setFulfilling] = useState<string | null>(null);
  const [fulfilBusy, setFulfilBusy] = useState(false);
  const [fulfilError, setFulfilError] = useState<string | null>(null);

  // ------------------------------------------------------------ needs me --
  const reviewCount = queue.error ? 0 : (queue.data ?? []).length;
  const payslipRows = payslips.error ? [] : (payslips.data ?? []);
  const openJobCount = jobs.error ? 0 : upcomingOpenJobRequests(openJobs, today).length;
  const noShows = todayDays.reduce((n, h) => n + h.people.filter((p) => p.noShow).length, 0);
  // A page-sized result means "at least this many"; say so rather than
  // presenting a truncated count as exact.
  const shown = (n: number, full: boolean) => (full ? `${n}+` : String(n));
  const needsSources = [attendance, queue, payslips, jobs];
  const needsFailed = needsSources.some((s) => s.error && !notApplicable(s.error));
  const needsLoading = needsSources.some((s) => s.isLoading);
  const nothingWaiting =
    reviewCount + payslipRows.length + openJobCount + noShows === 0 && !needsFailed;
  const nameOf = (id: string) => {
    const u = dir?.get(id);
    return u ? `${u.first_name} ${u.last_name}`.trim() : '—';
  };

  const todayUnfilled = openJobs
    .filter((w) => w.shift_date === today)
    .reduce((n, w) => n + Math.max(0, w.workers_needed - w.workers_confirmed), 0);
  const sum = (k: 'scheduled' | 'checkedIn' | 'absent') =>
    todayDays.reduce((n, h) => n + h.counts[k], 0);

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />
          }
        >
          <ScreenHeader title={t('nav.home')} action={<NotificationBell />} />
          {canChooseHotel(scope) ? (
            <HotelPicker scope={scope} value={hotelId} onChange={setHotelId} />
          ) : (
            <ScopeNote scope={scope} />
          )}

          {/* 1 — today, by name */}
          <SectionHeader title={t('dashboard.todayTitle')} />
          {assignments.error ? (
            <EmptyState title={t('dashboard.todayLoadFailed')} />
          ) : assignments.isLoading || attendance.isLoading ? (
            <SkeletonList rows={4} />
          ) : (
            <>
              <DayShape
                present={sum('checkedIn')}
                expected={sum('scheduled')}
                absent={sum('absent')}
                unfilled={todayUnfilled}
              />
              {todayDays.length === 0 ? (
                <EmptyState title={t('calendar.nothingScheduled')} />
              ) : (
                <HotelDayList days={todayDays} live actions={rowActions} />
              )}
              {attendance.error ? (
                <ThemedText type="small" style={{ color: theme.danger }} accessibilityRole="alert">
                  {t('dashboard.attendanceUnavailable')}
                </ThemedText>
              ) : null}
              {off.length > 0 ? (
                <Card>
                  <ThemedText type="small">
                    <ThemedText type="smallBold">
                      {t('dashboard.offToday', { count: off.length })}
                    </ThemedText>
                    {' — '}
                    {off.join(', ')}
                  </ThemedText>
                </Card>
              ) : null}
            </>
          )}

          {/* 2 — what needs me; absent entirely when nothing does, because a
              dashboard full of zeroes teaches people to stop reading it */}
          {needsLoading || nothingWaiting ? null : (
            <>
              <SectionHeader title={t('dashboard.needsMe')} />
              <ActionCard
                label={t('hr.payslipRequests')}
                count={payslipRows.length}
                display={shown(payslipRows.length, payslipRows.length >= PAGE)}
                urgent
                onPress={() => router.push('/payslips')}
              />
              {payslipRows.length > 0 && canFulfil ? (
                <Card>
                  {payslipRows.slice(0, INLINE_PAYSLIPS).map((r) => (
                    <View key={r.id} style={styles.payslip}>
                      <ThemedText type="small" numberOfLines={1} style={styles.flex}>
                        {nameOf(r.worker_id)} · {r.period_start} – {r.period_end}
                      </ThemedText>
                      <Button
                        label={t('hr.markFulfilledAction')}
                        variant="ghost"
                        loading={fulfilBusy && fulfilling === r.id}
                        disabled={fulfilBusy}
                        onPress={() => {
                          setFulfilError(null);
                          setFulfilling(r.id);
                        }}
                        accessibilityHint={nameOf(r.worker_id)}
                      />
                    </View>
                  ))}
                  {fulfilError ? (
                    <ThemedText
                      type="small"
                      style={{ color: theme.danger }}
                      accessibilityRole="alert"
                    >
                      {fulfilError}
                    </ThemedText>
                  ) : null}
                </Card>
              ) : null}
              <ActionCard
                label={t('nav.reviewQueue')}
                count={reviewCount}
                urgent
                onPress={() => router.push('/review-queue')}
              />
              <ActionCard
                label={t('dashboard.openJobRequests')}
                count={openJobCount}
                display={shown(openJobCount, openJobs.length >= PAGE)}
                onPress={() => router.push('/requests')}
              />
              <ActionCard
                label={t('analytics.noShows')}
                count={noShows}
                onPress={() => router.push('/(app)/attendance')}
              />
              {needsFailed ? (
                <ThemedText type="small" style={{ color: theme.danger }} accessibilityRole="alert">
                  {t('dashboard.needsMeLoadFailed')}
                </ThemedText>
              ) : null}
            </>
          )}

          {/* 4 — tomorrow, read-only: nobody can be late for a day not started */}
          <SectionHeader title={t('common.tomorrow')} />
          {assignments.error ? (
            <EmptyState title={t('dashboard.tomorrowLoadFailed')} />
          ) : assignments.isLoading ? (
            <SkeletonList rows={2} />
          ) : tomorrowDays.length === 0 ? (
            <EmptyState title={t('calendar.nothingScheduled')} />
          ) : (
            <HotelDayList days={tomorrowDays} live={false} />
          )}

          {/* 5 — the week; a cell opens the calendar on its day */}
          <SectionHeader title={t('dashboard.weekAtAGlance')} />
          {assignments.error ? (
            <EmptyState title={t('dashboard.weekLoadFailed')} />
          ) : assignments.isLoading ? (
            <SkeletonList rows={3} />
          ) : weekRows.length === 0 ? (
            <EmptyState title={t('calendar.nothingScheduled')} />
          ) : (
            <WeekStrip
              rows={weekRows}
              days={days}
              today={today}
              onOpenDay={(day) => router.push({ pathname: CALENDAR_ROUTE, params: { date: day } })}
            />
          )}
        </ScrollView>

        {/* Confirmed, as the Payslips screen confirms it: marking fulfilled
            asserts the payslip was sent by other means -- a claim the
            software cannot check and the manager cannot undo from here. */}
        <ConfirmDialog
          visible={fulfilling !== null && !fulfilBusy}
          title={t('hr.markFulfilledAction')}
          message={
            fulfilling
              ? nameOf(payslipRows.find((r) => r.id === fulfilling)?.worker_id ?? '')
              : undefined
          }
          confirmLabel={t('common.confirm')}
          cancelLabel={t('common.cancel')}
          busy={fulfilBusy}
          onCancel={() => setFulfilling(null)}
          onConfirm={() => {
            const id = fulfilling;
            if (!id) return;
            setFulfilBusy(true);
            void fulfilPayslip(id)
              .catch(() => setFulfilError(t('dashboard.actionFailed')))
              .finally(() => {
                setFulfilBusy(false);
                setFulfilling(null);
              });
          }}
        />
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
    // The last card ("Off today" names, the week strip) must scroll clear of
    // the floating Orla button, which sits above the tab bar here. Audit
    // MA-8 / RM-A13 (2026-12-20): the names at the end of the card were hidden
    // under it. The tab-bar inset stays as the floor.
    paddingBottom: Math.max(BottomTabInset, LAUNCHER_CLEARANCE),
    maxWidth: MaxContentWidth,
    width: '100%',
    alignSelf: 'center',
  },
  payslip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.one,
  },
  flex: { flex: 1, flexShrink: 1, minWidth: 0 },
});
