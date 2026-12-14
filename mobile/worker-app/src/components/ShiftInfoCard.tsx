import { StyleSheet, View } from 'react-native';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useTranslation } from 'react-i18next';

import { ThemedText } from '@/components/themed-text';
import { Badge } from '@/components/ui';
import { Elevation, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Tone = 'success' | 'danger' | 'warning' | 'neutral' | 'primary';

/** Assignment status -> translated label key and colour. Unknown values fall back to the raw word. */
export function shiftStatusView(status: string): { key: string; tone: Tone } {
  switch (status) {
    case 'CONFIRMED':
      return { key: 'status.confirmed', tone: 'primary' };
    case 'IN_PROGRESS':
      return { key: 'status.inProgress', tone: 'warning' };
    case 'COMPLETED':
      return { key: 'status.completed', tone: 'success' };
    case 'CANCELLED':
      return { key: 'status.cancelled', tone: 'neutral' };
    case 'NO_SHOW':
      return { key: 'status.noShow', tone: 'danger' };
    case 'REASSIGNED':
      return { key: 'status.reassigned', tone: 'neutral' };
    default:
      return { key: '', tone: 'neutral' };
  }
}

/** "08:00","16:30" -> "8h 30m". Overnight shifts wrap past midnight. Null when either is unreadable. */
export function shiftLength(start?: string | null, end?: string | null): string | null {
  const m = (v?: string | null) => {
    const r = v ? /^(\d{1,2}):(\d{2})/.exec(v) : null;
    return r ? Number(r[1]) * 60 + Number(r[2]) : null;
  };
  const a = m(start);
  const b = m(end);
  if (a === null || b === null) return null;
  const mins = (b - a + 1440) % 1440 || 1440;
  const h = Math.floor(mins / 60);
  const r = mins % 60;
  return r ? `${h}h ${r}m` : `${h}h`;
}

/**
 * The shift's "where and when". Twin of the same file in the other on-site
 * app.
 *
 * Owner, 2026-12-14/15: the info section "is not very good in ui", "the
 * layout was the problem", and then "design is still not good enough". The
 * old section was nine equal label/value rows laid out with
 * space-between and no shrink, so a long address or date ran off the edge
 * and the raw enum "CONFIRMED" weighed as much as the hotel. Now: a tinted
 * header carries the hotel and status, a ticket-style strip shows start,
 * length and end in large type, and the rest is a wrapped details list
 * whose dividers use the theme border (the old hardcoded #E0E1E6 glowed
 * in dark mode).
 */
export function ShiftInfoCard({
  status,
  hotelName,
  address,
  day,
  start,
  end,
  position,
  assignedBy,
  description,
  timezone,
}: {
  status: string;
  hotelName?: string | null;
  address?: string | null;
  day?: string | null;
  start?: string | null;
  end?: string | null;
  position?: string | null;
  assignedBy?: string | null;
  description?: string | null;
  timezone?: string | null;
}) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const s = shiftStatusView(status);
  const date = day
    ? new Intl.DateTimeFormat(i18n.language || undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Berlin' }).format(
        new Date(`${day.slice(0, 10)}T12:00:00Z`)
      )
    : null;
  const length = shiftLength(start, end);

  const details: { key: string; symbol: Extract<SymbolViewProps['name'], object>; label: string; value: string }[] = [];
  if (position) details.push({ key: 'position', symbol: { ios: 'briefcase', android: 'work', web: 'work' }, label: t('jobs.position', 'Position'), value: position });
  if (assignedBy) details.push({ key: 'by', symbol: { ios: 'person', android: 'person', web: 'person' }, label: t('shifts.assignedBy', 'Assigned by'), value: assignedBy });
  if (timezone && timezone !== 'Europe/Berlin')
    details.push({ key: 'tz', symbol: { ios: 'globe', android: 'public', web: 'public' }, label: t('fields.timezone', 'Timezone'), value: timezone });
  if (description) details.push({ key: 'desc', symbol: { ios: 'text.alignleft', android: 'notes', web: 'notes' }, label: t('jobs.description'), value: description });

  return (
    <View style={[styles.card, Elevation.md, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
      <View style={[styles.hero, { backgroundColor: theme.primary }]}>
        <View style={styles.heroTop}>
          <SymbolView name={{ ios: 'building.2', android: 'apartment', web: 'apartment' }} tintColor={theme.onPrimary} size={18} />
          <View style={styles.flex} />
          <View style={[styles.statusPill, { backgroundColor: theme.backgroundElement }]}>
            <Badge label={s.key ? t(s.key) : status.replace(/_/g, ' ')} tone={s.tone} />
          </View>
        </View>
        <ThemedText type="subtitle" style={[styles.wrap, { color: theme.onPrimary }]}>
          {hotelName ?? t('shifts.detailsTitle')}
        </ThemedText>
        {address ? (
          <View style={styles.addressRow}>
            <SymbolView name={{ ios: 'mappin.and.ellipse', android: 'place', web: 'place' }} tintColor={theme.onPrimary} size={14} />
            <ThemedText type="small" style={[styles.flex, styles.wrap, { color: theme.onPrimary, opacity: 0.9 }]}>
              {address}
            </ThemedText>
          </View>
        ) : null}
      </View>

      {date || (start && end) ? (
        <View style={styles.when}>
          {date ? (
            <ThemedText type="smallBold" themeColor="textSecondary" style={styles.wrap}>
              {date}
            </ThemedText>
          ) : null}
          {start && end ? (
            <View style={styles.ticket}>
              <View style={styles.timeCol}>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('fields.startTime')}
                </ThemedText>
                <ThemedText style={styles.bigTime}>{start}</ThemedText>
              </View>
              <View style={styles.span}>
                <View style={[styles.rule, { backgroundColor: theme.border }]} />
                {length ? (
                  <View style={[styles.lengthPill, { backgroundColor: theme.primarySubtle }]}>
                    <ThemedText type="smallBold" style={{ color: theme.primary }}>
                      {length}
                    </ThemedText>
                  </View>
                ) : null}
                <View style={[styles.rule, { backgroundColor: theme.border }]} />
              </View>
              <View style={[styles.timeCol, styles.right]}>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('fields.endTime')}
                </ThemedText>
                <ThemedText style={styles.bigTime}>{end}</ThemedText>
              </View>
            </View>
          ) : null}
        </View>
      ) : null}

      {details.map((d) => (
        <View key={d.key} style={[styles.line, { borderTopColor: theme.border }]}>
          <View style={[styles.icon, { backgroundColor: theme.backgroundSelected }]}>
            <SymbolView name={d.symbol} tintColor={theme.textSecondary} size={15} />
          </View>
          <View style={styles.lineText}>
            <ThemedText type="small" themeColor="textSecondary">
              {d.label}
            </ThemedText>
            <ThemedText type="default" style={styles.wrap}>
              {d.value}
            </ThemedText>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: Radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', marginBottom: Spacing.three },
  hero: { padding: Spacing.three, gap: Spacing.two },
  heroTop: { flexDirection: 'row', alignItems: 'center' },
  statusPill: { borderRadius: Radius.full },
  addressRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.one },
  flex: { flex: 1, minWidth: 0 },
  wrap: { flexShrink: 1, flexWrap: 'wrap' },
  when: { padding: Spacing.three, gap: Spacing.two },
  ticket: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.two },
  timeCol: { gap: 2 },
  right: { alignItems: 'flex-end' },
  bigTime: { fontSize: 28, lineHeight: 34, fontWeight: '700', fontVariant: ['tabular-nums'] },
  span: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.one, paddingBottom: 10 },
  rule: { flex: 1, height: 1 },
  lengthPill: { borderRadius: Radius.full, paddingHorizontal: Spacing.two, paddingVertical: 2 },
  line: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.three,
    marginHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  icon: { width: 30, height: 30, borderRadius: Radius.sm, alignItems: 'center', justifyContent: 'center' },
  lineText: { flex: 1, minWidth: 0, gap: 2 },
});
