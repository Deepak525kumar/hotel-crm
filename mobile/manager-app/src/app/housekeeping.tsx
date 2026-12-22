import { useEffect, useMemo, useRef, useState } from 'react';
import { shortDay } from '@/lib/assignment-groups';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import useSWR from 'swr';

import {
  BottomSheet,
  Button,
  Card,
  EmptyState,
  Input,
  MaxContentWidth,
  Radius,
  ScreenHeader,
  SelectSheet,
  SkeletonList,
  Spacing,
  ThemedText,
  ThemedView,
  api,
  translateApiError,
  useTheme,
  useToast,
  type AssignRoomsResult,
  type BoardRoom,
  type RoomCleaningStatus,
  type RoomOccupancy,
} from '@hotel-crm/mobile-shared';

import { BackLink } from '@/components/BackLink';
import { LAUNCHER_CLEARANCE } from '@/components/ChatLauncher';
import { boardTotals, cleaningMinutes, tileTone, type TileTone } from '@/lib/manager-board';
import {
  ROOM_FILTERS,
  formatMinutes,
  idealOf,
  isAssignable,
  loadByWorker,
  matchesFilter,
  timeTone,
  type RoomFilter,
} from '@/lib/room-plan';
import { parseRoomList } from '@/lib/room-list';
import { todayInBerlin } from '@/lib/today';

const OCCUPANCIES: RoomOccupancy[] = ['DEPARTURE', 'STAYOVER', 'DEPARTURE_ARRIVAL', 'ARRIVAL', 'OCCUPIED', 'VACANT'];
// What a manager may set by hand; IN_PROGRESS / INSPECTION come only from the
// cleaning flow and the server refuses them (housekeeping service FLOW_ONLY).
const MANAGER_STATUSES: RoomCleaningStatus[] = ['UNCLEAN', 'CLEAN', 'DND', 'OUT_OF_ORDER', 'OUT_OF_SERVICE', 'NO_SERVICE'];
// Assignment writes reach today .. 14 days ahead (server ASSIGN_FUTURE_DAYS).
const ASSIGN_AHEAD = 14;
const validMinutes = (v: string) => {
  const m = Number(v);
  return Number.isInteger(m) && m >= 1 && m <= 600 ? m : null;
};


// The server's windows (housekeeping service): board reads 400 days back and
// 60 ahead; occupancy writes only 7 back. Stepping past them used to replace
// the board with an error, or fail only on Save (review 2026-12-13, M8).
const READ_BACK = 400;
const WRITE_BACK = 7;
const AHEAD = 60;

function shiftDay(day: string, by: number): string {
  // Calendar arithmetic on the YYYY-MM-DD key at UTC noon, so no device
  // timezone or DST change can move it to a different day.
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}

/**
 * The room board for managers (ADR-076): save a day's occupancy, and paste a
 * room list when the hotel has none. The web page at /housekeeping does the
 * same; both talk to /housekeeping, which re-checks hotel scope on every call,
 * so the hotel list here is whatever the server says this caller may see.
 *
 * Room assignment and ideal time (owner, 2026-12-15): tap a room for its
 * sheet (status, who it is given to, ideal minutes), or "Select" to give
 * many rooms to one cleaner at once. Deactivating rooms stays on the web.
 */
