import { Pressable, StyleSheet } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { formatBytes, formatExpiry } from '@/lib/document-formatting';
import { openDocument } from './open-document';
import type { WorkerDocument, DocumentCategory } from '@/types/api';
import { useTranslation } from 'react-i18next';

const CATEGORY_LABEL_KEY: Record<DocumentCategory, string> = {
  WORK_PERMIT: 'documents.categoryWORK_PERMIT',
  TAX_NUMBER: 'documents.categoryTAX_NUMBER',
  SOCIAL_SECURITY_NUMBER: 'documents.categorySOCIAL_SECURITY_NUMBER',
  HEALTH_INSURANCE: 'documents.categoryHEALTH_INSURANCE',
  ID_CARD: 'documents.categoryID_CARD',
  PASSPORT: 'documents.categoryPASSPORT',
  ADDRESS: 'documents.categoryADDRESS',
  CONTRACT_SCAN: 'documents.categoryCONTRACT_SCAN',
};

export function DocumentItem({ document }: { document: WorkerDocument }) {
  const { t, i18n } = useTranslation();
  return (
    <ThemedView type="backgroundElement" style={styles.card}>
      <ThemedView style={styles.row} type="backgroundElement">
        <ThemedView style={styles.info} type="backgroundElement">
          <ThemedText type="smallBold" numberOfLines={1}>
            {document.original_filename}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {formatBytes(document.file_size_bytes)} · {t(CATEGORY_LABEL_KEY[document.category])}
            {document.expires_at && ` · ${t('documents.expiresOn', { date: formatExpiry(document.expires_at, i18n.language) })}`}
          </ThemedText>
        </ThemedView>
        {document.presigned_url ? (
          <Pressable onPress={() => openDocument(document)}>
            <ThemedText type="linkPrimary">{t("documents.view")}</ThemedText>
          </Pressable>
        ) : (
          <ThemedText type="small" themeColor="textSecondary">
            {t('documents.previewUnavailable')}
          </ThemedText>
        )}
      </ThemedView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: Spacing.two, padding: Spacing.three, marginBottom: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two },
  info: { flex: 1, gap: 2 },
});
