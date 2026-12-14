import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { BackLink } from '@/components/BackLink';
import { occupancyText, statusText } from '@/components/RoomBoard';
import { ReworkPanel } from '@/components/ReworkPanel';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Badge, Button, Card } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useRoomBoard } from '@/hooks/use-room-board';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/lib/api';
import { translateApiError } from '@/lib/api-error-i18n';
import { calendarTimeOf } from '@/lib/calendar-dates';
import { allowedActions, cleaningMinutes, findRoom, impliedTask } from '@/lib/room-board-order';
import { statusTone } from '@/lib/room-board-style';
import { elapsedMinutes, idealOf, timeTone } from '@/lib/room-plan';

type Action = 'start' | 'cancel' | 'finish' | 'dnd';

/**
 * One room on the board (ROOM_BOARD_PLAN step 4). Read from the board the
 * Rooms tab already holds (same SWR key), so opening a room costs no request.
 *
 * Owner decisions this follows (2026-12-13): the cleaner picks the room --
 * Start claims it, and a second cleaner is refused by the server naming the
 * holder, which is shown verbatim; Finish sends the room to INSPECTION and
 * the server writes the RoomLog; photos and issues are not part of this flow.
 * Every action re-reads the board afterwards, whether it worked or not: a
 * refusal usually means the board here is stale.
 */
