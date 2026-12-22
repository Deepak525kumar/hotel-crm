import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Card, Radius, Spacing, ThemedText, useTheme } from '@hotel-crm/mobile-shared';

import { weekTotals, type WeekCell, type WeekRow } from '@/lib/dashboard';
import { intlLocale } from '@hotel-crm/mobile-shared';

const HOTEL_COL = 112;
const DAY_COL = 52;

/**
 * A bare YYYY-MM-DD formatted as itself in every device zone: noon UTC, read
 * back in UTC, cannot slip a day the way a local midnight does west of
 * Greenwich.
 */
function fmt(day: string, locale: string, opts: Intl.DateTimeFormatOptions): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Intl.DateTimeFormat(intlLocale(locale), { ...opts, timeZone: 'UTC' }).format(
    new Date(Date.UTC(y, m - 1, d, 12))
  );
}

/**
 * Band 5, "this week at a glance" -- frontend/components/dashboard/ManagerWeek.tsx
 * on a phone. Shifts per hotel per Berlin day; see buildWeekStrip() for what
 * "thin" means and why it is only that. Seven columns do not fit 375pt, so
 * the grid scrolls sideways inside its own ScrollView while the hotel names
 * stay readable at the left of each row.
 */
export function WeekStrip({
  rows,
  days,
  today,
  onOpenDay,
}: {
  rows: WeekRow[];
  days: string[];
  today: string;
  onOpenDay: (day: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const totals = weekTotals(rows, days);

  const cell = (c: WeekCell, label: string) => {
    const tone =
      c.unfilled > 0
        ? { bg: theme.warningSubtle, fg: theme.warning, weight: '700' as const }
        : c.empty
          ? { bg: theme.warningSubtle, fg: theme.warning, weight: '400' as const, faint: true }
          : { bg: 'transparent', fg: c.scheduled === 0 ? theme.textSecondary : theme.text, weight: '400' as const };
    return (
      <Pressable
        key={c.day}
        onPress={() => onOpenDay(c.day)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${c.scheduled}${c.unfilled ? `, ${t('dashboard.unfilledCount', { count: c.unfilled })}` : ''}`}
        style={[
          styles.cell,
          c.day === today && { borderColor: theme.primary, borderWidth: 1 },
          // Strong amber for a stated need, a lighter wash for an empty day.
          { backgroundColor: tone.bg, opacity: 'faint' in tone ? 0.7 : 1 },
        ]}
      >
        <ThemedText type="smallBold" style={{ color: tone.fg, fontWeight: tone.weight }}>
          {c.scheduled}
        </ThemedText>
        {c.unfilled > 0 ? (
          <ThemedText type="small" numberOfLines={1} style={[styles.unfilled, { color: theme.warning }]}>
            {t('dashboard.unfilledCount', { count: c.unfilled })}
          </ThemedText>
        ) : null}
      </Pressable>
    );
  };

  return (
    <Card>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View>
          <View style={styles.line}>
            <ThemedText type="small" themeColor="textSecondary" style={styles.hotel}>
              {t('fields.hotel')}
            </ThemedText>
            {days.map((d) => (
              <View key={d} style={[styles.head, d === today && { backgroundColor: theme.primarySubtle }]}>
                <ThemedText type="small" style={d === today ? { color: theme.primary } : undefined} numberOfLines={1}>
                  {d === today ? t('common.today') : fmt(d, i18n.language, { weekday: 'short' })}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {fmt(d, i18n.language, { day: 'numeric', month: 'numeric' })}
                </ThemedText>
              </View>
            ))}
          </View>
          {rows.map((r) => (
            <View key={r.hotelId} style={styles.line}>
              <ThemedText type="smallBold" numberOfLines={1} style={styles.hotel}>
                {r.hotelName ?? '—'}
              </ThemedText>
              {r.cells.map((c) =>
                cell(c, `${r.hotelName ?? '—'}, ${fmt(c.day, i18n.language, { weekday: 'long', day: 'numeric', month: 'long' })}`)
              )}
            </View>
          ))}
          {rows.length > 1 ? (
            <View style={styles.line}>
              <ThemedText type="smallBold" style={styles.hotel}>
                {t('common.total')}
              </ThemedText>
              {totals.map((c) => (
                <View key={c.day} style={styles.cell}>
                  <ThemedText type="smallBold">{c.scheduled}</ThemedText>
                  {c.unfilled > 0 ? (
                    <ThemedText type="small" numberOfLines={1} style={[styles.unfilled, { color: theme.warning }]}>
                      {t('dashboard.unfilledCount', { count: c.unfilled })}
                    </ThemedText>
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}
        </View>
      </ScrollView>
    </Card>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one, paddingVertical: Spacing.half },
  hotel: { width: HOTEL_COL },
  head: { width: DAY_COL, alignItems: 'center', borderRadius: Radius.sm, paddingVertical: Spacing.one },
  cell: {
    width: DAY_COL,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.sm,
  },
  unfilled: { fontSize: 10 },
});
