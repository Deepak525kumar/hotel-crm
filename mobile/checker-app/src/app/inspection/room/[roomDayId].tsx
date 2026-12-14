import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { BackLink } from '@/components/BackLink';
import { PhotoPickerRow } from '@/components/PhotoPickerRow';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button, Card, SectionHeader } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useInspectionBoard } from '@/hooks/use-inspection-board';
import { usePhotoPicker } from '@/hooks/usePhotoPicker';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/lib/api';
import { translateApiError } from '@/lib/api-error-i18n';
import { boardInspectionProblem, cleaningMinutes, findRoomDay, scoreVerdict, tickScore, type Ticks } from '@/lib/board-inspection';
import { calendarTimeOf } from '@/lib/calendar-dates';
import { INSPECTION_CHECKLIST_ITEMS, checklistItemLabelKey } from '@/lib/inspection-checklist';
import type { InspectionOutcome } from '@/lib/inspection-outcome';

/**
 * Check one room from the board (ROOM_BOARD_PLAN step 5, owner 2026-12-13).
 *
 * Checkboxes, ticked = OK; the score is ticked / shown, shown live and never
 * typed. At least one photo for either button, as on the old screen. "Send
 * back" needs the comment, which is what the cleaner is sent as the rework
 * notes. The room is read from the board this screen was opened from (same
 * SWR key), so opening it costs no request.
 *
 * rating/[id].tsx stays for the old picker path and older binaries.
 */
