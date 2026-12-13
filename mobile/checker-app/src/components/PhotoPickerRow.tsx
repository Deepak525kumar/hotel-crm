import { Image, Pressable, StyleSheet, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useTranslation } from 'react-i18next';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { usePhotoPicker } from '@/hooks/usePhotoPicker';

/**
 * Camera and gallery as two icon buttons, with the chosen photos as
 * thumbnails that each carry a remove cross. Replaces the "Take photo /
 * Choose photo" text links and the list of file names, which the owner found
 * hard to use mid-shift (2026-12-14). Same picker, limits and errors as
 * before -- only the presentation changed.
 */
export function PhotoPickerRow({ picker }: { picker: ReturnType<typeof usePhotoPicker> }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const iconButton = (onPress: () => void, label: string, ios: string, android: string) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.iconButton,
        { backgroundColor: theme.primarySubtle, borderColor: theme.primary, opacity: pressed ? 0.7 : 1 },
      ]}
    >
      <SymbolView name={{ ios, android, web: android } as never} tintColor={theme.primary} size={28} />
    </Pressable>
  );
  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        {iconButton(picker.takePhoto, t('quality.takePhoto'), 'camera.fill', 'photo_camera')}
        {iconButton(picker.pickFromLibrary, t('quality.chooseFromLibrary'), 'photo.on.rectangle', 'photo_library')}
        {picker.photos.map((photo, i) => (
          <View key={`${photo.uri}-${i}`} style={styles.thumbWrap}>
            <Image source={{ uri: photo.uri }} style={styles.thumb} accessibilityLabel={photo.name} />
            <Pressable
              onPress={() => picker.removeAt(i)}
              accessibilityRole="button"
              accessibilityLabel={`${t('common.remove')} ${photo.name}`}
              hitSlop={8}
              style={[styles.remove, { backgroundColor: theme.danger }]}
            >
              <ThemedText style={styles.removeText}>✕</ThemedText>
            </Pressable>
          </View>
        ))}
      </View>
      {picker.error ? (
        <ThemedText type="small" style={{ color: theme.danger }}>
          {picker.error}
        </ThemedText>
      ) : null}
    </View>
  );
}

const SIZE = 72;
const styles = StyleSheet.create({
  wrap: { gap: Spacing.two },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  iconButton: {
    width: SIZE,
    height: SIZE,
    borderRadius: Radius.md,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbWrap: { width: SIZE, height: SIZE },
  thumb: { width: SIZE, height: SIZE, borderRadius: Radius.md },
  remove: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeText: { color: '#fff', fontSize: 12, lineHeight: 14, fontWeight: '700' },
});
