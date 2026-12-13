import { Platform } from 'react-native';
import Constants from 'expo-constants';
import type { useRouter } from 'expo-router';
import { api } from '@/lib/api';
import { PUSH_APP } from '@/constants/app-config';
import { useNotificationStore } from '@/stores/notification-store';

type Router = ReturnType<typeof useRouter>;

/**
 * Device push-token registration (Epic 7 PR 7.7, ADR-029 §4).
 *
 * Requests the OS notification permission, reads the raw device push token,
 * and registers it against the backend's `POST /notifications/push-tokens`.
 *
 * Deliberately uses `getDevicePushTokenAsync()` (the raw APNs/FCM token), not
 * `getExpoPushTokenAsync()`: the Platform Worker talks to APNs and FCM
 * directly (PR 7.5) rather than relaying through Expo's push service, so an
 * Expo token would be undeliverable.
 *
 * Never throws. Push is an enhancement, not a precondition for using the app —
 * a denied permission, a simulator with no push capability, or a backend
 * hiccup must not break login or block the UI. The outcome is returned so
 * callers (and tests) can distinguish the cases instead of guessing.
 */
export type PushRegistrationOutcome =
  | 'registered'
  | 'permission-denied'
  | 'unsupported-platform'
  | 'failed';

export async function registerForPushNotificationsAsync(): Promise<PushRegistrationOutcome> {
  // Web has no device push token; `getDevicePushTokenAsync()` would reject.
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') {
    return 'unsupported-platform';
  }

  // Expo Go on Android no longer supports remote push notifications
  if (Platform.OS === 'android' && Constants.appOwnership === 'expo') {
    console.warn('Push token registration skipped: not supported in Expo Go on Android.');
    return 'unsupported-platform';
  }

  try {
    const Notifications = require('expo-notifications') as typeof import('expo-notifications');
    // Ask only when not already granted: on iOS the OS prompt is one-shot, and
    // re-requesting an already-granted permission is a needless round-trip.
    const existing = await Notifications.getPermissionsAsync();
    const status =
      existing.status === 'granted'
        ? existing.status
        : (await Notifications.requestPermissionsAsync()).status;

    if (status !== 'granted') {
      return 'permission-denied';
    }

    const devicePushToken = await Notifications.getDevicePushTokenAsync();

    await api.notifications.registerPushToken({
      token: devicePushToken.data,
      platform: Platform.OS === 'ios' ? 'IOS' : 'ANDROID',
      app: PUSH_APP,
    });

    return 'registered';
  } catch (error) {
    // Swallowed by design (see the doc comment). Logged rather than silent so
    // a registration failure is still diagnosable from device logs.
    console.warn('Push token registration failed', error);
    return 'failed';
  }
}

/**
 * Foreground display + tap-through routing for incoming push notifications.
 *
 * Backend delivery (Platform Worker -> APNs/FCM, PR 7.5) was already real
 * before this: without this wiring, a push arriving while the app is open
 * produced no in-app banner (the OS suppresses a system notification for the
 * foreground app by default), and tapping a delivered notification did
 * nothing beyond returning to whatever screen was already open. Both gaps
 * are closed here using only already-registered `expo-notifications`
 * listeners -- no new channel, no new backend call, no websocket. Mirrors
 * the equivalent worker-app fix (same defect, same dependency versions).
 *
 * Returns an unsubscribe function; call once from the signed-in app's root
 * layout (mirrors registerForPushNotificationsAsync's placement) and clean
 * up on unmount.
 *
 * Originally duplicated verbatim from mobile/worker-app/src/lib/
 * push-notifications.ts (two independent Expo apps, no shared package
 * between them today); the two copies have since diverged — the worker app
 * added per-type deep-link routing for JOB_REQUEST_BROADCAST (a concept
 * this checker app has no equivalent of), this file has not. If a future
 * change needs equivalent behavior here, or the copies diverge further,
 * consider extracting a shared mobile package at that point rather than
 * keep hand-syncing two files.
 */
/**
 * Where tapping a notification goes -- the push AND the in-app detail
 * screen's Open button use this one function, so the two never drift.
 * '/notifications' means "nothing more specific to open".
 */
export function resolvePushTapRoute(data: Record<string, unknown> | undefined | null): string {
  if (data?.type === 'REWORK_COMPLETED' && typeof data.verification_id === 'string') {
    return `/verification/${data.verification_id}`;
  }
  return '/notifications';
}

export function subscribeToPushNotifications(router: Router): () => void {
  // Expo Go on Android no longer supports remote push notifications
  if (Platform.OS === 'android' && Constants.appOwnership === 'expo') {
    return () => {};
  }
  
  const Notifications = require('expo-notifications') as typeof import('expo-notifications');

  // Foreground behavior: show the OS banner/sound/badge even while the app
  // is open, rather than the SDK default of suppressing it. `notifications`
  // is the app's only channel (Alerts tab lists the same rows), so there is
  // no per-type filtering to do here.
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });

  // Tapping a delivered notification (from the tray, or the in-app banner
  // above) navigates to the Alerts tab, where the tapped notification is
  // already listed and can be marked read -- deliberately not a per-type
  // deep link: the backend's NotificationType/data payload isn't yet rich
  // enough to route to every producer's specific detail screen, and
  // guessing at that shape now would be a speculative abstraction.
  const responseSub = Notifications.addNotificationResponseReceivedListener((response) => {
    // CRR §14: a completed rework opens the evidence the worker just
    // uploaded, because "notified with the photo" is the requirement -- the
    // notifications list shows the message but not the images. Every other
    // type keeps the existing list behaviour: the payloads are not rich
    // enough to route them, and guessing would be speculative.
    const data = response?.notification?.request?.content?.data as
      | Record<string, unknown>
      | undefined;
    router.push(resolvePushTapRoute(data) as never);
  });

  // A delivered push means the server created a notification, so the bell's
  // unread count is now stale. Polling alone would leave it wrong for up to a
  // minute while the banner is on screen saying otherwise.
  const receivedSub = Notifications.addNotificationReceivedListener(() => {
    void useNotificationStore.getState().refresh();
  });

  return () => {
    responseSub.remove();
    receivedSub.remove();
  };
}
