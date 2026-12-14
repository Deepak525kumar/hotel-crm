import { StyleSheet, View } from 'react-native';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useTranslation } from 'react-i18next';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Badge } from '@/components/ui';
import { Spacing } from '@/constants/theme';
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
};

/**
 * Check-in and check-out on a shift. Twin of the same file in the other
 * on-site app.
 *
 * Owner, 2026-12-14: the check-ins on a shift "look very bad". They were
 * three label/value rows: device-format times with seconds, and the raw enum
 * ("PRESENT"). Now two tiles with icons and Berlin HH:mm, the status as a
 * translated badge, and the worked time and lateness when there are any.
 */
export function ShiftAttendanceCard({ att }: { att: Att | null }) {
  const { t } = useTranslation();
  const minutes = att ? minutesOf(att) : null;
  const late = att?.minutes_late ?? 0;
  return (
    <ThemedView type="backgroundElement" style={styles.card}>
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
        </View>
      ) : null}
    </ThemedView>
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
  card: { borderRadius: 12, padding: Spacing.three, gap: Spacing.three },
  tiles: { flexDirection: 'row', gap: Spacing.two },
  tile: { flex: 1, borderRadius: 10, padding: Spacing.three, gap: Spacing.one },
  footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.two },
});
