import { useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Badge, Button, Card, Spacing, ThemedText, useTheme } from '@hotel-crm/mobile-shared';

import { berlinTime, needsAttention, type DayPerson, type HotelDay } from '@/lib/dashboard';

/** What a live row may offer; each is undefined when the caller may not. */
export interface RowActions {
  onVerify?: (attendanceId: string) => Promise<void>;
  /** "Raise job request" / "Place a worker" for an absent row. */
  onRaise?: (hotelId: string, p: DayPerson) => void;
  onPlace?: (hotelId: string) => void;
}

function PersonRow({
  p,
  hotelId,
  live,
  actions,
}: {
  p: DayPerson;
  hotelId: string;
  live: boolean;
  actions: RowActions;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = p.name ?? '—';
  const shift = p.shiftStart ? `${p.shiftStart}${p.shiftEnd ? `–${p.shiftEnd}` : ''}` : null;
  const highlight = live && p.overdue;
  const checkIn = berlinTime(p.checkInAt);

  const verify = async () => {
    if (!actions.onVerify || !p.attendanceId || pending) return;
    setPending(true);
    setError(null);
    try {
      await actions.onVerify(p.attendanceId);
    } catch {
      setError(t('dashboard.actionFailed'));
    } finally {
      setPending(false);
    }
  };

  return (
    <View style={[styles.row, highlight && { backgroundColor: theme.warningSubtle }]}>
      <View style={styles.rowTop}>
        <View style={styles.text}>
          <ThemedText type="smallBold" numberOfLines={1}>
            {name}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {[shift, live && p.state === 'in' && checkIn ? t('attendance.checkedInAt', { time: checkIn }) : null]
              .filter(Boolean)
              .join(' · ')}
          </ThemedText>
        </View>
        {live && p.state === 'in' && p.late ? <Badge label={t('status.late')} tone="warning" /> : null}
        {live && p.state === 'absent' ? (
          <Badge label={p.noShow ? t('status.noShow') : t('status.absent')} tone="danger" />
        ) : null}
        {highlight ? <Badge label={t('dashboard.notYetIn')} tone="warning" /> : null}
      </View>

      {live ? (
        <View style={styles.actions}>
          {/* A phone only where someone is missing: that is the call a
              manager makes from here. GET /users serves it to users:read. */}
          {p.state !== 'in' && p.phone ? (
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={`${name}: ${p.phone}`}
              onPress={() => void Linking.openURL(`tel:${p.phone!.replace(/[^\d+]/g, '')}`)}
              hitSlop={8}
            >
              <ThemedText type="small" style={{ color: theme.primary }}>
                {p.phone}
              </ThemedText>
            </Pressable>
          ) : null}
          {p.state === 'in' && p.attendanceId && !p.verified && actions.onVerify ? (
            <Button
              label={t('common.verify')}
              variant="ghost"
              loading={pending}
              disabled={pending}
              onPress={() => void verify()}
              accessibilityHint={name}
            />
          ) : null}
          {p.state === 'absent' && actions.onRaise ? (
            <Button
              label={t('requests.raiseBroadcastAction')}
              variant="ghost"
              onPress={() => actions.onRaise!(hotelId, p)}
              accessibilityHint={name}
            />
          ) : null}
          {p.state === 'absent' && actions.onPlace ? (
            <Button
              label={t('requests.placeWorkerAction')}
              variant="ghost"
              onPress={() => actions.onPlace!(hotelId)}
              accessibilityHint={name}
            />
          ) : null}
        </View>
      ) : null}
      {error ? (
        <ThemedText type="small" style={{ color: theme.danger }} accessibilityRole="alert">
          {error}
        </ThemedText>
      ) : null}
    </View>
  );
}

/** Rows an open hotel card shows before "Show all". */
export const PREVIEW_ROWS = 4;

/** Attention first: absent, overdue, not yet in, late, then everyone in. */
function rank(p: DayPerson): number {
  if (p.state === 'absent') return 0;
  if (p.overdue) return 1;
  if (p.state === 'notYetIn') return 2;
  if (p.late) return 3;
  return 4;
}

function HotelSection({
  h,
  live,
  startOpen,
  actions,
}: {
  h: HotelDay;
  live: boolean;
  startOpen: boolean;
  actions: RowActions;
}) {
  const { t } = useTranslation();
  // Initial state only: a hotel that becomes a problem while open stays open,
  // and one the manager closed is not reopened under their thumb by a poll.
  const [open, setOpen] = useState(startOpen);
  const [all, setAll] = useState(false);
  // Owner report 2026-12-14: with a full roster the open cards listed every
  // name and filled the whole Home screen, pushing everything below out of
  // reach. People who need the manager (absent, not yet in, late) come
  // first; the rest fold behind "Show all".
  const sorted = live ? [...h.people].sort((a, b) => rank(a) - rank(b)) : h.people;
  const shown = all ? sorted : sorted.slice(0, PREVIEW_ROWS);
  return (
    <Card>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={h.hotelName ?? '—'}
        style={styles.header}
      >
        <ThemedText type="smallBold" numberOfLines={1} style={styles.text}>
          {open ? '▾ ' : '▸ '}
          {h.hotelName ?? '—'}
        </ThemedText>
        <View style={styles.counts}>
          <Badge label={`${t('dashboard.scheduled')}: ${h.counts.scheduled}`} />
          {live ? (
            <>
              <Badge label={`${t('shifts.checkedIn')}: ${h.counts.checkedIn}`} tone="success" />
              {h.counts.notYetIn > 0 ? (
                <Badge label={`${t('dashboard.notYetIn')}: ${h.counts.notYetIn}`} tone="warning" />
              ) : null}
              {h.counts.absent > 0 ? (
                <Badge label={`${t('status.absent')}: ${h.counts.absent}`} tone="danger" />
              ) : null}
            </>
          ) : null}
        </View>
      </Pressable>
      {open
        ? shown.map((p) => (
            <PersonRow key={p.assignmentId} p={p} hotelId={h.hotelId} live={live} actions={actions} />
          ))
        : null}
      {open && sorted.length > PREVIEW_ROWS ? (
        <Button
          variant="ghost"
          label={all ? t('common.showLess') : t('common.showAllCount', { count: sorted.length })}
          onPress={() => setAll((v) => !v)}
        />
      ) : null}
    </Card>
  );
}

/**
 * One collapsible card per hotel: counts in the header, names inside. Mirrors
 * frontend/components/dashboard/HotelDayList.tsx. A hotel with someone
 * overdue or absent starts open; a fully staffed one starts closed, so the
 * eye lands on the gaps. `live` is false for a day that has not started:
 * names only, no clock and no actions.
 */
export function HotelDayList({
  days,
  live,
  actions = {},
}: {
  days: HotelDay[];
  live: boolean;
  actions?: RowActions;
}) {
  return (
    <>
      {days.map((h) => (
        <HotelSection
          key={h.hotelId}
          h={h}
          live={live}
          startOpen={live && (needsAttention(h) || days.length === 1)}
          actions={actions}
        />
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  header: { gap: Spacing.two, paddingVertical: Spacing.one, minHeight: 44 },
  counts: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one },
  row: { paddingVertical: Spacing.two, paddingHorizontal: Spacing.one, gap: Spacing.one },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  text: { flex: 1, flexShrink: 1, minWidth: 0 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.two },
});