export default function RoomDetailScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const rb = useRoomBoard();
  const [busy, setBusy] = useState<Action | null>(null);
  const found = findRoom(rb.board, String(id));
  // The live timer moves every 30 s while I am cleaning this room.
  const cleaningNow = !!found && found.room.mine && found.room.cleaning_status === 'IN_PROGRESS';
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!cleaningNow) return;
    const id2 = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id2);
  }, [cleaningNow]);

  const run = async (action: Action) => {
    if (!found) return;
    const roomId = found.room.room_id;
    setBusy(action);
    try {
      if (action === 'start') await api.housekeeping.start(roomId);
      else if (action === 'cancel') await api.housekeeping.cancel(roomId);
      else if (action === 'finish') await api.housekeeping.finish(roomId);
      else await api.housekeeping.setStatus(roomId, { status: 'DND' });
    } catch (error) {
      // The server's message is the point -- "already being cleaned by
      // <name>" tells the cleaner who to talk to.
      Alert.alert(t('roomBoard.actionFailed', 'That did not work'), translateApiError(error, t));
    } finally {
      await rb.refresh().catch(() => undefined);
      setBusy(null);
    }
  };

  const confirmFinish = () => {
    if (!found) return;
    Alert.alert(
      t('roomBoard.finishTitle', { defaultValue: 'Finish room {{room}}?', room: found.room.number }),
      t('roomBoard.finishBody', 'The room goes to the checker for inspection.'),
      [
        { text: t('common.cancel', 'Cancel'), style: 'cancel' },
        { text: t('roomBoard.finish', 'Finish'), onPress: () => void run('finish') },
      ]
    );
  };

  if (!found) {
    return (
      <ThemedView style={styles.container}>
        <SafeAreaView style={styles.safeArea}>
          <View style={styles.content}>
            <BackLink />
            {rb.settled ? (
              <ThemedText type="small" themeColor="textSecondary">
                {t('roomBoard.notFound', 'This room is not on today’s board.')}
              </ThemedText>
            ) : (
              <ActivityIndicator color={theme.text} />
            )}
          </View>
        </SafeAreaView>
      </ThemedView>
    );
  }

  const { room, floor } = found;
  const allowed = allowedActions(room);
  const task = impliedTask(room.occupancy);
  const taskLabel =
    task === 'full'
      ? t('roomBoard.taskFull', 'Full clean')
      : task === 'light'
        ? t('roomBoard.taskLight', 'Light clean')
        : t('roomBoard.taskNone', 'No cleaning planned');

  // Separate strings for "you", not a name slotted into the same sentence:
  // German and Arabic inflect the verb for the second person.
  let who: string | null = null;
  const by = room.cleaned_by;
  if (by && room.cleaning_status === 'IN_PROGRESS' && room.cleaning_started_at) {
    const time = calendarTimeOf(room.cleaning_started_at);
    who = room.mine
      ? t('roomBoard.cleaningSinceYou', { defaultValue: 'You started cleaning at {{time}}', time })
      : t('roomBoard.cleaningSince', { defaultValue: 'Being cleaned by {{name}} since {{time}}', name: by.name, time });
  } else if (by && room.cleaning_finished_at) {
    const time = calendarTimeOf(room.cleaning_finished_at);
    who = room.mine
      ? t('roomBoard.cleanedAtYou', { defaultValue: 'You finished cleaning at {{time}}', time })
      : t('roomBoard.cleanedAt', { defaultValue: 'Cleaned by {{name}} at {{time}}', name: by.name, time });
  }

  const ideal = idealOf(room);
  const live = cleaningNow ? elapsedMinutes(room.cleaning_started_at, now) : null;
  const done = room.actual_minutes ?? cleaningMinutes(room);
  const over = (live ?? done) !== null && timeTone((live ?? done)!, ideal) === 'over';

  const row = (label: string, value: string) => (
    <View style={styles.row} accessible accessibilityLabel={`${label}: ${value}`}>
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
      <ThemedText type="smallBold">{value}</ThemedText>
    </View>
  );

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <ScrollView contentContainerStyle={styles.content}>
          <BackLink />
          {/* Header card (owner, 2026-12-15: a clearer room screen): the
              number big, its status as a badge, then what to do and for whom. */}
          <Card>
            <View style={styles.header}>
              <ThemedText type="title" accessibilityRole="header">
                {t('roomBoard.roomTitle', { room: room.number })}
              </ThemedText>
              <Badge label={statusText(room, t)} tone={toneOf(statusTone(room.cleaning_status))} />
            </View>
            {row(t('roomBoard.floor'), floor)}
            {row(t('roomBoard.occupancy'), occupancyText(room, t))}
            {row(t('roomBoard.task'), taskLabel)}
            {row(
              t('roomPlan.assignedTo'),
              room.assigned_to_me ? t('roomBoard.you') : room.assigned_to ? room.assigned_to.name : t('roomPlan.open')
            )}
            {who ? (
              <ThemedText type="small" themeColor="textSecondary">
                {who}
              </ThemedText>
            ) : null}
            {room.note ? (
              <ThemedText type="small" themeColor="textSecondary">
                {room.note}
              </ThemedText>
            ) : null}
          </Card>

          {/* Time card: the ideal the manager set, the live clock against it
              while cleaning (amber past it, never a block), the result after. */}
          <View
            testID="room-time"
            style={[styles.timeCard, { backgroundColor: over ? theme.warningSubtle : theme.primarySubtle, borderColor: over ? theme.warning : theme.primary }]}
          >
            <ThemedText type="small" themeColor="textSecondary">{t('roomPlan.idealTime')}</ThemedText>
            <ThemedText type="subtitle" style={{ color: over ? theme.warning : theme.primary }}>
              {live !== null
                ? t('roomPlan.actualOfIdeal', { actual: live, ideal })
                : done !== null
                  ? t('roomPlan.tookOfIdeal', { actual: done, ideal })
                  : t('roomBoard.minutesShort', { minutes: ideal })}
            </ThemedText>
          </View>

          {allowed.reserved && room.assigned_to ? (
            <Card>
              <ThemedText type="small">🔒 {t('roomPlan.lockedExplain', { name: room.assigned_to.name })}</ThemedText>
            </Card>
          ) : null}

          {allowed.sentBack && room.rework_assignment_id ? (
            // Owner 2026-12-14: the rework is done right here, not through
            // Schedule -> shift -> rework.
            <ReworkPanel
              id={room.rework_assignment_id}
              onDone={() => {
                Alert.alert(t('common.submitted'), t('quality.reworkDone', { when: '' }).trim());
                void rb.refresh();
              }}
            />
          ) : allowed.sentBack ? (
            // An older server sends no rework id: the old route still works.
            <Card>
              <ThemedText type="small">
                {t('roomBoard.sentBack', 'A checker sent this room back. Redo it through your rework task.')}
              </ThemedText>
              <Button variant="secondary" label={t('roomBoard.openRework', 'Open my rework tasks')} onPress={() => router.push('/(app)/shifts')} />
            </Card>
          ) : null}

          <View style={styles.actions}>
            {allowed.start ? (
              <Button label={t('roomBoard.start', 'Start')} onPress={() => void run('start')} loading={busy === 'start'} disabled={busy !== null} />
            ) : null}
            {allowed.finish ? (
              <Button label={t('roomBoard.finish', 'Finish')} onPress={confirmFinish} loading={busy === 'finish'} disabled={busy !== null} />
            ) : null}
            {allowed.cancel ? (
              <Button
                variant="secondary"
                label={t('roomBoard.cancelStart', 'Undo start')}
                accessibilityHint={t('roomBoard.cancelStartHint', 'Releases the room so someone else can clean it')}
                onPress={() => void run('cancel')}
                loading={busy === 'cancel'}
                disabled={busy !== null}
              />
            ) : null}
            {allowed.dnd ? (
              <Button variant="ghost" label={t('roomBoard.dnd', 'Do not disturb')} onPress={() => void run('dnd')} loading={busy === 'dnd'} disabled={busy !== null} />
            ) : null}
          </View>
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

// The board's tile tones, mapped onto the Badge's tones.
function toneOf(tone: ReturnType<typeof statusTone>): 'neutral' | 'primary' | 'success' | 'warning' | 'danger' {
  return tone === 'unknown' ? 'neutral' : tone;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two, flexWrap: 'wrap' },
  timeCard: { borderWidth: 1.5, borderRadius: Radius.lg, padding: Spacing.three, gap: Spacing.one },
  container: { flex: 1 },
  safeArea: { flex: 1 },
  content: { padding: Spacing.three, gap: Spacing.three },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.two, flexWrap: 'wrap' },
  actions: { gap: Spacing.two },
});
