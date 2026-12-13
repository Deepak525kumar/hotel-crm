import { ActivityIndicator, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';

import { InspectionBoard } from '@/components/InspectionBoard';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/ui';
import { useInspectionBoard } from '@/hooks/use-inspection-board';
import { useTheme } from '@/hooks/use-theme';
import SelectRoomScreen from '@/app/inspection/select-room';

/**
 * Start checking's target (ROOM_BOARD_PLAN step 5). The room board filtered
 * to INSPECTION when the ROOM_BOARD switch is on and the server opens a hotel
 * with rooms waiting; otherwise the old room picker, rendered here unchanged,
 * so turning the switch off is the whole rollback.
 */
export default function InspectionStartScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const ib = useInspectionBoard();

  if (!ib.settled) {
    return (
      <ThemedView style={styles.center}>
        <ActivityIndicator color={theme.text} />
      </ThemedView>
    );
  }
  if (ib.loadFailed) {
    return (
      <ThemedView style={styles.center}>
        <ThemedText style={styles.msg}>{t('common.loadFailed', 'Failed to load')}</ThemedText>
        <Button label={t('common.retry', 'Retry')} onPress={() => void ib.refresh()} />
      </ThemedView>
    );
  }
  if (ib.showBoard && ib.board) return <InspectionBoard board={ib.board} onRefresh={ib.refresh} />;
  return <SelectRoomScreen />;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
  msg: { textAlign: 'center' },
});
