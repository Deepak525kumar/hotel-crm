import { useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { ORLA_CLEARANCE } from '@/components/ChatLauncher';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { NotificationBell } from '@/components/NotificationBell';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Card, SectionHeader } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { cleaningMinutes, isReservedForOther, isSentBackToMe, orderBoard } from '@/lib/room-board-order';
import { elapsedMinutes, idealOf, timeTone } from '@/lib/room-plan';
import { statusTone, type TileTone } from '@/lib/room-board-style';
import type { Board, BoardRoom } from '@/types/api';

type Translate = ReturnType<typeof useTranslation>['t'];

export function statusText(r: BoardRoom, t: Translate): string {
  return r.cleaning_status
    ? t(`housekeeping.status.${r.cleaning_status}`)
    : t('roomBoard.statusUnknown', 'No status');
}

export function occupancyText(r: BoardRoom, t: Translate): string {
  return r.occupancy ? t(`housekeeping.occupancy.${r.occupancy}`) : t('roomBoard.occupancyUnknown', 'Occupancy not set');
}

/**
 * The room board as a housekeeper sees it (ROOM_BOARD_PLAN step 4): rooms I
 * am cleaning, then rooms to clean (departures first), then the rest by
 * floor. Tapping a tile opens the room, where Start/Finish live -- actions
 * are deliberately not on the tile, so a scroll in a corridor cannot claim a
 * room by accident.
 */
