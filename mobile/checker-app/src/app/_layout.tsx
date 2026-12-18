import { Stack, DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
// Our hook, not React Native's: the navigation chrome (DarkTheme/DefaultTheme)
// must honour the user's theme setting too, or the header and tab bar stay in
// the OS scheme while every screen switches.
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useEffect } from 'react';
import * as SplashScreen from 'expo-splash-screen';
import { useAuthStore } from '@/stores/auth-store';
import { useLocaleStore } from '@/stores/locale-store';
import { useThemeStore } from '@/stores/theme-store';
// Side-effect import: initialises i18next before any screen calls useTranslation.
import '@/lib/i18n';
import { useTranslation } from 'react-i18next';
import { AuthGuard } from '@/components/AuthGuard';
import { ConsentGate } from '@/components/consent/ConsentGate';
import { ChatLauncher } from '@/components/ChatLauncher';

SplashScreen.preventAutoHideAsync();

/**
 * The route the app opens on.
 *
 * Reported live: the app started on the Consent screen -- the one under
 * Profile -- whether or not consent had been given, so the dashboard was
 * never the landing screen. Cause: expo-router's getSortedChildren() places
 * EXPLICITLY DECLARED <Stack.Screen> children ahead of the file-system
 * routes, and React Navigation treats the first screen in a stack as its
 * initial route when none is named. This layout declares `consent` first
 * (purely to set headerShown), which silently made it the app's entry point
 * -- so index.tsx, whose whole job is to redirect to (app) or to login, was
 * never rendered at all.
 *
 * Naming the anchor fixes it without depending on the order options happen
 * to be declared in. `anchor` is this version's name for it;
 * `initialRouteName` is still read as a fallback (getRoutesCore.js), and both
 * are given so a version move in either direction keeps working.
 */
export const unstable_settings = {
  anchor: 'index',
  initialRouteName: 'index',
};

export default function RootLayout() {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const { initialize, isInitialized } = useAuthStore();
  const user = useAuthStore((s) => s.user);
  const hydrateLocale = useLocaleStore((s) => s.hydrate);
  const hydrateTheme = useThemeStore((s) => s.hydrate);
  const themeHydrated = useThemeStore((s) => s.hydrated);
  const reconcileLocale = useLocaleStore((s) => s.reconcileFromServer);
  const localeReconciled = useLocaleStore((s) => s.reconciled);

  useEffect(() => {
    initialize();
  }, [initialize]);

  // Apply any cached language choice before first paint, so the app does not
  // flash German at a checker who set it to Arabic.
  useEffect(() => {
    void hydrateLocale();
  }, [hydrateLocale]);

  // Same reasoning for the stored light/dark choice: without this the app opens
  // in the OS scheme and then snaps to the user's setting once storage resolves.
  // It is also what flips `hydrated`, which gates hideAsync() below -- omitting
  // it holds the splash screen open forever.
  useEffect(() => {
    void hydrateTheme();
  }, [hydrateTheme]);

  // Once auth resolves, the stored preference (if any) wins over the cached
  // and device-negotiated guess. Runs whichever way auth settles: a signed-out
  // checker keeps their cached choice so the login screen is translated.
  useEffect(() => {
    if (!isInitialized || localeReconciled) return;
    void reconcileLocale(user?.preferred_language ?? null);
  }, [isInitialized, localeReconciled, user?.preferred_language, reconcileLocale]);

  // Also waits for the stored theme. Without it the app paints in the OS scheme
  // for the moment storage takes to answer, so a worker who chose dark sees a
  // white flash on every launch. The store sets `hydrated` even when storage
  // throws, so this cannot hold the splash screen open.
  useEffect(() => {
    if (isInitialized && themeHydrated) {
      SplashScreen.hideAsync();
    }
  }, [isInitialized, themeHydrated]);

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <AuthGuard>
        <ConsentGate>
          {/* headerShown false for EVERY route, as worker-app does, not route by
              route. Found 2026-12-18 on a simulator walk-through: "Start
              checking" opened inspection/board under iOS's default bar reading
              "< (app)  inspection/board", above the screen's own Back link --
              the route had never been registered below, and neither had
              inspection/room/[roomDayId], job/[id] or offer/[id]. Every screen
              here draws its own header; attendance/[id] opts back in. */}
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(auth)" options={{ headerShown: false }} />
            <Stack.Screen name="(app)" options={{ headerShown: false }} />
            <Stack.Screen name="index" options={{ headerShown: false }} />
            <Stack.Screen
              name="attendance/[id]"
              options={{ title: t('nav.attendanceDetail'), headerShown: true }}
            />
            <Stack.Screen name="verification/[id]" options={{ headerShown: false }} />
            {/* ADR-065: the onboarding gate is universal for non-Admin roles.
                AuthGuard redirects a non-ACTIVE checker here. */}
            <Stack.Screen name="onboarding" options={{ headerShown: false }} />
            <Stack.Screen name="rating/[id]" options={{ headerShown: false }} />
            {/* headerShown false like its siblings: the screen draws its own
                <ScreenHeader>, and expo-router's bar on top of it is the
                double-title this app just removed from the tab layout.

                Reported 2026-09-21: Orla showed a second heading with a
                back button above its own header, and the worker app did not.
                The screens are byte-identical -- the difference is this
                navigator. The worker app sets `headerShown: false` once in
                `screenOptions`, so an unregistered route inherits it; this
                one registers routes individually, so an unregistered route
                gets the DEFAULT bar instead. `assistant` was never listed,
                and the comment above it had been left behind without the
                line it describes. Anything added to src/app/ here needs its
                own entry, or it acquires a header nobody asked for. */}
            <Stack.Screen name="assistant" options={{ headerShown: false }} />
            {/* The inspection entry point since 2026-09-01. select-worker is
                still registered because it is the fallback for a room the
                worker never logged, reached from this screen's footer. */}
            <Stack.Screen name="inspection/select-room" options={{ headerShown: false }} />
            <Stack.Screen name="inspection/select-worker" options={{ headerShown: false }} />
            {/* Where check-in and check-out live. Home, Schedule and Attendance
                all route here; without it the Start-checking gate could tell a
                checker to check in with nowhere to do it. */}
            <Stack.Screen name="shift/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="documents" options={{ headerShown: false }} />
            <Stack.Screen name="consent" options={{ headerShown: false }} />
            <Stack.Screen name="hr" options={{ headerShown: false }} />
            <Stack.Screen name="settings" options={{ headerShown: false }} />
            <Stack.Screen name="notification/[id]" options={{ headerShown: false }} />
          </Stack>
          {/* Orla on every screen (owner, 2026-12-13); it hides itself where it must. */}
          <ChatLauncher />
        </ConsentGate>
      </AuthGuard>
    </ThemeProvider>
  );
}
