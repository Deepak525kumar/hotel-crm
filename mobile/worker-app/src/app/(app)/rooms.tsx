import { ActivityIndicator, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui';

import { ThemedView } from '@/components/themed-view';
import { RoomBoard } from '@/components/RoomBoard';
import TypedRoomsScreen from '@/components/TypedRoomsScreen';
import { useRoomBoard } from '@/hooks/use-room-board';
import { useTheme } from '@/hooks/use-theme';

/**
 * Rooms tab (ROOM_BOARD_PLAN step 4). The room board when the ROOM_BOARD
 * switch is on AND the server opens a hotel with rooms for this worker today;
 * otherwise the typed room log, unchanged (moved verbatim to
 * components/TypedRoomsScreen.tsx). The typed log stays the fallback until
 * every hotel has a room list, and is what turning the switch off returns to.
 */
export default function RoomsTab() {
  const theme = useTheme();
  const rb = useRoomBoard();
  const { t } = useTranslation();

  if (!rb.settled) {
    return (
      <ThemedView style={styles.center}>
        <ActivityIndicator color={theme.text} />
      </ThemedView>
    );
  }
  if (rb.loadFailed) {
    return (
      <ThemedView style={styles.center}>
        <ThemedText style={styles.msg}>{t('common.loadFailed', 'Failed to load')}</ThemedText>
        <Button label={t('common.retry', 'Retry')} onPress={() => void rb.refresh()} />
      </ThemedView>
    );
  }
  if (rb.showBoard && rb.board) {
    return <RoomBoard board={rb.board} onRefresh={rb.refresh} />;
  }
  return <TypedRoomsScreen />;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
  msg: { textAlign: 'center' },
});
