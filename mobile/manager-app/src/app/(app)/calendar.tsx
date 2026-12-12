import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { CalendarProvider, ExpandableCalendar } from 'react-native-calendars';
import { router, useLocalSearchParams } from 'expo-router';

import useSWR from 'swr';

import {
  ApiError,
  Badge,
  BottomTabInset,
  Button,
  Card,
  EmptyState,
  MaxContentWidth,
  ProgressSheet,
  ScreenHeader,
  SectionHeader,
  SkeletonList,
  Spacing,
  ThemedText,
  ThemedView,
  api,
  translateApiError,
  useTheme,
  useToast,
  scopeOf,
  useAuthStore,
} from '@hotel-crm/mobile-shared';

import { AddPlacementSheet } from '@/components/AddPlacementSheet';
import { HotelPicker } from '@/components/HotelPicker';
import { hotelFilterFor } from '@/lib/hotel-filter';
import { assignmentStatusLabel, assignmentTone } from '@/lib/assignment-format';
import { MarkAbsenceSheet } from '@/components/MarkAbsenceSheet';
import { NotificationBell } from '@/components/NotificationBell';
import { ShiftSheet } from '@/components/ShiftSheet';
import { ShiftSummarySheet } from '@/components/ShiftSummarySheet';
import { useDirectory } from '@/hooks/useDirectory';
import { absencesForDay, groupByHotel } from '@/lib/agenda';
import { calendarTheme } from '@/lib/calendar-theme';
import { monthGrid } from '@/lib/calendar-views';
import { isCompleteSuccess, weeklyOccurrences, type OccurrenceOutcome } from '@/lib/recurring';
import { todayInBerlin } from '@/lib/today';
import { readPlacePrefill } from '@/lib/dashboard';

/**
 * The rota, on `react-native-calendars`.
 *
 * REBUILT 2026-09-23 on the Wix kit, at the project owner's request, after
 * the hand-rolled version (a scrolling date strip, then a segmented
 * day/week/month switcher over my own grid) was judged poor UX twice.
 *
 * `ExpandableCalendar` is the reason the kit is worth adopting: a week strip
 * that pulls down into a month is one gesture instead of a three-way switch,
 * and it is the interaction people already know from every native calendar.
 * `CalendarProvider` keeps the selected day in sync between the calendar and
 * the list below it, which is precisely the state I was threading by hand.
 *
 * The kit ships a light-only palette of its own. `calendarTheme()` maps every
 * colour it exposes onto our tokens, so this does not become a second design
 * system inside the app and dark mode does not render black on white.
 *
 * `markedDates` carries the workload: a dot per day with placements, a second
 * in the warning colour when somebody is off. That is what makes a month view
 * worth opening — the shape of the fortnight, not thirty truncated names.
 */
