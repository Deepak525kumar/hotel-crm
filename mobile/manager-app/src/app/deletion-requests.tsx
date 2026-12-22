import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import useSWR from 'swr';

import {
  Button,
  ConfirmDialog,
  DataRow,
  EmptyState,
  MaxContentWidth,
  ScreenHeader,
  SkeletonList,
  Spacing,
  ThemedText,
  ThemedView,
  api,
  formatDayLabel,
  translateApiError,
  useToast,
  type DeletionRequest,
} from '@hotel-crm/mobile-shared';

import { BackLink } from '@/components/BackLink';
import { roleLabelKey } from '@/lib/creatable-roles';

/**
 * Account-deletion requests waiting for a manager to complete them.
 *
 * A3 / App Store 5.1.1(v), owner D2+D21, 2026-12-23. Filing deactivates the
 * account at once; completing it here is what soft-deletes the record. The
 * server already scopes this list to requests the caller may complete, so the
 * screen never filters by hand. A 403 on completing one surfaces as an error
 * toast rather than being hidden.
 */
export default function DeletionRequests() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [refreshing, setRefreshing] = useState(false);
  const [completing, setCompleting] = useState<DeletionRequest | null>(null);
  const [busy, setBusy] = useState(false);

  const { data, error, isLoading, mutate } = useSWR('users/deletion-requests', () =>
    api.users.deletionRequests()
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await mutate();
    } finally {
      setRefreshing(false);
    }
  }, [mutate]);

  const rows = data ?? [];

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.safe}>
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />
          }
        >
          <BackLink />
          <ScreenHeader title={t('deletionRequests.title')} />
          {/* The description says the account is already switched off. */}
          <ThemedText type="small" themeColor="textSecondary">
            {t('deletionRequests.description')}
          </ThemedText>

          {isLoading ? (
            <SkeletonList rows={4} />
          ) : error ? (
            <EmptyState title={t('common.loadFailed')} />
          ) : rows.length === 0 ? (
            <EmptyState title={t('deletionRequests.empty')} />
          ) : (
            rows.map((row) => (
              <DataRow
                key={row.id}
                title={row.user.name}
                subtitle={`${t(roleLabelKey(row.user.role))} · ${t('deletionRequests.requestedOn', {
                  date: formatDayLabel(row.created_at, i18n.language),
                })}`}
                trailing={
                  <Button
                    label={t('deletionRequests.complete')}
                    variant="danger"
                    onPress={() => setCompleting(row)}
                  />
                }
              />
            ))
          )}
        </ScrollView>

        <ConfirmDialog
          visible={completing !== null}
          title={t('deletionRequests.complete')}
          message={t('deletionRequests.completeConfirm', { name: completing?.user.name ?? '' })}
          confirmLabel={t('deletionRequests.complete')}
          destructive
          busy={busy}
          onCancel={() => setCompleting(null)}
          onConfirm={() => {
            const id = completing?.id;
            setCompleting(null);
            if (!id) return;
            setBusy(true);
            void api.users
              .completeDeletion(id)
              .then(() => mutate())
              .then(() => toast.show(t('deletionRequests.completed'), 'success'))
              .catch((e) => toast.show(translateApiError(e, t), 'danger'))
              .finally(() => setBusy(false));
          }}
        />
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  safe: { flex: 1 },
  content: {
    padding: Spacing.three,
    gap: Spacing.two,
    maxWidth: MaxContentWidth,
    width: '100%',
    alignSelf: 'center',
  },
});
