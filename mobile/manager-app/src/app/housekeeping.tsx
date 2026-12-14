import { useEffect, useMemo, useRef, useState } from 'react';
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
  type BoardRoom,
  type RoomOccupancy,
} from '@hotel-crm/mobile-shared';

import { BackLink } from '@/components/BackLink';
import { LAUNCHER_CLEARANCE } from '@/components/ChatLauncher';
import { boardTotals, cleaningMinutes, tileTone, type TileTone } from '@/lib/manager-board';
import { parseRoomList } from '@/lib/room-list';
import { todayInBerlin } from '@/lib/today';

const OCCUPANCIES: RoomOccupancy[] = ['DEPARTURE', 'STAYOVER', 'DEPARTURE_ARRIVAL', 'ARRIVAL', 'OCCUPIED', 'VACANT'];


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
 * Status changes and deactivating rooms are left to the web for now: a phone
 * at the front desk needs occupancy first, and every extra control on a
 * hundred-row list is something to mis-tap.
 */
export default function Housekeeping() {
  const { t } = useTranslation();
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
    setDay(next);
  };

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
    const minutes = cleaningMinutes(r);
    const changedHere = edits[r.room_id] !== undefined;
    return (
      <Pressable
        key={r.room_id}
        testID={`room-tile-${r.number}`}
        onPress={() => setOpenRoomId(r.room_id)}
        accessibilityRole="button"
        accessibilityLabel={`${r.number}, ${statusLabel(r)}, ${occupancyLabel(r)}`}
        style={({ pressed }) => [styles.tile, { backgroundColor: fill.bg, borderColor: fill.border, opacity: pressed ? 0.7 : 1 }]}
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
        {minutes !== null ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            ⏱ {t('roomBoard.minutesShort', { defaultValue: '{{minutes}} min', minutes })}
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
              value={activeHotel}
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
            <ThemedText type="smallBold" accessibilityLabel={t('housekeeping.dayValue', { day })}>{day}</ThemedText>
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
            <EmptyState title={t('housekeeping.pickHotel')} />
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
              {/* Whole-hotel summary, as chips in the board's own colours. */}
              <View style={styles.chips}>
                {(
                  [
                    ['danger', 'UNCLEAN', totals.unclean],
                    ['warning', 'IN_PROGRESS', totals.inProgress],
                    ['primary', 'INSPECTION', totals.inspection],
                    ['success', 'CLEAN', totals.clean],
                  ] as const
                ).map(([tone, status, n]) => (
                  <View key={status} style={[styles.chip, { backgroundColor: fills[tone].bg, borderColor: fills[tone].border }]}>
                    <ThemedText type="smallBold" style={{ color: fills[tone].fg }}>
                      {n}
                    </ThemedText>
                    <ThemedText type="small" style={{ color: fills[tone].fg }}>
                      {t(`housekeeping.status.${status}`)}
                    </ThemedText>
                  </View>
                ))}
              </View>

              {data.floors.map((floor) => (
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
                  <View style={styles.grid}>{floor.rooms.map(tile)}</View>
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
        {changed > 0 && editable ? (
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
  tile: { width: 96, minHeight: 80, borderWidth: 2, borderRadius: Radius.md, padding: Spacing.two, gap: 2 },
  tileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tileNumber: { fontSize: 18 },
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
