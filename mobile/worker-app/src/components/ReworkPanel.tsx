import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { PhotoPickerRow } from '@/components/PhotoPickerRow';
import { ThemedText } from '@/components/themed-text';
import { Button, Card } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { usePhotoPicker } from '@/hooks/usePhotoPicker';
import { api } from '@/lib/api';
import { translateApiError } from '@/lib/api-error-i18n';
import type { QualityCheck } from '@/types/api';

type Photo = { key: string; url: string | null };

/**
 * The rework task itself: what the checker found, and the photo + Done that
 * closes it (CRR §14). One component behind two entry points:
 *  - the room screen, for a room a checker sent back (owner, 2026-12-14:
 *    "the rework page itself is completely shown in the room tab" -- it used
 *    to send the worker room -> Schedule -> shift -> rework);
 *  - rework/[id], which the push notification opens.
 *
 * The photo is mandatory rather than encouraged: it is what the checker is
 * notified WITH, so a completion without one gives them nothing to
 * re-inspect while still stopping the 20-minute escalation.
 */
export function ReworkPanel({ id, notes, onDone }: { id: string; notes?: string; onDone: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const picker = usePhotoPicker();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What the checker found, loaded separately so a failure still leaves the
  // upload usable -- the note alone is enough to proceed on (2026-08-30).
  const [check, setCheck] = useState<(QualityCheck & { current_round_number: number }) | null>(null);
  const [evidence, setEvidence] = useState<Photo[]>([]);
  // What the worker already sent this round, so a second submit is a choice
  // and not a guess about whether the first one arrived.
  const [mine, setMine] = useState<Photo[]>([]);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = useCallback(() => setReloadKey((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const c = await api.quality.checkForRework(id);
        if (cancelled) return;
        setCheck(c);
        const p = await api.quality.checkPhotos(c.id);
        if (cancelled) return;
        setEvidence(p.photos ?? []);
        const thisRound = (p.rework_rounds ?? []).find((r) => r.round_number === c.current_round_number);
        setMine(thisRound?.photos ?? []);
      } catch {
        // Context, not the task: the upload below still works.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, reloadKey]);

  // A double tap must not send twice: `disabled` only applies after the
  // re-render (review 2026-12-14).
  const inFlight = useRef(false);
  const submit = async () => {
    if (inFlight.current) return;
    setError(null);
    if (picker.photos.length === 0) {
      setError(t('quality.reworkPhotoRequired'));
      return;
    }
    inFlight.current = true;
    setSaving(true);
    try {
      await api.quality.completeRework(id, picker.photos);
      picker.reset();
      reload();
      onDone();
    } catch (e) {
      setError(translateApiError(e, t, 'errors.generic'));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  const grid = (photos: Photo[]) => (
    <View style={styles.grid}>
      {photos.map((photo) =>
        photo.url ? (
          <Pressable key={photo.key} onPress={() => void Linking.openURL(photo.url as string)} accessibilityRole="imagebutton">
            <Image source={{ uri: photo.url }} style={styles.photo} resizeMode="cover" />
          </Pressable>
        ) : (
          // Storage unconfigured: shown as missing, never as "no evidence".
          <View key={photo.key} style={[styles.photo, styles.missing, { backgroundColor: theme.background }]}>
            <Text style={[styles.missingText, { color: theme.textSecondary }]}>{t('quality.photoUnavailable')}</Text>
          </View>
        )
      )}
    </View>
  );

  const instruction = check?.rework_notes ?? notes;
  return (
    <View style={styles.wrap}>
      {/* 1. What to fix: the checker's note is the whole instruction. */}
      <View style={[styles.callout, { backgroundColor: theme.warningSubtle, borderColor: theme.warning }]}>
        <ThemedText type="smallBold">
          {t('quality.reworkTitle')}
          {check ? ` · ${t('quality.reworkRoundTitle', { number: check.current_round_number })}` : ''}
        </ThemedText>
        {instruction ? <ThemedText>{instruction}</ThemedText> : null}
        {check?.checked_by ? (
          <ThemedText type="small" themeColor="textSecondary">
            {t('quality.originalCheckTitle')} · {check.checked_by.first_name}
          </ThemedText>
        ) : null}
        {evidence.length > 0 ? grid(evidence) : null}
      </View>

      {/* 2. What was already sent this round. */}
      {mine.length > 0 ? (
        <Card>
          <ThemedText type="small" themeColor="textSecondary">
            {t('quality.yourEvidenceTitle', { count: mine.length })}
          </ThemedText>
          {grid(mine)}
          <ThemedText type="small" themeColor="textSecondary">
            {t('quality.canAddMoreEvidence')}
          </ThemedText>
        </Card>
      ) : null}

      {/* 3. Photo, then Done. */}
      <Card>
        <ThemedText type="small" themeColor="textSecondary">
          {t('quality.photosHint', { max: 6 })}
        </ThemedText>
        <PhotoPickerRow picker={picker} />
      </Card>
      {error ? (
        <ThemedText type="small" style={{ color: theme.danger }} accessibilityLiveRegion="polite">
          {error}
        </ThemedText>
      ) : null}
      <Button label={t('quality.markDone')} onPress={() => void submit()} loading={saving} disabled={saving} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.three },
  callout: { borderWidth: 1, borderRadius: Radius.md, padding: Spacing.three, gap: Spacing.two },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  photo: { width: 88, height: 88, borderRadius: Radius.md },
  missing: { alignItems: 'center', justifyContent: 'center', padding: 6 },
  missingText: { fontSize: 10, textAlign: 'center' },
});
