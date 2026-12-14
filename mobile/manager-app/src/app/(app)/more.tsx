import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';

import {
  BottomTabInset,
  Card,
  EmptyState,
  Input,
  MaxContentWidth,
  ScreenHeader,
  SectionHeader,
  Spacing,
  ThemedText,
  ThemedView,
  UserAvatar,
  scopeOf,
  useAuthStore,
  useChatbotStore,
  useTheme,
} from '@hotel-crm/mobile-shared';

import { NotificationBell } from '@/components/NotificationBell';
import { roleLabelKey } from '@/lib/creatable-roles';
import { buildMenu, filterMenu, splitQuick, type MenuItem, type MenuTone } from '@/lib/more-menu';

/**
 * Everything the tab bar has no room for.
 *
 * GROUPED AND SEARCHABLE, not a flat list. The first version listed every
 * feature in one column with no structure, which the project owner flagged.
 * The pattern here follows what feature-heavy apps converge on — iOS
 * Settings, Salesforce, Workday: related items under group headers, a search
 * field once the list outgrows a screen, and icons only where they aid
 * recognition rather than as decoration.
 *
 * Search matters more than it looks: with ~15 destinations the list is two
 * scrolls long, and a manager who knows the word "payslip" should not have to
 * remember whether it lives under People or Money.
 *
 * Gating is the same as the screens behind each row. A row that opens a 403
 * is worse than an absent row — it teaches the manager the app is unreliable.
 *
 * 2026-12-14 redesign (owner: "good looking and easier and simple … looking
 * a little boring"): a profile card on top, the four places opened every
 * shift as large coloured tiles, and real symbols in tinted squares instead
 * of one-character glyphs. While searching, the tiles fold into the result
 * list so a match is never shown twice.
 */
export default function More() {
  const { t } = useTranslation();
  const theme = useTheme();
  const user = useAuthStore((s) => s.user);
  const scope = scopeOf(user);
  const [query, setQuery] = useState('');

  // The assistant row is gated on the same probe the home screen's launcher
  // uses. Probing here too because More is reachable without passing through
  // Home (a deep link, or the tab restored on launch), and an unprobed store
  // would hide a row the user does have. `probe()` no-ops once resolved.
  const chatbotAvailable = useChatbotStore((s) => s.available);
  const probeChatbot = useChatbotStore((s) => s.probe);
  useEffect(() => {
    void probeChatbot();
  }, [probeChatbot]);

  const groups = useMemo(
    () =>
      buildMenu({
        t,
        role: user?.role,
        scopeKind: scope.kind,
        chatbotAvailable: chatbotAvailable === true,
      }),
    [t, user?.role, scope.kind, chatbotAvailable]
  );
  const searching = query.trim().length > 0;
  const visible = useMemo(() => filterMenu(groups, query), [groups, query]);
  const { quick, rest } = useMemo(() => splitQuick(groups), [groups]);
  const listed = searching ? visible : rest;

  const toneColors = (tone: MenuTone) =>
    tone === 'neutral'
      ? { fg: theme.textSecondary, bg: theme.backgroundSelected }
      : { fg: theme[tone], bg: theme[`${tone}Subtle`] };

  const name = `${user?.first_name ?? ''} ${user?.last_name ?? ''}`.trim() || user?.email || '';

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <ScreenHeader title={t('nav.more')} action={<NotificationBell />} />

          <Pressable
            onPress={() => router.push('/(app)/profile')}
            accessibilityRole="button"
            accessibilityLabel={`${t('nav.profile')}: ${name}`}
          >
            <Card>
              <View style={styles.profile}>
                <UserAvatar userId={user?.id ?? ''} name={name} hasPhoto={user?.has_profile_photo} size={48} />
                <View style={styles.text}>
                  <ThemedText type="smallBold" numberOfLines={1}>
                    {name}
                  </ThemedText>
                  {user?.role ? (
                    <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                      {t(roleLabelKey(user.role))}
                    </ThemedText>
                  ) : null}
                </View>
                <ThemedText themeColor="textSecondary">›</ThemedText>
              </View>
            </Card>
          </Pressable>

          <Input
            value={query}
            onChangeText={setQuery}
            placeholder={t('common.search')}
            accessibilityLabel={t('common.search')}
          />

          {!searching && quick.length > 0 ? (
            <View style={styles.grid}>
              {quick.map((item) => {
                const c = toneColors(item.tone);
                return (
                  <Pressable
                    key={item.route}
                    testID={`quick-${item.route}`}
                    accessibilityRole="button"
                    accessibilityLabel={item.label}
                    onPress={() => router.push(item.route as never)}
                    style={({ pressed }) => [
                      styles.tile,
                      { backgroundColor: c.bg, opacity: pressed ? 0.75 : 1 },
                    ]}
                  >
                    <SymbolView name={item.symbol} tintColor={c.fg} size={28} />
                    <ThemedText type="smallBold" numberOfLines={2} style={{ color: c.fg }}>
                      {item.label}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {listed.length === 0 ? (
            <EmptyState title={t('common.none')} />
          ) : (
            listed.map((group) => (
              <View key={group.key} style={styles.group}>
                <SectionHeader title={group.title} />
                <Card>
                  {group.items.map((item, index) => (
                    <View key={item.route}>
                      {index > 0 ? (
                        <View style={[styles.divider, { backgroundColor: theme.border }]} />
                      ) : null}
                      <Row item={item} colors={toneColors(item.tone)} />
                    </View>
                  ))}
                </Card>
              </View>
            ))
          )}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

function Row({ item, colors }: { item: MenuItem; colors: { fg: string; bg: string } }) {
  return (
    <Pressable
      style={({ pressed }) => [styles.rowWrap, { opacity: pressed ? 0.7 : 1 }]}
      accessibilityRole="button"
      accessibilityLabel={item.label}
      onPress={() => router.push(item.route as never)}
    >
      <View style={[styles.iconBox, { backgroundColor: colors.bg }]}>
        <SymbolView name={item.symbol} tintColor={colors.fg} size={18} />
      </View>
      <View style={styles.text}>
        <ThemedText type="smallBold" numberOfLines={1}>
          {item.label}
        </ThemedText>
        {item.hint ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {item.hint}
          </ThemedText>
        ) : null}
      </View>
      <ThemedText themeColor="textSecondary">›</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  safe: { flex: 1 },
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    paddingBottom: BottomTabInset,
    maxWidth: MaxContentWidth,
    width: '100%',
    alignSelf: 'center',
  },
  profile: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  // Two per row: (100% - one gap) / 2, written as a basis so it holds on
  // any width without measuring.
  tile: {
    flexBasis: '48%',
    flexGrow: 1,
    minHeight: 96,
    borderRadius: 16,
    padding: Spacing.three,
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  group: { gap: Spacing.two },
  rowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    minHeight: 52,
    paddingVertical: Spacing.two,
  },
  iconBox: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, flexShrink: 1, minWidth: 0, gap: 1 },
  divider: { height: StyleSheet.hairlineWidth },
});