export default function Calendar() {
  const { t } = useTranslation();
  const theme = useTheme();
  const toast = useToast();
  const { workerName, hotelName } = useDirectory();

  const today = useMemo(() => todayInBerlin(), []);
  const [day, setDay] = useState(today);
  const [refreshing, setRefreshing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [markingAbsence, setMarkingAbsence] = useState(false);
  const [summaryFor, setSummaryFor] = useState<string | null>(null);
  const [hotelId, setHotelId] = useState<string | null>(null);
  const [placeHotelId, setPlaceHotelId] = useState<string | undefined>(undefined);

  /**
   * Deep link from Home (2026-12-06): `date` opens that day, and `place=1`
   * with `hotel_id` opens the placement sheet for a gap on it. Validated like
   * the web's readCalendarDateParam -- 2026-02-31 is refused, never rolled
   * into March. This screen is a TAB, so it is usually already mounted when
   * the link arrives: the params are applied on change rather than read once
   * as initial state, then cleared so tapping the same week cell again after
   * scrolling away still lands on it.
   */
  const { date, place, hotel_id } = useLocalSearchParams<{
    date?: string;
    place?: string;
    hotel_id?: string;
  }>();
  useEffect(() => {
    const prefill = readPlacePrefill({ date, place, hotel_id });
    if (!prefill.day && !prefill.open) return;
    if (prefill.day) setDay(prefill.day);
    if (prefill.open && prefill.day) {
      setPlaceHotelId(prefill.hotel_id);
      setAdding(true);
    }
    router.setParams({ date: undefined, place: undefined, hotel_id: undefined });
  }, [date, place, hotel_id]);
  const scope = scopeOf(useAuthStore((s) => s.user));
  const hotel = hotelFilterFor(hotelId);

  /**
   * The day's STORED summary, loaded before the editor opens.
   *
   * saveShiftSummary is a PUT upsert keyed by (hotel, day). The editor used to
   * open blank over an existing row, so saving replaced all four numbers with
   * whatever was typed -- silently, with a success toast, and with no way to
   * get the old figures back. The sheet is not rendered until this settles;
   * an empty form shown for half a second is exactly the window in which a
   * manager types over yesterday's count.
   */
  const summaries = useSWR(
    summaryFor ? ['shift-summaries', summaryFor, day] : null,
    () => api.calendar.shiftSummaries(String(summaryFor), day)
  );
  const [openShift, setOpenShift] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<OccurrenceOutcome[] | null>(null);

  // A month of data behind the calendar, so expanding to month view does not
  // render empty cells that look like quiet days rather than unloaded ones.
  const range = useMemo(() => {
    const grid = monthGrid(day);
    return { from: grid[0], to: grid[grid.length - 1] };
  }, [day]);

  const placements = useSWR(['calendar-entries', range.from, range.to, hotel], () =>
    api.assignments.calendarEntries({ from: range.from, to: range.to, hotelId: hotel })
  );
  // Deliberately NOT narrowed by the hotel picker. A team absence carries a
  // worker and a day but no hotel, and GET /calendar/absences takes no
  // hotel_id; inferring one from "has a placement there this month" would
  // hide someone off sick from the very hotel they were due at, because the
  // absence is often why the placement is missing. The warning dots and the
  // day's absence list therefore stay at the caller's full scope.
  const absences = useSWR(['absences', range.from, range.to], () =>
    api.calendar.teamAbsences({ from: range.from, to: range.to })
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([placements.mutate(), absences.mutate()]);
    } finally {
      setRefreshing(false);
    }
  }, [placements, absences]);

  /** Dots under each day: how much is on, and whether anyone is off. */
  const markedDates = useMemo(() => {
    const marks: Record<string, { dots: { key: string; color: string }[]; selected?: boolean }> = {};
    for (const entry of placements.data ?? []) {
      marks[entry.day] ??= { dots: [] };
      // One dot per day, not per placement: twelve dots under a date is
      // noise, and the count belongs in the list.
      if (!marks[entry.day].dots.some((d) => d.key === 'shift')) {
        marks[entry.day].dots.push({ key: 'shift', color: theme.primary });
      }
    }
    for (const off of absences.data ?? []) {
      marks[off.day] ??= { dots: [] };
      if (!marks[off.day].dots.some((d) => d.key === 'off')) {
        marks[off.day].dots.push({ key: 'off', color: theme.warning });
      }
    }
    return marks;
  }, [placements.data, absences.data, theme]);

  const createPlacements = useCallback(
    async (input: { workerId: string; hotelId: string; weeks: number }) => {
      const days = weeklyOccurrences(day, input.weeks);
      setAdding(false);
      setBusy(true);
      const outcomes: OccurrenceOutcome[] = days.map((d) => ({ day: d, state: 'pending' }));
      setRun([...outcomes]);

      for (let i = 0; i < days.length; i += 1) {
        outcomes[i] = { day: days[i], state: 'running' };
        setRun([...outcomes]);
        try {
          await api.assignments.createCalendarEntry({
            worker_id: input.workerId,
            hotel_id: input.hotelId,
            day: days[i],
          });
          outcomes[i] = { day: days[i], state: 'done' };
        } catch (e) {
          outcomes[i] = { day: days[i], state: 'failed', detail: translateApiError(e, t) };
        }
        setRun([...outcomes]);
      }

      setBusy(false);
      await placements.mutate();
      if (isCompleteSuccess(outcomes)) {
        setRun(null);
        toast.show(t('fields.updated'), 'success');
      }
    },
    [day, placements, toast, t]
  );

  const entriesUnavailable =
    placements.error instanceof ApiError && placements.error.status === 404;

  const groups = groupByHotel(placements.data ?? [], day);
  const dayAbsences = absencesForDay(absences.data ?? [], day);
  const shift = (placements.data ?? []).find((e) => e.id === openShift) ?? null;

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <CalendarProvider
          date={day}
          onDateChanged={setDay}
          showTodayButton
          theme={{ todayButtonTextColor: theme.primary }}
        >
          <View style={styles.header}>
            <ScreenHeader title={t('nav.calendar')} action={<NotificationBell />} />
            <HotelPicker scope={scope} value={hotelId} onChange={setHotelId} />
          </View>

          <ExpandableCalendar
            firstDay={1}
            markedDates={markedDates}
            markingType="multi-dot"
            theme={calendarTheme(theme)}
            allowShadow={false}
            // Closed by default: the week strip plus the day's list is what a
            // supervisor needs, and a month open on arrival pushes the actual
            // work below the fold.
            initialPosition={ExpandableCalendar.positions.CLOSED}
          />

          <ScrollView
            contentContainerStyle={styles.content}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />
            }
          >
            <View style={styles.actions}>
              <Button
                label={t('calendar.placements')}
                variant="ghost"
                onPress={() => setAdding(true)}
              />
              <Button
                label={t('calendar.markAbsence')}
                variant="ghost"
                onPress={() => setMarkingAbsence(true)}
              />
            </View>

            {placements.isLoading || absences.isLoading ? (
              <SkeletonList rows={4} />
            ) : entriesUnavailable ? (
              <EmptyState title={t('status.unavailable')} body={t('calendar.loadFailed')} />
            ) : groups.length === 0 && dayAbsences.length === 0 ? (
              <EmptyState title={t('calendar.nothingScheduled')} />
            ) : (
              <>
                {groups.map((group) => (
                  <View key={group.hotelId} style={styles.group}>
                    <SectionHeader
                      title={group.hotelName ?? hotelName(group.hotelId)}
                      action={
                        <Button
                          label={t('calendar.dailySummary')}
                          variant="ghost"
                          onPress={() => setSummaryFor(group.hotelId)}
                        />
                      }
                    />
                    <Card>
                      {/*
                        The WHOLE ROW opens the shift, not a "Day" button at
                        the end of it (2026-09-23). The button was labelled
                        `calendar.viewDay` -- "Day" -- which says nothing about
                        what it opens, and it made the row itself dead: tapping
                        a worker's name, the obvious target, did nothing.
                      */}
                      {group.entries.map((entry) => (
                        <Pressable
                          key={entry.id}
                          style={styles.shiftRow}
                          onPress={() => setOpenShift(entry.id)}
                          accessibilityRole="button"
                          accessibilityLabel={
                            entry.worker
                              ? `${entry.worker.first_name} ${entry.worker.last_name}`.trim()
                              : workerName(entry.worker_id)
                          }
                        >
                          <View style={styles.shiftText}>
                            <ThemedText type="smallBold" numberOfLines={1}>
                              {entry.worker
                                ? `${entry.worker.first_name} ${entry.worker.last_name}`.trim()
                                : workerName(entry.worker_id)}
                            </ThemedText>
                            <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                              {entry.hotel?.name ?? hotelName(entry.hotel_id)}
                            </ThemedText>
                          </View>
                          {entry.assignment_status ? (
                            <Badge
                              label={assignmentStatusLabel(entry.assignment_status, t)}
                              tone={assignmentTone(entry.assignment_status)}
                            />
                          ) : null}
                        </Pressable>
                      ))}
                    </Card>
                  </View>
                ))}

                {dayAbsences.length > 0 ? (
                  <View style={styles.group}>
                    <SectionHeader title={t('nav.sickVacation')} />
                    <Card>
                      {dayAbsences.map((absence) => (
                        <View key={absence.id} style={styles.shiftRow}>
                          <View style={styles.shiftText}>
                            <ThemedText type="smallBold" numberOfLines={1}>
                              {absence.worker_name ?? workerName(absence.worker_id)}
                            </ThemedText>
                            <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                              {absence.kind}
                              {absence.reason ? ` · ${absence.reason}` : ''}
                            </ThemedText>
                          </View>
                        </View>
                      ))}
                    </Card>
                  </View>
                ) : null}
              </>
            )}
          </ScrollView>
        </CalendarProvider>

        <ShiftSheet
          visible={shift !== null}
          entry={shift}
          workerName={workerName}
          hotelName={hotelName}
          onClose={() => setOpenShift(null)}
          moving={busy}
          /*
            The move actually happens now (2026-09-23).

            This was `onMove={() => setOpenShift(null)}` -- the button closed
            the sheet and wrote nothing, so a manager pressing "move" saw the
            shift stay exactly where it was. The endpoint and the client
            method both existed the whole time; only the call was missing.
          */
          onMove={(day) => {
            const id = openShift;
            if (!id) return;
            setBusy(true);
            void api.assignments
              .moveCalendarEntry(id, day)
              .then(async () => {
                // Refetch rather than patch in place: the agenda groups by
                // hotel and day, and a locally-moved row would sit under the
                // wrong heading until the next load.
                await placements.mutate();
                setOpenShift(null);
                toast.show(t('fields.updated'), 'success');
              })
              .catch((e) => toast.show(translateApiError(e, t), 'danger'))
              .finally(() => setBusy(false));
          }}
        />

        <AddPlacementSheet
          visible={adding}
          day={day}
          busy={busy}
          initialHotelId={placeHotelId}
          onClose={() => {
            setAdding(false);
            setPlaceHotelId(undefined);
          }}
          onSubmit={(input) => void createPlacements(input)}
        />

        <MarkAbsenceSheet
          visible={markingAbsence}
          day={day}
          busy={busy}
          onClose={() => setMarkingAbsence(false)}
          onSubmit={(input) => {
            setBusy(true);
            void api.calendar
              .markAbsenceForWorker(input)
              .then(() => absences.mutate())
              .then(() => {
                setMarkingAbsence(false);
                toast.show(t('fields.updated'), 'success');
              })
              .catch((e) => toast.show(translateApiError(e, t), 'danger'))
              .finally(() => setBusy(false));
          }}
        />

        {summaryFor && !summaries.isLoading ? (
          <ShiftSummarySheet
            visible
            day={day}
            // The API sends a full ISO timestamp ("2026-12-13T00:00:00.000Z"),
            // so comparing it to the day key never matched and the sheet always
            // opened blank -- found 2026-12-13 while connecting the room board.
            initial={summaries.data?.find((row) => String(row.date).slice(0, 10) === day)}
            busy={busy}
            onClose={() => setSummaryFor(null)}
            onSave={(input) => {
              setBusy(true);
              void api.calendar
                .saveShiftSummary(summaryFor, day, input)
                .then(() => {
                  void summaries.mutate();
                  setSummaryFor(null);
                  toast.show(t('fields.updated'), 'success');
                })
                .catch((e) => toast.show(translateApiError(e, t), 'danger'))
                .finally(() => setBusy(false));
            }}
          />
        ) : null}

        <ProgressSheet
          visible={run !== null}
          title={t('calendar.placements')}
          items={(run ?? []).map((o) => ({
            key: o.day,
            label: o.day,
            state: o.state,
            detail: o.detail,
          }))}
          onClose={() => setRun(null)}
        />
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  safe: { flex: 1 },
  header: { paddingHorizontal: Spacing.three },
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    paddingBottom: BottomTabInset,
    maxWidth: MaxContentWidth,
    width: '100%',
    alignSelf: 'center',
  },
  actions: { flexDirection: 'row', gap: Spacing.two },
  group: { gap: Spacing.two },
  shiftRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.two },
  shiftText: { flex: 1, flexShrink: 1, minWidth: 0, gap: 1 },
});
