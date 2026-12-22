import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useTheme } from '@/hooks/use-theme';
import { Spacing } from '@/constants/theme';
import type { ConsentNotice, StructuredNotice } from '@/types/api';
import { useTranslation } from 'react-i18next';

type NoticeSection = StructuredNotice['sections'][number];

/**
 * The notice body. A structured notice (the backend's `notice` field) gets a
 * title, a summary, collapsible sections and a footer. An older backend omits
 * `notice`, so the plain `notice_content` is shown verbatim, as before.
 *
 * Every field is confirmed plain text server-side and rendered verbatim (no
 * markdown/HTML parsing). RTL is applied only to this text, not the
 * screen/navigation. The version lives in the footer, so no "Notice version"
 * line is shown.
 */
export function ConsentNoticeBody({ notice }: { notice: ConsentNotice }) {
  const rtl = notice.rtl;
  const dir = rtl ? styles.rtlText : undefined;
  const structured = notice.notice;

  if (!structured) {
    return (
      <ThemedView type="backgroundElement" style={styles.card}>
        <ThemedText type="small" style={dir}>
          {notice.notice_content}
        </ThemedText>
      </ThemedView>
    );
  }

  return (
    <ThemedView type="backgroundElement" style={styles.card}>
      <ThemedText type="subtitle" style={dir}>
        {structured.title}
      </ThemedText>
      <ThemedText style={[styles.summary, dir]}>{structured.summary}</ThemedText>

      <View style={styles.sections}>
        {structured.sections.map((section, index) => (
          <NoticeSectionRow key={`${index}-${section.heading}`} section={section} rtl={rtl} />
        ))}
      </View>

      <ThemedText type="small" themeColor="textSecondary" style={dir}>
        {structured.footer}
      </ThemedText>
      {structured.binding_note ? (
        <ThemedText type="small" themeColor="textSecondary" style={dir}>
          {structured.binding_note}
        </ThemedText>
      ) : null}
    </ThemedView>
  );
}

/** One collapsible section: a heading row that toggles its body. Collapsed by default. */
function NoticeSectionRow({ section, rtl }: { section: NoticeSection; rtl: boolean }) {
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);
  const dir = rtl ? styles.rtlText : undefined;

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((open) => !open)}
        style={[styles.headingRow, rtl && styles.rowReverse]}
      >
        <ThemedText type="default" style={[styles.heading, dir]}>
          {section.heading}
        </ThemedText>
        <ThemedText type="default" style={{ color: theme.textSecondary }}>
          {expanded ? '▾' : rtl ? '◂' : '▸'}
        </ThemedText>
      </Pressable>
      {expanded ? (
        <ThemedText style={[styles.sectionBody, dir]}>{section.body}</ThemedText>
      ) : null}
    </View>
  );
}

/** The Grant / Decline buttons. Unchanged in behaviour; taller for touch. */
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
    <View style={styles.row}>
      <Pressable
        onPress={() => onDecide('GRANTED')}
        accessibilityRole="button"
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
        accessibilityRole="button"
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
    </View>
  );
}

/**
 * Body followed by the decision bar. Kept so consent.tsx renders the notice
 * and its decision as before. ConsentGate uses the two parts separately, so
 * the decision can stay pinned while the notice scrolls.
 */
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
    <>
      <ConsentNoticeBody notice={notice} />
      <ConsentDecisionBar deciding={deciding} onDecide={onDecide} />
    </>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: Spacing.two, padding: Spacing.three, gap: Spacing.two },
  rtlText: { writingDirection: 'rtl', textAlign: 'right' },
  rowReverse: { flexDirection: 'row-reverse' },
  summary: { fontSize: 17, lineHeight: 24 },
  sections: { gap: Spacing.two },
  headingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    minHeight: 48,
  },
  heading: { flex: 1, fontWeight: 600 },
  sectionBody: { fontSize: 16, lineHeight: 24, paddingBottom: Spacing.two },
  row: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.two },
  button: {
    flex: 1,
    minHeight: 48,
    borderRadius: Spacing.two,
    justifyContent: 'center',
    alignItems: 'center',
  },
  declineButton: { backgroundColor: 'transparent', borderWidth: 1 },
});
