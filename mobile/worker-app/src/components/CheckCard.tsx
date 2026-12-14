import { Pressable, StyleSheet, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useTranslation } from 'react-i18next';

import { ThemedText } from '@/components/themed-text';
import { Badge } from '@/components/ui';
import { Elevation, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { calendarTimeOf } from '@/lib/calendar-dates';
import type { QualityCheck } from '@/types/api';

/**
 * One inspection of the worker's own room, on the shift screen.
 *
 * Owner decision, 2026-08-29: the worker sees every inspection of their own
 * work and opens one to the same screen the checker sees.
 *
 * 2026-12-15, "improve the cards in the section": these were hairline rows
 * with the score as a bare number and the status as the raw enum
 * ("NEEDS REWORK" via replace(/_/g)), plus one hardcoded English label
 * ("Rework completed") that never translated. Now a card per room: a
 * coloured score tile, the room as the headline, who checked it and when,
 * a translated status badge and the rework state. The rework rules below
 * are unchanged from the old CheckRow.
 */
export function CheckCard({ check, onPress }: { check: QualityCheck; onPress: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const rounds = check.rework_rounds?.length ?? 0;
  const newest = check.rework_rounds?.[check.rework_rounds.length - 1] ?? null;
  // A round cancelled after three days is closed but was never done. Without
  // this the row said "round N in progress" forever for work that had been
  // written off and taken off the schedule.
  const cancelled = !!newest?.cancelled_at;
  // ...and one that is waiting for the worker to be back on site is not
  // "in progress" either: no clock is running.
  const waiting = !cancelled && !newest?.completed_at && !newest?.timer_started_at;


  const passedAfterRework = check.status === 'PASSED' && rounds > 0;
  const tone: 'success' | 'warning' | 'danger' = check.status === 'PASSED' ? 'success' : check.status === 'NEEDS_REWORK' ? 'warning' : 'danger';
  const fg = theme[tone];
  const bg = theme[`${tone}Subtle` as const];
  const who = check.checked_by ? `${t('quality.checkedBy')} ${check.checked_by.first_name}` : null;
  const when = check.created_at ? calendarTimeOf(check.created_at) : null;

  let rework: { text: string; color: string } | null = null;
  if (check.rework_required && cancelled) rework = { text: t('quality.reworkCancelled'), color: theme.danger };
  else if (check.rework_required && waiting) rework = { text: t('quality.reworkWaitingOnSite'), color: theme.textSecondary };
  else if (check.rework_required && !check.rework_completed_at)
    rework = { text: rounds > 0 ? t('quality.reworkRoundOpenShort', { number: rounds }) : t('quality.reworkPending'), color: theme.warning };
  else if (check.rework_required && check.rework_completed_at)
    rework = { text: rounds > 0 ? t('quality.reworkRoundCompletedShort', { number: rounds }) : t('quality.reworkCompleted'), color: theme.success };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t('quality.roomLabel')} ${check.room_number}, ${check.score}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        Elevation.sm,
        { backgroundColor: theme.backgroundElement, borderColor: theme.border, opacity: pressed ? 0.75 : 1 },
      ]}
    >
      <View style={[styles.score, { backgroundColor: bg }]}>
        <ThemedText style={[styles.scoreNum, { color: fg }]}>{check.score}</ThemedText>
        <ThemedText type="small" style={{ color: fg, fontSize: 10, lineHeight: 12 }}>
          /100
        </ThemedText>
      </View>
      <View style={styles.body}>
        <View style={styles.top}>
          <ThemedText type="smallBold" style={styles.room} numberOfLines={1}>
            {t('quality.roomLabel')} {check.room_number}
          </ThemedText>
          <Badge label={passedAfterRework ? t('quality.reworkCompleted') : t(`quality.outcome${check.status}`)} tone={tone} />
        </View>
        {who || when ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {[who, when].filter(Boolean).join(' · ')}
          </ThemedText>
        ) : null}
        {rework ? (
          <View style={styles.reworkRow}>
            <SymbolView name={{ ios: 'arrow.uturn.backward', android: 'undo', web: 'undo' }} tintColor={rework.color} size={12} />
            <ThemedText type="small" style={{ color: rework.color, flexShrink: 1 }}>
              {rework.text}
            </ThemedText>
          </View>
        ) : null}
      </View>
      <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }} tintColor={theme.textSecondary} size={14} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  score: { width: 52, height: 52, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center' },
  scoreNum: { fontSize: 20, lineHeight: 24, fontWeight: '700', fontVariant: ['tabular-nums'] },
  body: { flex: 1, minWidth: 0, gap: 2 },
  top: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  room: { flexShrink: 1, fontSize: 16 },
  reworkRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one, marginTop: 2 },
});