export function RoomBoard({ board, onRefresh }: { board: Board; onRefresh: () => Promise<unknown> }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);
  const ordered = orderBoard(board);
  // The live timer on a room I am cleaning moves every 30 s; nothing ticks
  // when no room of mine is in progress.
  const cleaning = ordered.mine.some((r) => r.mine && r.cleaning_status === 'IN_PROGRESS');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!cleaning) return;
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [cleaning]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const fills: Record<TileTone, { bg: string; fg: string; border: string }> = {
    danger: { bg: theme.dangerSubtle, fg: theme.danger, border: theme.danger },
    warning: { bg: theme.warningSubtle, fg: theme.warning, border: theme.warning },
    primary: { bg: theme.primarySubtle, fg: theme.primary, border: theme.primary },
    success: { bg: theme.successSubtle, fg: theme.success, border: theme.success },
    neutral: { bg: theme.backgroundSelected, fg: theme.textSecondary, border: theme.border },
    unknown: { bg: theme.backgroundElement, fg: theme.textSecondary, border: theme.border },
  };

  const tile = (r: BoardRoom) => {
    const rework = isSentBackToMe(r);
    // A sent-back room reads as rework in red, whatever its board status.
    const fill = fills[rework ? 'danger' : statusTone(r.cleaning_status)];
    const status = rework ? `↺ ${t('roomBoard.reworkNeeded', 'Rework needed')}` : statusText(r, t);
    const occupancy = occupancyText(r, t);
    const ideal = idealOf(r);
    const live = r.mine && r.cleaning_status === 'IN_PROGRESS' ? elapsedMinutes(r.cleaning_started_at, now) : null;
    const done = r.actual_minutes ?? cleaningMinutes(r);
    const shown = live ?? done;
    const over = shown !== null && timeTone(shown, ideal) === 'over';
    const locked = r.cleaning_status === 'UNCLEAN' && !r.cleaned_by && isReservedForOther(r);
    return (
      <Pressable
        key={r.room_day_id ?? r.room_id}
        testID={`room-tile-${r.number}`}
        onPress={() => router.push(`/room/${r.room_id}` as never)}
        accessibilityRole="button"
        accessibilityLabel={t('roomBoard.tileLabel', { defaultValue: 'Room {{room}}, {{status}}, {{occupancy}}', room: r.number, status, occupancy })}
        accessibilityHint={t('roomBoard.openHint', 'Opens the room')}
        style={({ pressed }) => [
          styles.tile,
          { backgroundColor: fill.bg, borderColor: fill.border, opacity: pressed ? 0.7 : locked ? 0.6 : 1 },
        ]}
      >
        <View style={styles.tileTop}>
          <ThemedText type="smallBold" style={[styles.tileNumber, { color: theme.text }]} numberOfLines={1}>
            {r.number}
          </ThemedText>
          {r.assigned_to_me ? (
            <View style={[styles.mineBadge, { backgroundColor: theme.primary }]}>
              <ThemedText type="small" style={{ color: theme.onPrimary, fontWeight: '600' }}>{t('roomPlan.mine')}</ThemedText>
            </View>
          ) : locked ? (
            <ThemedText type="small" accessibilityLabel={t('roomPlan.lockedFor', { name: r.assigned_to!.name })}>🔒</ThemedText>
          ) : null}
        </View>
        <ThemedText type="small" style={{ color: fill.fg }} numberOfLines={1}>
          {status}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
          {occupancy}
        </ThemedText>
        {r.mine ? (
          <ThemedText type="small" style={{ color: theme.primary }} numberOfLines={1}>
            {t('roomBoard.you')}
          </ThemedText>
        ) : r.cleaned_by && r.cleaning_status === 'IN_PROGRESS' ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {r.cleaned_by.name}
          </ThemedText>
        ) : locked ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {t('roomPlan.lockedFor', { name: r.assigned_to!.name })}
          </ThemedText>
        ) : null}
        <View style={[styles.timeChip, { backgroundColor: over ? theme.warningSubtle : theme.backgroundElement }]}>
          <ThemedText type="small" testID={`time-${r.number}`} style={{ color: over ? theme.warning : theme.textSecondary, fontWeight: over ? '600' : undefined }} numberOfLines={1}>
            ⏱ {shown !== null ? t('roomPlan.actualOfIdeal', { actual: shown, ideal }) : t('roomBoard.minutesShort', { minutes: ideal })}
          </ThemedText>
        </View>
      </Pressable>
    );
  };

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <View style={styles.headerRow}>
          <View style={styles.headerText}>
            <ThemedText type="title">{t('roomBoard.title', 'Rooms')}</ThemedText>
            {board.hotel ? (
              <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                {board.hotel.name}
              </ThemedText>
            ) : null}
          </View>
          <NotificationBell />
        </View>
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
        >
          <SectionHeader title={t('roomBoard.myRooms', 'My rooms')} />
          {ordered.mine.length > 0 ? (
            <View style={styles.grid}>{ordered.mine.map(tile)}</View>
          ) : (
            <Card>
              <ThemedText type="small" themeColor="textSecondary">
                {t('roomBoard.noMyRooms', 'You are not cleaning a room. Tap a room to start.')}
              </ThemedText>
            </Card>
          )}

          {ordered.toClean.length > 0 ? (
            <>
              <SectionHeader title={t('roomBoard.toClean', 'To clean')} />
              <View style={styles.grid}>{ordered.toClean.map(tile)}</View>
            </>
          ) : null}

          {ordered.reserved.length > 0 ? (
            <>
              <SectionHeader title={t('roomPlan.othersRooms')} />
              <View style={styles.grid}>{ordered.reserved.map(tile)}</View>
            </>
          ) : null}

          {ordered.floors.map((f) => (
            <View key={f.id} style={styles.floor}>
              <SectionHeader title={f.name} />
              <View style={styles.grid}>{f.rooms.map(tile)}</View>
            </View>
          ))}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
    gap: Spacing.two,
  },
  headerText: { flex: 1 },
  content: { paddingHorizontal: Spacing.three, paddingBottom: ORLA_CLEARANCE, gap: Spacing.two },
  floor: { gap: Spacing.two },
  // Wrapping grid, not fixed columns: on a 320pt phone this gives three
  // tiles a row, on larger phones four or five, with no width maths.
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  tile: {
    // >= 44pt in both directions (accessibility target) with room for four lines.
    // Two a row on a phone (owner, 2026-12-15: bigger cards with the ideal
    // time and who the room is for), three or more on a tablet.
    width: '48%',
    maxWidth: 200,
    minHeight: 112,
    borderWidth: 2,
    borderRadius: Radius.md,
    padding: Spacing.two,
    gap: 2,
  },
  tileNumber: { fontSize: 22 },
  tileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.one },
  mineBadge: { borderRadius: Radius.full, paddingHorizontal: Spacing.two, paddingVertical: 1 },
  timeChip: { alignSelf: 'flex-start', borderRadius: Radius.full, paddingHorizontal: Spacing.two, paddingVertical: 2, marginTop: 2 },
});
