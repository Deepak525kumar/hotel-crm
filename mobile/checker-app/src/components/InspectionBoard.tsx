import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { BackLink } from '@/components/BackLink';
import { ORLA_CLEARANCE } from '@/components/ChatLauncher';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { SectionHeader } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { cleaningMinutes, isBoardCheckable, orderInspectionBoard } from '@/lib/board-inspection';
import { idealOf } from '@/lib/room-plan';
import { calendarTimeOf } from '@/lib/calendar-dates';
import type { Board, BoardRoom } from '@/types/api';
import { formatDayLabel } from '@/lib/display-dates';

/**
 * Rooms waiting for a check (ROOM_BOARD_PLAN step 5): by floor, oldest
 * finished first. Each tile names who cleaned it and when (Berlin time).
 *
 * A tile logged by hand on the old typed screen cannot be checked by
 * room_day_id (see isBoardCheckable), so it opens the old room picker, which
 * links that check by room_log_id instead. The "not on this list" link is
 * always there for a room a cleaner never logged at all.
 */
/** "2026-12-14" -> "Mon 14 Dec" in the app language, Berlin calendar day. */
export function carriedDayLabel(day: string, lang?: string): string {
  return formatDayLabel(day.slice(0, 10), lang);
}

export function InspectionBoard({ board, onRefresh }: { board: Board; onRefresh: () => Promise<unknown> }) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);
  const floors = orderInspectionBoard(board);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const tile = (r: BoardRoom) => {
    const name = r.cleaned_by?.name ?? t('roomCheck.unknownCleaner', 'Unknown cleaner');
    // A room left waiting from an earlier day (owner report 2026-12-15, the
    // inspection "deadlock") shows that day in front of the time, with an
    // amber edge, so the checker sees it is overdue and takes it first.
    const carried = r.carried_over_from ? carriedDayLabel(r.carried_over_from, i18n.language) : null;
    const clock = r.cleaning_finished_at ? calendarTimeOf(r.cleaning_finished_at) : '';
    const time = carried ? `${carried}${clock ? ` ${clock}` : ''}` : clock;
    const open = () => {
      if (isBoardCheckable(r)) router.push(`/inspection/room/${r.room_day_id}` as never);
      else router.push('/inspection/select-room');
    };
    return (
      <Pressable
        // room_day_id: the same room can wait from yesterday AND today.
        key={r.room_day_id ?? r.room_id}
        testID={`room-tile-${r.number}`}
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel={t('roomCheck.tileLabel', { defaultValue: 'Room {{room}}, cleaned by {{name}} at {{time}}', room: r.number, name, time })}
        style={({ pressed }) => [
          styles.tile,
          // INSPECTION's colour on every board (worker, manager, web): teal, not
          // amber -- amber means "being cleaned" (review 2026-12-14).
          { backgroundColor: theme.primarySubtle, borderColor: carried ? theme.warning : theme.primary, opacity: pressed ? 0.7 : 1 },
        ]}
      >
        <ThemedText type="smallBold" style={[styles.tileNumber, { color: theme.text }]} numberOfLines={1}>
          {r.number}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
          {name}
        </ThemedText>
        {time ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {time}
            {/* Time taken against the manager's ideal (owner, 2026-12-15). */}
            {(r.actual_minutes ?? cleaningMinutes(r)) !== null
              ? ` · ⏱ ${t('roomPlan.actualOfIdeal', { actual: r.actual_minutes ?? cleaningMinutes(r), ideal: idealOf(r) })}`
              : ''}
          </ThemedText>
        ) : null}
        {/* Finished in under a quarter of the ideal time (owner D10/D23,
            2026-12-20): a prompt to look closely, not a refusal. */}
        {r.too_fast ? (
          <ThemedText type="small" numberOfLines={1} testID={`too-fast-${r.number}`} style={{ color: theme.warning }}>
            ⚠ {t('housekeeping.tooFast')}
          </ThemedText>
        ) : null}
      </Pressable>
    );
  };

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <BackLink />
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: ORLA_CLEARANCE }]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
        >
          <ThemedText type="title" accessibilityRole="header">
            {t('roomCheck.title', 'Rooms to check')}
          </ThemedText>
          {board.hotel ? (
            <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
              {board.hotel.name}
            </ThemedText>
          ) : null}
          {floors.length === 0 ? (
            <ThemedText themeColor="textSecondary" style={styles.empty}>
              {t('roomCheck.nothingWaiting')}
            </ThemedText>
          ) : null}
          {floors.map((f) => (
            <View key={f.id} style={styles.floor}>
              <SectionHeader title={f.name} />
              <View style={styles.grid}>{f.rooms.map(tile)}</View>
            </View>
          ))}
          <Pressable onPress={() => router.push('/inspection/select-room')} accessibilityRole="link" style={styles.link}>
            <ThemedText type="small" style={{ color: theme.primary }}>
              {t('roomCheck.notListed', 'Room not on this list? Use the room picker')}
            </ThemedText>
          </Pressable>
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1 },
  content: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.six, gap: Spacing.two },
  floor: { gap: Spacing.two },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  // Same tile geometry as worker-app's RoomBoard: >= 44pt both ways.
  tile: { width: 96, minHeight: 72, borderWidth: 2, borderRadius: Radius.md, padding: Spacing.two, gap: 2 },
  tileNumber: { fontSize: 18 },
  link: { paddingVertical: Spacing.two },
  empty: { paddingVertical: Spacing.four, textAlign: 'center' },
});
