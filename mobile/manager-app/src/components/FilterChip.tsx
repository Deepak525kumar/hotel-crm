import { Pressable, StyleSheet } from 'react-native';

import { Radius, ThemedText, useTheme } from '@hotel-crm/mobile-shared';

/**
 * A tappable filter tag.
 *
 * Tags, not a sheet, for the filters a manager flips many times a minute
 * (today vs this week, late, unverified): one tap and the list answers, where
 * the bottom sheet costs open-choose-close. The sheet stays for the hotel,
 * which has too many values for a row.
 */
export function FilterChip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      hitSlop={4}
      style={[
        styles.chip,
        { borderColor: selected ? theme.text : theme.backgroundSelected },
        selected && { backgroundColor: theme.backgroundSelected },
      ]}
    >
      <ThemedText type={selected ? 'smallBold' : 'small'} themeColor={selected ? 'text' : 'textSecondary'}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 36,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderRadius: Radius.md,
    borderWidth: 1,
  },
});
