import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { ThemedText, ThemedView, useTheme, Spacing } from '@hotel-crm/mobile-shared';
import type { ConsentNotice, StructuredNotice } from '@hotel-crm/mobile-shared';
import { useTranslation } from 'react-i18next';

/**
 * The consent notice, as the manager reads it before deciding.
 *
 * Split in three so the decision buttons can stay pinned while a long notice
 * scrolls (ConsentGate renders the body inside its ScrollView and the bar
 * below it):
 *   - ConsentNoticeBody: the document. Structured when the backend sends
 *     `notice`, otherwise the plain `notice_content` as before.
 *   - ConsentDecisionBar: Grant and Decline.
 *   - ConsentNoticeCard: Body then Bar, for callers that do not scroll.
 *
 * Section bodies are collapsed by default, so the summary and the section
 * headings are what the eye lands on first. RTL applies to the document text
 * only, not to the screen or navigation.
 */

function rtlStyle(rtl: boolean) {
  return rtl ? styles.rtlText : undefined;
}

function SectionRow({
  heading,
  body,
  rtl,
}: {
  heading: string;
  body: string;
  rtl: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <View style={styles.section}>
      <Pressable
        onPress={() => setExpanded((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel={heading}
        accessibilityState={{ expanded }}
        style={({ pressed }) => [
          styles.headingRow,
          rtl && styles.headingRowRtl,
          { opacity: pressed ? 0.7 : 1 },
        ]}
      >
        <ThemedText type="smallBold" style={[styles.heading, rtlStyle(rtl)]}>
          {heading}
        </ThemedText>
        <ThemedText type="smallBold" themeColor="textSecondary" style={styles.chevron}>
          {expanded ? '▾' : rtl ? '◂' : '▸'}
        </ThemedText>
      </Pressable>
      {expanded ? (
        <ThemedText style={[styles.sectionBody, rtlStyle(rtl)]}>{body}</ThemedText>
      ) : null}
    </View>
  );
}

function StructuredBody({ notice, rtl }: { notice: StructuredNotice; rtl: boolean }) {
  return (
    <>
      <ThemedText type="h2" style={[styles.title, rtlStyle(rtl)]}>
        {notice.title}
      </ThemedText>
      <ThemedText style={[styles.summary, rtlStyle(rtl)]}>{notice.summary}</ThemedText>
      <View style={styles.sections}>
        {notice.sections.map((s, i) => (
          <SectionRow key={`${i}-${s.heading}`} heading={s.heading} body={s.body} rtl={rtl} />
        ))}
      </View>
      {notice.binding_note ? (
        <ThemedText type="small" themeColor="textSecondary" style={[styles.meta, rtlStyle(rtl)]}>
          {notice.binding_note}
        </ThemedText>
      ) : null}
      <ThemedText type="small" themeColor="textSecondary" style={[styles.meta, rtlStyle(rtl)]}>
        {notice.footer}
      </ThemedText>
    </>
  );
}

export function ConsentNoticeBody({ notice }: { notice: ConsentNotice }) {
  const rtl = notice.rtl;
  return (
    <ThemedView type="backgroundElement" style={styles.card}>
      {notice.notice ? (
        <StructuredBody notice={notice.notice} rtl={rtl} />
      ) : (
        <ThemedText style={[styles.plain, rtlStyle(rtl)]}>{notice.notice_content}</ThemedText>
      )}
    </ThemedView>
  );
}

export function ConsentDecisionBar({
  deciding,
  onDecide,
}: {
  deciding: 'GRANTED' | 'DECLINED' | null;
  onDecide: (decision: 'GRANTED' | 'DECLINED') => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();

  return (
    <ThemedView type="backgroundElement" style={styles.row} testID="consent-decision-bar">
      <Pressable
        onPress={() => onDecide('GRANTED')}
        disabled={deciding !== null}
        style={({ pressed }) => [
          styles.button,
          { backgroundColor: theme.text, opacity: pressed || deciding !== null ? 0.7 : 1 },
        ]}
      >
        {deciding === 'GRANTED' ? (
          <ActivityIndicator color={theme.background} size="small" />
        ) : (
          <ThemedText type="small" style={{ color: theme.background }}>
            {t('consent.grant')}
          </ThemedText>
        )}
      </Pressable>
      <Pressable
        onPress={() => onDecide('DECLINED')}
        disabled={deciding !== null}
        style={({ pressed }) => [
          styles.button,
          styles.declineButton,
          { borderColor: theme.backgroundSelected, opacity: pressed || deciding !== null ? 0.7 : 1 },
        ]}
      >
        {deciding === 'DECLINED' ? (
          <ActivityIndicator color={theme.text} size="small" />
        ) : (
          <ThemedText type="small">{t('consent.decline')}</ThemedText>
        )}
      </Pressable>
    </ThemedView>
  );
}

export function ConsentNoticeCard({
  notice,
  deciding,
  onDecide,
}: {
  notice: ConsentNotice;
  deciding: 'GRANTED' | 'DECLINED' | null;
  onDecide: (decision: 'GRANTED' | 'DECLINED') => void;
}) {
  return (
    <View style={styles.stack}>
      <ConsentNoticeBody notice={notice} />
      <ConsentDecisionBar deciding={deciding} onDecide={onDecide} />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: Spacing.two },
  card: { borderRadius: Spacing.two, padding: Spacing.three, gap: Spacing.three },
  title: { fontSize: 26, lineHeight: 32 },
  summary: { fontSize: 17, lineHeight: 24 },
  sections: { gap: Spacing.three },
  section: { gap: Spacing.two },
  headingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    minHeight: 48,
    paddingVertical: Spacing.one,
  },
  headingRowRtl: { flexDirection: 'row-reverse' },
  heading: { flex: 1, fontSize: 17, lineHeight: 24 },
  chevron: { fontSize: 16, lineHeight: 24 },
  sectionBody: { fontSize: 16, lineHeight: 24 },
  meta: { lineHeight: 20 },
  plain: { fontSize: 16, lineHeight: 24 },
  rtlText: { writingDirection: 'rtl', textAlign: 'right' },
  row: { flexDirection: 'row', gap: Spacing.two, minHeight: 48, borderRadius: Spacing.two },
  button: {
    flex: 1,
    minHeight: 48,
    borderRadius: Spacing.two,
    justifyContent: 'center',
    alignItems: 'center',
  },
  declineButton: { backgroundColor: 'transparent', borderWidth: 1 },
});