export default function RoomCheckScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const { roomDayId } = useLocalSearchParams<{ roomDayId: string }>();
  const ib = useInspectionBoard();
  const picker = usePhotoPicker();
  const [ticks, setTicks] = useState<Ticks>({});
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState<InspectionOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const live = findRoomDay(ib.board, String(roomDayId));
  // The room as last seen on the board. The board polls; if the room drops
  // off mid-check (another checker, a manager change) the form must not
  // vanish with the ticks and photos in it -- keep it and say so instead
  // (review #4, 2026-12-13). Set in an effect, never during render.
  const [seen, setSeen] = useState(live);
  // Keyed on the ROOM record, not on `live`. findRoomDay returns a fresh
  // { room, floor } wrapper every render, so depending on `live` re-ran this
  // effect after its own setSeen, forever: "Maximum update depth exceeded"
  // the moment a checker opened a room (reported 2026-12-14). The room and
  // floor name come straight from SWR's cached board and only change when
  // the board does.
  const liveRoom = live?.room;
  const liveFloor = live?.floor;
  useEffect(() => {
    if (liveRoom && liveFloor !== undefined) setSeen({ room: liveRoom, floor: liveFloor });
  }, [liveRoom, liveFloor]);
  const found = live ?? seen;
  const gone = !live && !!seen;
  // Synchronous double-tap guard: `busy` is state, so two taps in one frame
  // both passed `disabled` and uploaded twice (review #3).
  const inFlight = useRef(false);

  const score = tickScore(ticks);
  const verdict = scoreVerdict(score);

  if (!found) {
    return (
      <ThemedView style={styles.container}>
        <SafeAreaView style={styles.safeArea}>
          <View style={styles.content}>
            <BackLink />
            {ib.loadFailed ? (
              // A failed load is not "someone else checked it" (review #1).
              <>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('common.loadFailed', 'Failed to load')}
                </ThemedText>
                <Button label={t('common.retry', 'Retry')} onPress={() => void ib.refresh()} />
              </>
            ) : ib.settled ? (
              <ThemedText type="small" themeColor="textSecondary">
                {t('roomCheck.notWaiting', 'This room is no longer waiting for a check.')}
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

  const submit = async (outcome: InspectionOutcome) => {
    if (inFlight.current) return;
    setError(null);
    const problem = boardInspectionProblem({ outcome, photoCount: picker.photos.length, comment });
    if (problem === 'NO_PHOTO') {
      setError(t('quality.photoRequired'));
      return;
    }
    if (problem === 'NO_NOTES') {
      setError(t('quality.reworkNeedsComment'));
      return;
    }
    inFlight.current = true;
    setBusy(outcome);
    try {
      await api.quality.recordBoardInspection({ roomDayId: String(roomDayId), ticks, outcome, comment }, picker.photos);
      // No refresh before the alert: the refreshed board no longer holds the
      // room, which put "no longer waiting" behind "Submitted" (review #2).
      // Refresh on the way back instead.
      Alert.alert(
        t('common.submitted'),
        outcome === 'rework'
          ? t('roomCheck.doneSentBack', { defaultValue: 'Room {{room}} sent back for rework.', room: room.number })
          : t('roomCheck.doneClean', { defaultValue: 'Room {{room}} marked clean.', room: room.number }),
        [{ text: t('common.ok'), onPress: () => { void ib.refresh().catch(() => undefined); router.back(); } }]
      );
    } catch (e) {
      // 409 "already been checked" / "not waiting for inspection" is the
      // common one: another checker was faster. Refresh so the board agrees.
      setError(translateApiError(e, t, 'quality.ratingFailed'));
      await ib.refresh().catch(() => undefined);
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  };

  const who = room.cleaned_by?.name ?? t('roomCheck.unknownCleaner', 'Unknown cleaner');
  const time = room.cleaning_finished_at ? calendarTimeOf(room.cleaning_finished_at) : '';

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <BackLink />
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {gone ? (
            <Card>
              <ThemedText type="small" accessibilityRole="alert">
                {t('roomCheck.notWaiting', 'This room is no longer waiting for a check.')}
              </ThemedText>
            </Card>
          ) : null}
          <ThemedText type="title" accessibilityRole="header">
            {t('roomBoard.roomTitle', { defaultValue: 'Room {{room}}', room: room.number })}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {floor}
            {' · '}
            {time
              ? t('roomBoard.cleanedAt', { defaultValue: 'Cleaned by {{name}} at {{time}}', name: who, time })
              : who}
            {cleaningMinutes(room) !== null ? ` · ⏱ ${t('roomBoard.minutesShort', { defaultValue: '{{minutes}} min', minutes: cleaningMinutes(room) })}` : ''}
          </ThemedText>

          <SectionHeader title={t('quality.checklistTitle')} />
          <ThemedText type="small" themeColor="textSecondary">
            {t('roomCheck.checklistHint', 'Tick every item that is OK.')}
          </ThemedText>
          <Card style={styles.checklist}>
            {INSPECTION_CHECKLIST_ITEMS.map((item) => {
              const on = ticks[item] === true;
              const label = t(checklistItemLabelKey(item));
              return (
                <Pressable
                  key={item}
                  testID={`check-${item}`}
                  onPress={() => setTicks((prev) => ({ ...prev, [item]: !on }))}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={label}
                  style={[styles.itemRow, { borderBottomColor: theme.border }]}
                >
                  <View
                    style={[
                      styles.box,
                      on ? { backgroundColor: theme.success, borderColor: theme.success } : { borderColor: theme.textSecondary },
                    ]}
                  >
                    {on ? <ThemedText style={styles.tick}>✓</ThemedText> : null}
                  </View>
                  <ThemedText type="small" style={styles.itemLabel}>
                    {label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </Card>
          <View
            style={[styles.scoreBar, { backgroundColor: verdict === 'PASSED' ? theme.successSubtle : theme.warningSubtle }]}
            accessibilityLiveRegion="polite"
          >
            <ThemedText type="subtitle">{score}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {t('roomCheck.liveScore', { defaultValue: 'Score {{score}} of 100', score })} · {t(`quality.outcome${verdict}`)}
            </ThemedText>
          </View>

          <SectionHeader title={t('quality.photoEvidence')} />
          <Card>
            <PhotoPickerRow picker={picker} />
          </Card>

          <SectionHeader title={t('roomCheck.notesLabel', 'Comment (needed to send back)')} />
          <Card>
            <TextInput
              value={comment}
              onChangeText={setComment}
              multiline
              placeholder={t('quality.reworkNotesPlaceholder')}
              placeholderTextColor={theme.textSecondary}
              accessibilityLabel={t('roomCheck.notesLabel', 'Comment (needed to send back)')}
              style={[styles.comment, { color: theme.text, borderColor: theme.border }]}
            />
          </Card>

          {error ? (
            <ThemedText type="small" style={{ color: theme.danger }} accessibilityLiveRegion="polite">
              {error}
            </ThemedText>
          ) : null}

          <Button
            label={t('roomCheck.markClean', 'Mark clean')}
            onPress={() => void submit('complete')}
            loading={busy === 'complete'}
            disabled={busy !== null}
            style={styles.submit}
          />
          <Button
            label={t('roomCheck.sendBack', 'Send back')}
            variant="secondary"
            onPress={() => void submit('rework')}
            loading={busy === 'rework'}
            disabled={busy !== null || comment.trim() === ''}
          />
          {comment.trim() === '' ? (
            <ThemedText type="small" themeColor="textSecondary">
              {t('quality.reworkNeedsComment')}
            </ThemedText>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1 },
  content: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.six, gap: Spacing.two },
  checklist: { gap: 0, paddingVertical: 0 },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    minHeight: 48,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  box: { width: 26, height: 26, borderWidth: 2, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  tick: { color: '#fff', fontWeight: '700', lineHeight: 20 },
  itemLabel: { flex: 1 },
  comment: {
    minHeight: 72,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Spacing.one,
    padding: Spacing.two,
    textAlignVertical: 'top',
  },
  submit: { marginTop: Spacing.two },
  scoreBar: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, borderRadius: Radius.md, padding: Spacing.three },
});
