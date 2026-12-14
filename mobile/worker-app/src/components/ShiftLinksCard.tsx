import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useTranslation } from 'react-i18next';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * Getting to the hotel, and reaching it. Twin of the same file in the other
 * on-site app.
 *
 * Owner, 2026-12-14: "Open in Maps should be better … map icon". It was a
 * bold text row with "By address" under it -- no icon, and not the address
 * it would search for. Each action is now an icon tile, a label, and the
 * exact thing it will open (address, number, email).
 */
export function ShiftLinksCard({
  address,
  exact,
  phone,
  email,
  onDirections,
}: {
  address: string;
  exact: boolean;
  phone?: string | null;
  email?: string | null;
  onDirections: () => void;
}) {
  const { t } = useTranslation();
  return (
    <ThemedView type="backgroundElement" style={styles.card}>
      <LinkRow
        symbol={{ ios: 'map.fill', android: 'map', web: 'map' }}
        tone="primary"
        label={t('shifts.openInMaps', 'Open in Maps')}
        detail={address}
        hint={exact ? t('shifts.exactLocation', 'Exact location') : t('shifts.addressSearch', 'By address')}
        onPress={onDirections}
      />
      {phone ? (
        <LinkRow
          symbol={{ ios: 'phone.fill', android: 'call', web: 'call' }}
          tone="success"
          label={t('shifts.callHotel', 'Call hotel')}
          detail={phone}
          onPress={() => void Linking.openURL(`tel:${phone}`)}
        />
      ) : null}
      {email ? (
        <LinkRow
          symbol={{ ios: 'envelope.fill', android: 'mail', web: 'mail' }}
          tone="neutral"
          label={t('shifts.emailHotel', 'Email hotel')}
          detail={email}
          onPress={() => void Linking.openURL(`mailto:${email}`)}
        />
      ) : null}
    </ThemedView>
  );
}

function LinkRow({
  symbol,
  tone,
  label,
  detail,
  hint,
  onPress,
}: {
  symbol: Extract<SymbolViewProps['name'], object>;
  tone: 'primary' | 'success' | 'neutral';
  label: string;
  detail: string;
  hint?: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  const fg = tone === 'neutral' ? theme.textSecondary : theme[tone];
  const bg = tone === 'neutral' ? theme.backgroundSelected : theme[`${tone}Subtle`];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${detail}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={[styles.icon, { backgroundColor: bg }]}>
        <SymbolView name={symbol} tintColor={fg} size={20} />
      </View>
      <View style={styles.text}>
        <ThemedText type="smallBold">{label}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
          {detail}
        </ThemedText>
        {hint ? (
          <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
            {hint}
          </ThemedText>
        ) : null}
      </View>
      <ThemedText themeColor="textSecondary">›</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 12, paddingHorizontal: Spacing.three, paddingVertical: Spacing.one },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, paddingVertical: Spacing.two, minHeight: 56 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0, gap: 1 },
  hint: { fontSize: 12 },
});