export default function Housekeeping() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const today = todayInBerlin();
  const [day, setDay] = useState(() => todayInBerlin());
  const [hotelId, setHotelId] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, RoomOccupancy>>({});
  const [saving, setSaving] = useState(false);
  const [paste, setPaste] = useState('');
  // The open sheet holds a room id, and reads the room from the live board,
  // so a refetch updates its status/cleaner (review 2026-12-14).
  const [openRoomId, setOpenRoomId] = useState<string | null>(null);
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState<RoomFilter>('all');
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [bulkMinutes, setBulkMinutes] = useState('');
  const [roomMinutes, setRoomMinutes] = useState('');
  // Hotel default minutes (the time a room with none of its own takes). The
  // web board had this from the start; the app could set minutes only for
  // picked rooms, so a manager on a phone could never change the default
  // that earned time falls back to. Added 2026-12-16 in the web/app parity pass.
  const [defaultMinutes, setDefaultMinutes] = useState('');
  const [busy, setBusy] = useState(false);

  const { data: latest, error, isLoading, mutate } = useSWR(
    ['housekeeping/board', hotelId, day],
    () => api.housekeeping.board({ hotel_id: hotelId ?? undefined, day }),
    // The picker and day stay on screen while the next day loads...
    { keepPreviousData: true }
  );
  // ...but rooms from the PREVIOUS hotel or day are never shown as editable:
  // an edit would be saved against the new selection (review 2026-12-13, H1).
  const data = latest && latest.day === day && (!hotelId || latest.hotel?.id === hotelId) ? latest : undefined;
  const hotels = latest?.hotels ?? [];
  // What a save or copy in flight was started for; a reply for anything else
  // must not clear or fill the edits now on screen (L11).
  const selection = useRef('');
  useEffect(() => {
    selection.current = `${hotelId}|${day}`;
  }, [hotelId, day]);
  const editable = day >= shiftDay(today, -WRITE_BACK) && day <= shiftDay(today, AHEAD);
  const parsed = useMemo(() => parseRoomList(paste), [paste]);
  const activeHotel = data?.hotel?.id ?? null;
  const changed = Object.keys(edits).length;
  const occupancyOptions = OCCUPANCIES.map((o) => ({ value: o, label: t(`housekeeping.occupancy.${o}`) }));

  const changeDay = (next: string) => {
    setEdits({});
    setPicked([]);
    setDay(next);
  };
  const staff = data?.staff ?? [];
  const canAssign = editable && day >= today && day <= shiftDay(today, ASSIGN_AHEAD);
  const allRooms = (data?.floors ?? []).flatMap((f) => f.rooms.filter((r) => !r.carried_over_from));
  const loads = loadByWorker(data?.floors ?? [], staff);
  const unassignedLeft = allRooms.filter((r) => matchesFilter(r, 'unassigned')).length;

  // One wrapper for every assignment / minutes / status write: busy flag,
  // toast on the server's refusal, and a reload so the screen shows what the
  // server holds -- never an optimistic guess the server refused.
  const write = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await mutate();
    } catch (e) {
      toast.show(translateApiError(e, t), 'danger');
    } finally {
      setBusy(false);
    }
  };
  const assignedToast = (r: AssignRoomsResult) => {
    toast.show(
      r.action === 'unassign'
        ? t('roomPlan.unassignedCount', { count: r.assigned.length })
        : t('roomPlan.assignedCount', { count: r.assigned.length, name: r.worker?.name ?? '' }),
      'success'
    );
    if (r.skipped.length) {
      toast.show(t('roomPlan.skipped', { list: r.skipped.map((x) => `${x.room} (${x.reason})`).join(', ') }), 'danger');
    }
  };
  const assign = (rooms: string[], workerId: string | null) =>
    write(async () => {
      if (!activeHotel) return;
      const r = await api.housekeeping.assignRooms({
        hotel_id: activeHotel, day, rooms,
        ...(workerId ? { worker_id: workerId, action: 'assign' as const } : { action: 'unassign' as const }),
      });
      assignedToast(r);
      setPicked([]);
    });
  const saveMinutes = (rooms: string[], minutes: number) =>
    write(async () => {
      if (!activeHotel) return;
      const r = await api.housekeeping.setRoomMinutes({ hotel_id: activeHotel, minutes, rooms });
      toast.show(t('roomPlan.minutesSaved', { count: r.rooms_updated, minutes }), 'success');
      setPicked([]);
      setBulkMinutes('');
    });
  const saveDefaultMinutes = (minutes: number, allRooms: boolean) =>
    write(async () => {
      if (!activeHotel) return;
      const r = await api.housekeeping.setRoomMinutes({
        hotel_id: activeHotel, minutes, ...(allRooms ? { all_rooms: true } : { as_default: true }),
      });
      toast.show(
        allRooms ? t('roomPlan.minutesSaved', { count: r.rooms_updated, minutes }) : t('roomPlan.defaultSaved', { minutes }),
        'success',
      );
      setDefaultMinutes('');
    });
  const setStatus = (roomId: string, status: RoomCleaningStatus) =>
    write(() => api.housekeeping.setStatus(roomId, { status, day }));
  const copyAssignments = () =>
    write(async () => {
      if (!activeHotel) return;
      const r = await api.housekeeping.copyAssignments({ hotel_id: activeHotel, from_day: shiftDay(day, -1), to_day: day });
      const count = r.assigned.reduce((n, a) => n + a.rooms.length, 0);
      toast.show(count === 0 && r.skipped.length === 0 ? t('roomPlan.copyNothing') : t('roomPlan.copied', { count }), 'success');
      if (r.skipped.length) {
        toast.show(t('roomPlan.skipped', { list: r.skipped.map((x) => `${x.room} (${x.reason})`).join(', ') }), 'danger');
      }
    });
  const togglePick = (num: string) =>
    setPicked((cur) => (cur.includes(num) ? cur.filter((n) => n !== num) : [...cur, num]));

  const save = async () => {
    if (!activeHotel || !data) return;
    const startedFor = selection.current;
    setSaving(true);
    try {
      const rooms = data.floors
        .flatMap((f) => f.rooms)
        .filter((r) => edits[r.room_id])
        .map((r) => ({ room: r.number, occupancy: edits[r.room_id]! }));
      const res = await api.housekeeping.setOccupancy({ hotel_id: activeHotel, day, rooms });
      toast.show(t('housekeeping.saved', { count: res.updated, unclean: res.marked_unclean }), 'success');
      if (res.unknown.length) toast.show(t('housekeeping.unknownRooms', { rooms: res.unknown.join(', ') }), 'danger');
      if (selection.current === startedFor) setEdits({});
      await mutate();
    } catch (e) {
      toast.show(translateApiError(e, t), 'danger');
    } finally {
      setSaving(false);
    }
  };

  const importRooms = async () => {
    if (!activeHotel) return;
    setSaving(true);
    try {
      const res = await api.housekeeping.importRooms(activeHotel, parsed.rooms);
      toast.show(t('housekeeping.imported', { ...res }), 'success');
      setPaste('');
      await mutate();
    } catch (e) {
      toast.show(translateApiError(e, t), 'danger');
    } finally {
      setSaving(false);
    }
  };

  const occupancyOf = (r: BoardRoom) => edits[r.room_id] ?? r.occupancy;
  const openRoom = openRoomId ? (data?.floors.flatMap((f) => f.rooms).find((r) => r.room_id === openRoomId) ?? null) : null;
  const totals = boardTotals(data?.floors ?? []);
  const fills: Record<TileTone, { bg: string; fg: string; border: string }> = {
    danger: { bg: theme.dangerSubtle, fg: theme.danger, border: theme.danger },
    warning: { bg: theme.warningSubtle, fg: theme.warning, border: theme.warning },
    primary: { bg: theme.primarySubtle, fg: theme.primary, border: theme.primary },
    success: { bg: theme.successSubtle, fg: theme.success, border: theme.success },
    neutral: { bg: theme.backgroundSelected, fg: theme.textSecondary, border: theme.border },
    unknown: { bg: theme.backgroundElement, fg: theme.textSecondary, border: theme.border },
  };
  const statusLabel = (r: BoardRoom) =>
    r.cleaning_status ? t(`housekeeping.status.${r.cleaning_status}`) : t('housekeeping.notSet');
  const occupancyLabel = (r: BoardRoom) => {
    const o = occupancyOf(r);
    return o ? t(`housekeeping.occupancy.${o}`) : t('housekeeping.notSet');
  };

  // Same tile as the worker and checker boards: number, status colour,
  // occupancy, who cleaned it and how long it took. A dot marks an unsaved
  // occupancy change. Tapping opens the room sheet.
  const tile = (r: BoardRoom) => {
    const fill = fills[tileTone(r.cleaning_status)];
    const actual = r.actual_minutes ?? cleaningMinutes(r);
    const ideal = idealOf(r);
    const over = actual !== null && timeTone(actual, ideal) === 'over';
    const changedHere = edits[r.room_id] !== undefined;
    const isPicked = picked.includes(r.number);
    const who = r.assigned_to ? r.assigned_to.name : t('roomPlan.open');
    return (
      <Pressable
        key={r.room_day_id ?? r.room_id}
        testID={`room-tile-${r.number}`}
        onPress={() => (selecting ? togglePick(r.number) : (setRoomMinutes(String(ideal)), setOpenRoomId(r.room_id)))}
        accessibilityRole={selecting ? 'checkbox' : 'button'}
        accessibilityState={selecting ? { checked: isPicked } : undefined}
        accessibilityLabel={`${r.number}, ${statusLabel(r)}, ${occupancyLabel(r)}, ${who}`}
        style={({ pressed }) => [
          styles.tile,
          { backgroundColor: fill.bg, borderColor: isPicked ? theme.text : fill.border, opacity: pressed ? 0.7 : 1 },
          isPicked && styles.tilePicked,
        ]}
      >
        <View style={styles.tileTop}>
          <ThemedText type="smallBold" style={styles.tileNumber} numberOfLines={1}>
            {r.number}
          </ThemedText>
          {changedHere ? <View style={[styles.changedDot, { backgroundColor: theme.primary }]} /> : null}
        </View>
        <ThemedText type="small" style={{ color: fill.fg }} numberOfLines={1}>
          {statusLabel(r)}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
          {occupancyLabel(r)}
        </ThemedText>
        {r.cleaned_by ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {r.cleaned_by.name}
          </ThemedText>
        ) : null}
        <ThemedText
          type="small"
          numberOfLines={1}
          testID={`assignee-${r.number}`}
          style={{ color: r.assigned_to ? (r.assignee_on_shift === false ? theme.warning : theme.text) : theme.textSecondary }}
        >
          👤 {who}
        </ThemedText>
        <ThemedText type="small" numberOfLines={1} style={{ color: over ? theme.warning : theme.textSecondary }}>
          ⏱ {actual !== null ? t('roomPlan.actualOfIdeal', { actual, ideal }) : t('roomBoard.minutesShort', { minutes: ideal })}
        </ThemedText>
        {/* Finished in under a quarter of the ideal time: accepted and paid,
            but worth a look (owner D10/D23, 2026-12-20). */}
        {r.too_fast ? (
          <ThemedText type="small" numberOfLines={1} testID={`too-fast-${r.number}`} style={{ color: theme.warning }}>
            ⚠ {t('housekeeping.tooFast')}
          </ThemedText>
        ) : null}
      </Pressable>
    );
  };

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.safe}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <BackLink />
          <ScreenHeader title={t('housekeeping.title')} subtitle={t('housekeeping.description')} />

          {hotels.length > 1 ? (
            <SelectSheet
              label={t('fields.hotel')}
              placeholder={t('housekeeping.pickHotel')}
              // Audit RM-A4 (2026-12-20): the choice must stay on screen while the
              // new hotel's board loads, so the picker reads the requested hotel.
              value={hotelId ?? activeHotel}
              options={hotels.map((h) => ({ value: h.id, label: h.name }))}
              onChange={(id) => {
                setEdits({});
                setHotelId(id);
              }}
            />
          ) : null}

          <View style={styles.dayRow}>
            <Button
              label="‹"
              variant="secondary"
              accessibilityLabel={t('housekeeping.prevDay')}
              disabled={day <= shiftDay(today, -READ_BACK)}
              onPress={() => changeDay(shiftDay(day, -1))}
            />
            <ThemedText type="smallBold" accessibilityLabel={t('housekeeping.dayValue', { day })}>{shortDay(day, i18n.language)}</ThemedText>
            <Button
              label="›"
              variant="secondary"
              accessibilityLabel={t('housekeeping.nextDay')}
              disabled={day >= shiftDay(today, AHEAD)}
              onPress={() => changeDay(shiftDay(day, 1))}
            />
          </View>

          {!editable && data ? <ThemedText themeColor="textSecondary">{t('housekeeping.readOnlyDay')}</ThemedText> : null}

          {isLoading || (latest && !data) ? (
            <SkeletonList rows={6} />
          ) : error ? (
            <EmptyState title={translateApiError(error, t)} />
          ) : !data?.hotel ? (
            // Audit RM-A4 (2026-12-20): an RM with several hotels gets the
            // picker above and nothing else; a second "Choose a hotel" row here
            // was the duplicate. The empty state is kept only where there is no picker.
            hotels.length > 1 ? null : <EmptyState title={t('housekeeping.pickHotel')} />
          ) : data.floors.length === 0 ? (
            <Card>
              <ThemedText type="smallBold">{t('housekeeping.noRoomsYet')}</ThemedText>
              <Input
                label={t('housekeeping.pasteLabel')}
                hint={t('housekeeping.pasteHint')}
                value={paste}
                onChangeText={setPaste}
                multiline
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.paste}
              />
              {parsed.rooms.length ? (
                <ThemedText themeColor="textSecondary">
                  {t('housekeeping.preview', {
                    rooms: parsed.rooms.length,
                    floors: new Set(parsed.rooms.map((r) => r.floor)).size,
                  })}
                </ThemedText>
              ) : null}
              {parsed.errors.slice(0, 10).map((e, i) => {
                const reason = t(`housekeeping.parse.${e.code}`, e.params);
                return (
                  <ThemedText key={`${e.line}-${i}`} themeColor="textSecondary">
                    {e.line ? t('housekeeping.lineError', { line: e.line, reason }) : reason}
                  </ThemedText>
                );
              })}
              <Button
                label={t('housekeeping.importRooms', { count: parsed.rooms.length })}
                onPress={() => void importRooms()}
                disabled={!parsed.rooms.length || parsed.errors.length > 0}
                loading={saving}
              />
            </Card>
          ) : (
            <>
              {/* Who has what (owner, 2026-12-15): rooms, planned time and
                  done per cleaner -- "Ada has 3h of rooms on an 8h shift". */}
              {loads.length > 0 || unassignedLeft > 0 ? (
                <Card>
                  <ThemedText type="smallBold">{t('roomPlan.loadTitle')}</ThemedText>
                  {loads.length === 0 ? (
                    <ThemedText type="small" themeColor="textSecondary">{t('roomPlan.nobodyOnShift')}</ThemedText>
                  ) : null}
                  {loads.map((l) => {
                    const max = Math.max(60, ...loads.map((x) => x.planned_minutes));
                    return (
                      <View key={l.id} testID={`load-${l.id}`} style={styles.loadRow}>
                        <View style={styles.loadHead}>
                          <ThemedText type="small" style={styles.loadName} numberOfLines={1}>{l.name}</ThemedText>
                          <ThemedText type="small" themeColor="textSecondary">
                            {t('roomPlan.loadLine', { rooms: l.rooms, time: formatMinutes(l.planned_minutes), done: l.finished })}
                          </ThemedText>
                        </View>
                        <View style={[styles.bar, { backgroundColor: theme.backgroundSelected }]}>
                          <View style={[styles.barFill, { backgroundColor: theme.primary, width: `${Math.round((l.planned_minutes / max) * 100)}%` }]} />
                        </View>
                        {l.off_shift ? <ThemedText type="small" style={{ color: theme.warning }}>{t('roomPlan.offShift')}</ThemedText> : null}
                      </View>
                    );
                  })}
                  <ThemedText type="small" themeColor="textSecondary">{t('roomPlan.unassignedLeft', { count: unassignedLeft })}</ThemedText>
                </Card>
              ) : null}

              {/* Filters, as chips in the board's own colours; the count is
                  the whole hotel's, the floors below show only matches. */}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                {ROOM_FILTERS.map((f) => {
                  const tone: TileTone | null =
                    f === 'UNCLEAN' ? 'danger' : f === 'IN_PROGRESS' ? 'warning' : f === 'INSPECTION' ? 'primary' : f === 'CLEAN' ? 'success' : null;
                  const on = filter === f;
                  const colors = tone ? fills[tone] : { bg: theme.backgroundElement, fg: theme.text, border: theme.border };
                  const n =
                    f === 'UNCLEAN' ? totals.unclean : f === 'IN_PROGRESS' ? totals.inProgress : f === 'INSPECTION' ? totals.inspection
                      : f === 'CLEAN' ? totals.clean : allRooms.filter((r) => matchesFilter(r, f)).length;
                  return (
                    <Pressable
                      key={f}
                      testID={`filter-${f}`}
                      onPress={() => setFilter(f)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      style={[styles.chip, { backgroundColor: on ? colors.fg : colors.bg, borderColor: colors.border }]}
                    >
                      <ThemedText type="smallBold" style={{ color: on ? theme.background : colors.fg }}>{n}</ThemedText>
                      <ThemedText type="small" style={{ color: on ? theme.background : colors.fg }}>{t(`roomPlan.filter.${f}`)}</ThemedText>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <View style={styles.toolbar}>
                <Button
                  label={selecting ? t('roomPlan.doneSelecting') : t('roomPlan.select')}
                  variant="secondary"
                  disabled={!editable}
                  onPress={() => { setSelecting((v) => !v); setPicked([]); }}
                />
                <Button
                  label={t('roomPlan.copyAssignments')}
                  variant="secondary"
                  disabled={!canAssign || busy}
                  accessibilityHint={t('roomPlan.copyAssignmentsHint')}
                  onPress={() => void copyAssignments()}
                />
              </View>
              {selecting && !canAssign ? <ThemedText type="small" themeColor="textSecondary">{t('roomPlan.assignWindow')}</ThemedText> : null}
              {selecting ? (
                <View style={styles.timesCard}>
                  <ThemedText type="smallBold">{t('roomPlan.timesTitle')}</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">{t('roomPlan.timesHint')}</ThemedText>
                  <View style={styles.minutesRow}>
                    <View style={styles.minutesInput}>
                      <Input
                        label={t('roomPlan.defaultMinutes')}
                        placeholder={String(data.default_room_minutes ?? 30)}
                        value={defaultMinutes}
                        onChangeText={setDefaultMinutes}
                        keyboardType="number-pad"
                      />
                    </View>
                  </View>
                  <View style={styles.toolbar}>
                    <Button
                      label={t('roomPlan.saveDefault')}
                      variant="secondary"
                      disabled={busy || validMinutes(defaultMinutes) === null}
                      onPress={() => void saveDefaultMinutes(validMinutes(defaultMinutes)!, false)}
                    />
                    <Button
                      label={t('roomPlan.applyAll')}
                      variant="secondary"
                      disabled={busy || validMinutes(defaultMinutes) === null}
                      onPress={() => void saveDefaultMinutes(validMinutes(defaultMinutes)!, true)}
                    />
                  </View>
                </View>
              ) : null}

              {data.floors.filter((floor) => filter === 'all' || floor.rooms.some((r) => matchesFilter(r, filter))).map((floor) => (
                <View key={floor.id} style={styles.floor}>
                  <View style={styles.floorHead}>
                    <ThemedText type="smallBold">{floor.name}</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {t('housekeeping.floorCounts', {
                        dep: floor.counts.departures,
                        stay: floor.counts.stayovers,
                        arr: floor.counts.arrivals,
                        unclean: floor.counts.unclean,
                        insp: floor.counts.inspection,
                      })}
                    </ThemedText>
                  </View>
                  <SelectSheet
                    label={t('housekeeping.setFloor', { floor: floor.name })}
                    disabled={!editable}
                    value={null}
                    placeholder={t('housekeeping.notSet')}
                    options={occupancyOptions}
                    onChange={(o) =>
                      setEdits((prev) => ({ ...prev, ...Object.fromEntries(floor.rooms.map((r) => [r.room_id, o])) }))
                    }
                  />
                  <View style={styles.grid}>{floor.rooms.filter((r) => matchesFilter(r, filter)).map(tile)}</View>
                </View>
              ))}
            </>
          )}
        </ScrollView>
        <BottomSheet
          visible={openRoom !== null}
          onClose={() => setOpenRoomId(null)}
          title={openRoom ? t('roomBoard.roomTitle', { defaultValue: 'Room {{room}}', room: openRoom.number }) : undefined}
        >
          {openRoom ? (
            <View style={styles.sheet}>
              <ThemedText type="small" themeColor="textSecondary">
                {statusLabel(openRoom)}
                {openRoom.cleaned_by ? ` · ${openRoom.cleaned_by.name}` : ''}
                {cleaningMinutes(openRoom) !== null
                  ? ` · ⏱ ${t('roomBoard.minutesShort', { defaultValue: '{{minutes}} min', minutes: cleaningMinutes(openRoom) })}`
                  : ''}
              </ThemedText>
              <ThemedText type="smallBold">{t('roomBoard.status')}</ThemedText>
              {openRoom.cleaning_status === 'IN_PROGRESS' || openRoom.cleaning_status === 'INSPECTION' ? (
                <ThemedText type="small" themeColor="textSecondary">{statusLabel(openRoom)} · {t('roomPlan.flowOnly')}</ThemedText>
              ) : (
                <View style={styles.options}>
                  {MANAGER_STATUSES.map((st) => {
                    const on = openRoom.cleaning_status === st;
                    return (
                      <Pressable
                        key={st}
                        testID={`status-${st}`}
                        disabled={!editable || busy || on}
                        onPress={() => void setStatus(openRoom.room_id, st)}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: on, disabled: !editable || busy }}
                        style={[styles.option, { borderColor: on ? theme.primary : theme.border, backgroundColor: on ? theme.primarySubtle : theme.backgroundElement }, (!editable || busy) && styles.disabled]}
                      >
                        <ThemedText type="small" style={on ? { color: theme.primary, fontWeight: '600' } : undefined}>{t(`housekeeping.status.${st}`)}</ThemedText>
                      </Pressable>
                    );
                  })}
                </View>
              )}

              <ThemedText type="smallBold">{t('roomPlan.assignedTo')}</ThemedText>
              {!isAssignable(openRoom) ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {openRoom.assigned_to ? `${openRoom.assigned_to.name} · ` : ''}{t('roomPlan.startedCannotMove')}
                </ThemedText>
              ) : (
                <View style={styles.options}>
                  {[{ id: null as string | null, name: t('roomPlan.open') }, ...staff].map((s2) => {
                    const on = (openRoom.assigned_to?.id ?? null) === s2.id;
                    return (
                      <Pressable
                        key={s2.id ?? 'open'}
                        testID={`assign-${s2.id ?? 'open'}`}
                        disabled={!canAssign || busy || on}
                        onPress={() => void assign([openRoom.number], s2.id)}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: on, disabled: !canAssign || busy }}
                        style={[styles.option, { borderColor: on ? theme.primary : theme.border, backgroundColor: on ? theme.primarySubtle : theme.backgroundElement }, (!canAssign || busy) && styles.disabled]}
                      >
                        <ThemedText type="small" style={on ? { color: theme.primary, fontWeight: '600' } : undefined}>{s2.name}</ThemedText>
                      </Pressable>
                    );
                  })}
                </View>
              )}
              {openRoom.assigned_to && openRoom.assignee_on_shift === false ? (
                <ThemedText type="small" style={{ color: theme.warning }}>{t('roomPlan.assigneeOffShift', { name: openRoom.assigned_to.name })}</ThemedText>
              ) : null}
              {staff.length === 0 && isAssignable(openRoom) ? (
                <ThemedText type="small" themeColor="textSecondary">{t('roomPlan.nobodyOnShift')}</ThemedText>
              ) : null}

              <ThemedText type="smallBold">{t('roomPlan.time')}</ThemedText>
              {openRoom.actual_minutes !== null && openRoom.actual_minutes !== undefined ? (
                <ThemedText type="small">{t('roomPlan.tookOfIdeal', { actual: openRoom.actual_minutes, ideal: idealOf(openRoom) })}</ThemedText>
              ) : null}
              {openRoom.too_fast ? (
                <ThemedText type="smallBold" style={{ color: theme.warning }}>{t('housekeeping.tooFast')}</ThemedText>
              ) : null}
              <View style={styles.minutesRow}>
                <View style={styles.minutesInput}>
                  <Input label={t('roomPlan.idealMinutes')} value={roomMinutes} onChangeText={setRoomMinutes} keyboardType="number-pad" />
                </View>
                <Button
                  label={t('common.save')}
                  variant="secondary"
                  disabled={busy || validMinutes(roomMinutes) === null || validMinutes(roomMinutes) === idealOf(openRoom)}
                  onPress={() => void saveMinutes([openRoom.number], validMinutes(roomMinutes)!)}
                />
              </View>
              <ThemedText type="small" themeColor="textSecondary">{t('roomPlan.minutesHint')}</ThemedText>

              <ThemedText type="smallBold">{t('housekeeping.occupancyFor', { room: openRoom.number })}</ThemedText>
              {!editable ? <ThemedText type="small" themeColor="textSecondary">{t('housekeeping.readOnlyDay')}</ThemedText> : null}
              <View style={styles.options}>
                {OCCUPANCIES.map((o) => {
                  const on = occupancyOf(openRoom) === o;
                  return (
                    <Pressable
                      key={o}
                      disabled={!editable}
                      onPress={() => {
                        setEdits((prev) => ({ ...prev, [openRoom.room_id]: o }));
                        setOpenRoomId(null);
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on, disabled: !editable }}
                      style={[
                        styles.option,
                        { borderColor: on ? theme.primary : theme.border, backgroundColor: on ? theme.primarySubtle : theme.backgroundElement },
                        !editable && styles.disabled,
                      ]}
                    >
                      <ThemedText type="small" style={on ? { color: theme.primary, fontWeight: '600' } : undefined}>
                        {t(`housekeeping.occupancy.${o}`)}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
        </BottomSheet>
        {selecting ? (
          <View style={[styles.selectBar, { backgroundColor: theme.backgroundElement, borderColor: theme.primary, paddingBottom: LAUNCHER_CLEARANCE + insets.bottom }]}>
            <View style={styles.toolbar}>
              <ThemedText type="smallBold">{t('roomPlan.selectedCount', { count: picked.length })}</ThemedText>
              <Button
                label={t('roomPlan.selectShown')}
                variant="ghost"
                onPress={() => setPicked(allRooms.filter((r) => matchesFilter(r, filter)).map((r) => r.number))}
              />
              {picked.length ? <Button label={t('roomPlan.clear')} variant="ghost" onPress={() => setPicked([])} /> : null}
            </View>
            <SelectSheet
              label={t('roomPlan.assignTo')}
              placeholder={staff.length ? t('roomPlan.pickCleaner') : t('roomPlan.nobodyOnShift')}
              value={null}
              disabled={!picked.length || busy || !canAssign}
              options={[...staff.map((s2) => ({ value: s2.id, label: s2.name })), { value: '__open', label: t('roomPlan.makeOpen') }]}
              onChange={(v) => void assign(picked, v === '__open' ? null : v)}
            />
            <View style={styles.minutesRow}>
              <View style={styles.minutesInput}>
                <Input label={t('roomPlan.idealMinutes')} value={bulkMinutes} onChangeText={setBulkMinutes} keyboardType="number-pad" />
              </View>
              <Button
                label={t('roomPlan.setMinutes')}
                disabled={!picked.length || busy || validMinutes(bulkMinutes) === null}
                onPress={() => void saveMinutes(picked, validMinutes(bulkMinutes)!)}
              />
            </View>
          </View>
        ) : null}
        {changed > 0 && editable && !selecting ? (
          <View style={[styles.footer, { paddingBottom: LAUNCHER_CLEARANCE + insets.bottom }]}>
            <Button label={t('housekeeping.discard')} variant="ghost" onPress={() => setEdits({})} />
            <Button
              label={t('housekeeping.saveOccupancy', { count: changed })}
              onPress={() => void save()}
              loading={saving}
            />
          </View>
        ) : null}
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
    maxWidth: MaxContentWidth,
    width: '100%',
    alignSelf: 'center',
    // The last row of tiles must scroll clear of the Save bar and Orla.
    paddingBottom: LAUNCHER_CLEARANCE + Spacing.six * 2,
  },
  dayRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two },
  floor: { gap: Spacing.two },
  floorHead: { gap: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one, borderWidth: 1, borderRadius: Radius.full, paddingHorizontal: Spacing.three, paddingVertical: Spacing.one },
  // Same geometry as the worker/checker tiles: a wrapping grid, >= 44pt.
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  tile: { width: 112, minHeight: 96, borderWidth: 2, borderRadius: Radius.md, padding: Spacing.two, gap: 2 },
  tileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tileNumber: { fontSize: 18 },
  tilePicked: { borderWidth: 3 },
  loadRow: { gap: 4 },
  loadHead: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.two },
  loadName: { flexShrink: 1, fontWeight: '600' },
  bar: { height: 8, borderRadius: 4, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 4 },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.two },
  minutesRow: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.two },
  minutesInput: { width: 140 },
  timesCard: { gap: Spacing.one },
  selectBar: { gap: Spacing.two, padding: Spacing.three, borderTopWidth: 2 },
  changedDot: { width: 8, height: 8, borderRadius: 4 },
  sheet: { gap: Spacing.three },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  option: { borderWidth: 1.5, borderRadius: Radius.full, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  disabled: { opacity: 0.5 },
  paste: { minHeight: 120, textAlignVertical: 'top' },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.two,
    padding: Spacing.three,
  },
});
