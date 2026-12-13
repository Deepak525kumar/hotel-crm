import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { ThemedText } from '@/components/themed-text';
import { Card } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { usePhotoPicker } from '@/hooks/usePhotoPicker';

/**
 * The photo evidence card, lifted out of rating/[id].tsx unchanged so the
 * room board check (inspection/room/[roomDayId].tsx) uses the same picker,
 * limits and wording. expo-image-picker has been in every build of this app,
 * so it is not on the lazy-only list (native-module-imports.test.ts).
 */
export function InspectionPhotos({ picker }: { picker: ReturnType<typeof usePhotoPicker> }) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <Card>
      <View style={styles.photoButtons}>
        <Pressable onPress={picker.takePhoto} style={styles.photoButton} accessibilityRole="button">
          <ThemedText type="smallBold">{t('documents.takePhoto')}</ThemedText>
        </Pressable>
        <Pressable onPress={picker.pickFromLibrary} style={styles.photoButton} accessibilityRole="button">
          <ThemedText type="smallBold">{t('documents.choosePhoto')}</ThemedText>
        </Pressable>
      </View>
      {picker.error ? (
        <ThemedText type="small" style={{ color: theme.danger }}>
          {picker.error}
        </ThemedText>
      ) : null}
      {picker.photos.map((photo, i) => (
        <View key={`${photo.uri}-${i}`} style={styles.photoRow}>
          <ThemedText type="small" numberOfLines={1} style={styles.label}>
            {photo.name}
          </ThemedText>
          <Pressable onPress={() => picker.removeAt(i)} accessibilityRole="button">
            <ThemedText type="small" style={{ color: theme.danger }}>
              {t('common.remove')}
            </ThemedText>
          </Pressable>
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  photoButtons: { flexDirection: 'row', gap: Spacing.two },
  photoButton: { paddingVertical: Spacing.one },
  photoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two },
  label: { flex: 1 },
});
