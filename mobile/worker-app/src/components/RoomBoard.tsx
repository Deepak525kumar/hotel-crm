import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { NotificationBell } from '@/components/NotificationBell';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Card, SectionHeader } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { cleaningMinutes, isSentBackToMe, orderBoard } from '@/lib/room-board-order';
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
    const minutes = cleaningMinutes(r);
    return (
      <Pressable
        key={r.room_id}
        onPress={() => router.push(`/room/${r.room_id}` as never)}
        accessibilityRole="button"
        accessibilityLabel={t('roomBoard.tileLabel', { defaultValue: 'Room {{room}}, {{status}}, {{occupancy}}', room: r.number, status, occupancy })}
        accessibilityHint={t('roomBoard.openHint', 'Opens the room')}
        style={({ pressed }) => [
          styles.tile,
          { backgroundColor: fill.bg, borderColor: fill.border, opacity: pressed ? 0.7 : 1 },
        ]}
      >
        <ThemedText type="smallBold" style={[styles.tileNumber, { color: theme.text }]} numberOfLines={1}>
          {r.number}
        </ThemedText>
        <ThemedText type="small" style={{ color: fill.fg }} numberOfLines={1}>
          {status}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
          {occupancy}
        </ThemedText>
        {r.mine ? (
          <ThemedText type="small" style={{ color: theme.primary }} numberOfLines={1}>
            {t('roomBoard.you', 'You')}
          </ThemedText>
        ) : r.cleaned_by && r.cleaning_status === 'IN_PROGRESS' ? (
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
  content: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.six, gap: Spacing.two },
  floor: { gap: Spacing.two },
  // Wrapping grid, not fixed columns: on a 320pt phone this gives three
  // tiles a row, on larger phones four or five, with no width maths.
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  tile: {
    // >= 44pt in both directions (accessibility target) with room for four lines.
    width: 88,
    minHeight: 72,
    borderWidth: 2,
    borderRadius: Radius.md,
    padding: Spacing.two,
    gap: 2,
  },
  tileNumber: { fontSize: 18 },
});
