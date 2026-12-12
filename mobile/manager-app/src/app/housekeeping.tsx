import { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import useSWR from 'swr';

import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  MaxContentWidth,
  ScreenHeader,
  SelectSheet,
  SkeletonList,
  Spacing,
  ThemedText,
  ThemedView,
  api,
  translateApiError,
  useToast,
  type BadgeTone,
  type BoardRoom,
  type RoomCleaningStatus,
  type RoomOccupancy,
} from '@hotel-crm/mobile-shared';

import { BackLink } from '@/components/BackLink';
import { parseRoomList } from '@/lib/room-list';
import { todayInBerlin } from '@/lib/today';

const OCCUPANCIES: RoomOccupancy[] = ['DEPARTURE', 'STAYOVER', 'DEPARTURE_ARRIVAL', 'ARRIVAL', 'OCCUPIED', 'VACANT'];

const STATUS_TONE: Record<RoomCleaningStatus, BadgeTone> = {
  UNCLEAN: 'warning',
  IN_PROGRESS: 'primary',
  INSPECTION: 'primary',
  CLEAN: 'success',
  DND: 'neutral',
  OUT_OF_ORDER: 'danger',
  OUT_OF_SERVICE: 'danger',
  NO_SERVICE: 'neutral',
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
              {data.floors.map((floor) => (
                <Card key={floor.id} style={styles.floor}>
                  <ThemedText type="smallBold">{floor.name}</ThemedText>
                  <ThemedText themeColor="textSecondary">
                    {t('housekeeping.floorCounts', {
                      dep: floor.counts.departures,
                      stay: floor.counts.stayovers,
                      arr: floor.counts.arrivals,
                      unclean: floor.counts.unclean,
                      insp: floor.counts.inspection,
                    })}
                  </ThemedText>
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
                  {floor.rooms.map((room) => (
                    <View key={room.room_id} style={styles.roomRow}>
                      <View style={styles.roomHead}>
                        <ThemedText type="smallBold">{room.number}</ThemedText>
                        <Badge
                          label={
                            room.cleaning_status
                              ? t(`housekeeping.status.${room.cleaning_status}`)
                              : t('housekeeping.notSet')
                          }
                          tone={room.cleaning_status ? STATUS_TONE[room.cleaning_status] : 'neutral'}
                        />
                        {room.cleaned_by ? (
                          <ThemedText themeColor="textSecondary" numberOfLines={1} style={styles.cleaner}>
                            {room.cleaned_by.name}
                          </ThemedText>
                        ) : null}
                      </View>
                      <SelectSheet
                        label={t('housekeeping.occupancyFor', { room: room.number })}
                        value={occupancyOf(room)}
                        disabled={!editable}
                        placeholder={t('housekeeping.notSet')}
                        options={occupancyOptions}
                        onChange={(o) => setEdits((prev) => ({ ...prev, [room.room_id]: o }))}
                      />
                    </View>
                  ))}
                </Card>
              ))}
            </>
          )}
        </ScrollView>
        {changed > 0 && editable ? (
          <View style={styles.footer}>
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
    paddingBottom: Spacing.six * 2,
  },
  dayRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two },
  floor: { gap: Spacing.two },
  roomRow: { gap: Spacing.one },
  roomHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  cleaner: { flexShrink: 1 },
  paste: { minHeight: 120, textAlignVertical: 'top' },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.two,
    padding: Spacing.three,
  },
});
