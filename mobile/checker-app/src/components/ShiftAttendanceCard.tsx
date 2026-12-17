import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useTranslation } from 'react-i18next';

import { ThemedText } from '@/components/themed-text';
import { Badge } from '@/components/ui';
import { Elevation, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { calendarTimeOf } from '@/lib/calendar-dates';
import { formatDuration } from '@/lib/attendance-format';
import { minutesOf } from '@/lib/attendance-view';
import type { AttendanceStatus } from '@/types/api';

export const ATTENDANCE_TONE: Record<AttendanceStatus, 'success' | 'danger' | 'warning' | 'neutral'> = {
  PRESENT: 'success',
  EXCUSED: 'success',
  ABSENT: 'danger',
  LATE: 'warning',
  PARTIAL: 'warning',
  EXPECTED: 'neutral',
};

type Att = {
  status: AttendanceStatus;
  check_in_at?: string | null;
  check_out_at?: string | null;
  minutes_worked?: number | null;
  minutes_late?: number | null;
  earned_minutes?: number;
  earned_break_minutes?: number;
  rooms_finished?: number;
  is_verified?: boolean;
};

/**
 * Check-in and check-out on a shift. Twin of the same file in the other
 * on-site app.
 *
 * Owner, 2026-12-14: the check-ins on a shift "look very bad". They were
 * three label/value rows: device-format times with seconds, and the raw enum
 * ("PRESENT"). Now two tiles with icons and Berlin HH:mm, the status as a
 * translated badge, and the worked time and lateness when there are any.
 *
 * 2026-12-15, "improve the checks on this shifts section": the Check in /
 * Check out buttons were loose below the card in hardcoded blue and orange
 * (#3182CE / #DD6B20, off-theme and unreadable as one block). The action now
 * lives inside the card, in theme colours with an icon, so the times and the
 * thing to press next read as one unit.
 */
export type AttendanceAction = { kind: 'checkIn' | 'checkOut'; onPress: () => void; busy?: boolean };

export function ShiftAttendanceCard({ att, action }: { att: Att | null; action?: AttendanceAction | null }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const minutes = att ? minutesOf(att) : null;
  const late = att?.minutes_late ?? 0;
  // Earned time (owner, 2026-12-15): ideal minutes of the rooms finished, +30
  // min once over 4 h. Beside clock time, never instead of it; hidden when the
  // API sent none (older build) or no room was finished.
  const earned = att && att.earned_minutes !== undefined && (att.rooms_finished ?? 0) > 0 ? att : null;
  const actionColor = action?.kind === 'checkOut' ? theme.warning : theme.primary;
  return (
    <View style={[styles.card, Elevation.sm, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
      <View style={styles.tiles}>
        <Tile
          symbol={{ ios: 'arrow.down.to.line', android: 'login', web: 'login' }}
          label={t('shifts.checkIn')}
          value={att?.check_in_at ? calendarTimeOf(att.check_in_at) : '—'}
          on={!!att?.check_in_at}
        />
        <Tile
          symbol={{ ios: 'arrow.up.to.line', android: 'logout', web: 'logout' }}
          label={t('shifts.checkOut')}
          value={att?.check_out_at ? calendarTimeOf(att.check_out_at) : '—'}
          on={!!att?.check_out_at}
        />
      </View>
      {att ? (
        <View style={styles.footer}>
          <Badge label={t(`attendance.status${att.status}`, att.status)} tone={ATTENDANCE_TONE[att.status]} />
          {minutes !== null ? (
            <ThemedText type="small" themeColor="textSecondary">
              {t('attendance.worked', { time: formatDuration(minutes) })}
            </ThemedText>
          ) : null}
          {late > 0 ? <Badge label={t('attendance.lateBy', { count: late })} tone="warning" /> : null}
          {/* Web/app parity (2026-12-16): the web attendance page says whether
              a manager has verified the shift; the app never did, so a worker
              could not tell a checked shift from an unchecked one. */}
          {att.is_verified ? <Badge label={t('attendance.verifiedMark')} tone="success" /> : null}
        </View>
      ) : null}
      {earned ? (
        <View testID="earned-time" style={[styles.earned, { backgroundColor: theme.primarySubtle }]}>
          <ThemedText type="smallBold" style={{ color: theme.primary }}>
            {t('roomPlan.earnedLine', { time: formatDuration(earned.earned_minutes!), count: earned.rooms_finished })}
          </ThemedText>
          {earned.earned_break_minutes ? (
            <ThemedText type="small" themeColor="textSecondary">
              {t('roomPlan.includesBreak', { minutes: earned.earned_break_minutes })}
            </ThemedText>
          ) : null}
        </View>
      ) : null}
      {action ? (
        <Pressable
          accessibilityRole="button"
          onPress={action.onPress}
          disabled={action.busy}
          style={({ pressed }) => [styles.action, { backgroundColor: actionColor, opacity: pressed || action.busy ? 0.7 : 1 }]}
        >
          {action.busy ? (
            <ActivityIndicator color={theme.onPrimary} />
          ) : (
            <>
              <SymbolView
                name={action.kind === 'checkIn' ? { ios: 'arrow.down.to.line', android: 'login', web: 'login' } : { ios: 'arrow.up.to.line', android: 'logout', web: 'logout' }}
                tintColor={theme.onPrimary}
                size={18}
              />
              <ThemedText type="smallBold" style={{ color: theme.onPrimary }}>
                {t(action.kind === 'checkIn' ? 'shifts.checkIn' : 'shifts.checkOut')}
              </ThemedText>
            </>
          )}
        </Pressable>
      ) : null}
    </View>
  );
}

function Tile({
  symbol,
  label,
  value,
  on,
}: {
  symbol: Extract<SymbolViewProps['name'], object>;
  label: string;
  value: string;
  on: boolean;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.tile, { backgroundColor: on ? theme.primarySubtle : theme.backgroundSelected }]}>
      <SymbolView name={symbol} tintColor={on ? theme.primary : theme.textSecondary} size={18} />
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
      <ThemedText type="subtitle" style={{ color: on ? theme.primary : theme.textSecondary }}>
        {value}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: Radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: Spacing.three, gap: Spacing.three, marginBottom: Spacing.three },
  tiles: { flexDirection: 'row', gap: Spacing.two },
  tile: { flex: 1, borderRadius: Radius.md, padding: Spacing.three, gap: Spacing.one },
  action: { height: 50, borderRadius: Radius.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.two },
  earned: { borderRadius: Radius.md, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, gap: 2 },
  footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.two },
});
