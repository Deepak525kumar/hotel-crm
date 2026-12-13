import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter, useSegments } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { ThemedText , Radius, Spacing , useTheme , useChatbotStore , useAuthStore, api, getItem, setItem } from '@hotel-crm/mobile-shared';
import { buildRoomPrompt } from '@/lib/room-prompt';
import { todayInBerlin } from '@/lib/today';

/**
 * The floating assistant launcher.
 *
 * RENDERS NOTHING AT ALL when the backend does not serve the chatbot, which
 * is its state in production (`FEATURE_CHATBOT` is off, so every
 * `/chatbot/*` route 404s). The probe runs once per session and failure is
 * silent: a worker mid-shift must not find a button that errors when
 * pressed, and must not be shown that an unreleased feature exists.
 *
 * A BUTTON THAT NAVIGATES, not an overlay panel. The web widget opens a
 * panel over the page because a desktop viewport has room for both; a phone
 * does not, and a chat squeezed into a floating card would be worse than the
 * full screen it can have for free. This is the same capability in the shape
 * the platform actually affords.
 */
/**
 * On EVERY screen of the app (owner, 2026-12-13: "on all screens"), mounted
 * once in the root layout instead of on the home tab alone -- except where
 * it cannot help or would get in the way: signing in, the consent and
 * onboarding gates (which must be finished first), the wrong-app notice, and
 * Orla's own screen.
 */
const HIDDEN_ON = new Set(['(auth)', 'login', 'consent', 'onboarding', 'wrong-app', 'assistant']);
export function hiddenOn(segments: readonly string[]): boolean {
  return segments.length === 0 || segments.some((s) => HIDDEN_ON.has(s));
}
// React Navigation's default bottom tab bar height before the safe-area inset.
const TAB_BAR_HEIGHT = 56;

/**
 * Space a screen's own bottom bar must leave free for this button, off the
 * tab screens: its offset (Spacing.five) + its pill height (~56) + a gap.
 * Owner report 2026-12-14: Orla covered the Save/Discard bar on the room
 * board. Screens with a fixed bottom bar add this as bottom padding (plus
 * the safe-area inset) so their buttons sit above the pill.
 */
export const LAUNCHER_CLEARANCE = Spacing.five + 56 + Spacing.two;

export function ChatLauncher() {
  const theme = useTheme();
  const { t } = useTranslation();
  const router = useRouter();
  const { available, probe } = useChatbotStore();
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const segments = useSegments() as string[];
  const insets = useSafeAreaInsets();

  // Probed only once someone is signed in: the launcher now lives in the
  // root layout, which mounts on the login screen, and a probe made there
  // answers 401 and would hide Orla for the rest of the session.
  useEffect(() => {
    if (userId) void probe();
  }, [probe, userId]);

  // THE DAILY ROOM REMINDER (owner, 2026-12-13: open Orla once a day). On the
  // first app use of the Berlin day, if a hotel of this manager's has nothing
  // saved for today, Orla's screen opens with the reminder and buttons. The
  // day key is stored as soon as the check runs, so going back never reopens
  // it that day. Manager and regional manager both; never admin (the server
  // returns no hotels for one). A failed check is silent and retried next launch.
  const role = useAuthStore((s) => s.user?.role ?? null);
  const greet = useChatbotStore((s) => s.greet);
  // Not over onboarding, consent or the wrong-app screen: wait until the
  // manager reaches a normal screen (review F-2, 2026-12-13).
  const blocked = hiddenOn(segments);
  useEffect(() => {
    if (blocked || available !== true || !userId || (role !== 'manager' && role !== 'regional_manager')) return;
    const key = `orla-room-prompt:${userId}:${todayInBerlin()}`;
    let alive = true;
    void (async () => {
      try {
        if (await getItem(key)) return;
        const r = await api.housekeeping.todayPrompt();
        if (!alive) return;
        await setItem(key, '1');
        if (r.hotels.length === 0) return;
        const { text, suggestions } = buildRoomPrompt(t as never, r.hotels);
        greet(text, suggestions);
        router.push('/assistant');
      } catch {
        // A reminder is not worth an error on screen.
      }
    })();
    return () => {
      alive = false;
    };
  }, [blocked, available, userId, role, t, greet, router]);

  if (available !== true || !userId || hiddenOn(segments)) return null;

  // On a tab screen the tab bar sits at the bottom of the window, and this
  // button is positioned against the window (root layout), so it is lifted
  // clear of the bar; elsewhere it keeps its old place.
  const onTabs = segments[0] === '(app)';
  const bottom = onTabs ? TAB_BAR_HEIGHT + insets.bottom + Spacing.three : Spacing.five + insets.bottom;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('chatbot.title', 'Orla')}
      onPress={() => router.push('/assistant')}
      style={[styles.fab, { backgroundColor: theme.primary, bottom }]}
    >
      {/* A MARK AND A NAME, not one or the other.
          
          This was the word "Assistant" alone, on the reasoning that a
          speech-bubble glyph reads as decoration to someone who has not seen
          the feature -- which was right about the glyph and wrong about the
          word. "Assistant" is a category, and the assistant has a name:
          Orla. A name is the one label that needs no translation, so it
          serves ar/ur/uk exactly as well as en, and it is what someone is
          told to look for when a colleague says "ask Orla".

          THE NAME WAS "ZELLE" UNTIL 2026-10-01, AND IT COST AN APP STORE
          REJECTION. Zelle is the US bank-owned P2P payments network, so App
          Review read a hotel app carrying that name as undisclosed financial
          functionality and rejected FHM Checker under guideline 2.3.1(a),
          "hidden features", with an Extended Review warning attached. They
          never had to log in: the name was also in
          NSMicrophoneUsageDescription, which is read straight off the
          binary. Any future name for this assistant must be checked against
          live trademarks in EVERY sector, not just software -- Orla was
          picked only after Juna, Neela, Marlo, Talo, Kaja and Tavi all
          turned out to be taken, two of them by finance products.

          The badge is a circle with an O, built from a View and Text rather
          than an SVG: these apps ship no vector library (no react-native-svg,
          no vector-icons), and adding one to draw a 20px circle would be a
          dependency for a shape the layout engine already draws. */}
      <View style={[styles.badge, { borderColor: '#FFFFFF' }]}>
        <ThemedText style={styles.badgeLetter}>O</ThemedText>
      </View>
      <ThemedText style={styles.label}>{t('chatbot.title', 'Orla')}</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fab: {
    position: 'absolute',
    right: Spacing.three,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
    borderRadius: Radius.full,
    // The badge sits beside the name rather than above it: a pill is easier
    // to hit one-handed than a tall stack, and these users are mid-shift.
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    // Raised above the scrolling content it floats over.
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  label: { color: '#FFFFFF', fontWeight: '600' },
  badge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Nudged up a hair: a capital Z sits low in its line box, and centring the
  // box is not the same as centring the letter.
  badgeLetter: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
    lineHeight: 15,
  },
});
