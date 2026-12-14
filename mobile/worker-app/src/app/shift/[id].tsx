import { mutate } from 'swr';
import { StyleSheet, ScrollView, Pressable, ActivityIndicator, Alert, View, Linking, Platform, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { getCoordinatesIfAvailable } from '@/lib/optional-location';
import { ThemedText } from '@/components/themed-text';
import { ShiftAttendanceCard } from '@/components/ShiftAttendanceCard';
import { ShiftInfoCard } from '@/components/ShiftInfoCard';
import { ShiftLinksCard } from '@/components/ShiftLinksCard';
import { CheckCard } from '@/components/CheckCard';
import { ThemedView } from '@/components/themed-view';
import { BOARD_KEY } from '@/hooks/use-room-board';
import { api } from '@/lib/api';
import { Spacing } from '@/constants/theme';
import type { WorkerAssignment, Attendance, QualityCheck } from '@/types/api';
import { useTheme } from '@/hooks/use-theme';
import { useTranslation } from 'react-i18next';
import { BackLink } from '@/components/BackLink';
import { translateApiError } from '../../lib/api-error-i18n';
import { formatHotelAddress, hasCoordinates, mapsUrlFor, type MapPlatform } from '@/lib/map-link';
import { matchesCheck, SEARCH_THRESHOLD } from '@/lib/check-search';


export default function ShiftDetailScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [shift, setShift] = useState<WorkerAssignment | null>(null);
  const [att, setAtt] = useState<Attendance | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const [checks, setChecks] = useState<QualityCheck[] | null>(null);
  const [checkQuery, setCheckQuery] = useState('');
  const theme = useTheme();

  // Filtered here rather than inside the JSX so the "no matches" branch below
  // can tell an empty search result apart from a shift nobody has checked.
  const visibleChecks = (checks ?? []).filter((c) =>
    matchesCheck(c, checkQuery, t(`quality.outcome${c.status}`))
  );

  // AssignmentDto does not embed attendance, so resolve it by assignment_id.
  // This survives app restart / navigation / reload because it is fetched
  // fresh from the backend each time the screen loads or an action completes.
  const loadAttendance = async (assignmentId: string) => {
    const records = await api.attendance.listByAssignment(assignmentId);
    setAtt(records[0] ?? null);
  };

  const reload = async () => {
    if (!id) return;
    const [assignment] = await Promise.all([
      api.assignments.get(id),
      loadAttendance(id),
    ]);
    setShift(assignment);
  };

  // Fetched separately from the shift itself and tolerant of failure: the
  // check list is additional context, and a worker who cannot load it must
  // still be able to check in and out. `null` means "not loaded", which the
  // section below renders as nothing rather than as "no checks yet".
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    void api.quality
      .checksForAssignment(id)
      .then((res) => {
        if (!cancelled) setChecks(res.checks ?? []);
      })
      .catch(() => {
        if (!cancelled) setChecks(null);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    if (!id) return;
    Promise.all([
      api.assignments.get(id).then(setShift),
      loadAttendance(id),
    ]).finally(() => setLoading(false));
  }, [id]);

  // GD-14 (SPEC-GEO-001 TREQ-GEO-001/002/003): location is sampled as part of
  // Check In itself and sent with the same request, so backend-attendance's
  // geofence verification (IF-GEO-DISTANCE-CHECK via backend-geo) runs before
  // the check-in is committed -- there is no separate "Verify Location" step.
  // Location is sampled once per tap, never continuously (RULE-GEO-002) -- no
  // background/watch API is used. If location can't be obtained (permission
  // denied, no signal), the check-in request is still sent without
  // coordinates -- backend-attendance is the actual enforcement point and
  // will reject it with a clear message if this hotel has a geofence
  // configured (denying permission must not bypass the geofence); if the
  // hotel has none configured, the same omission is accepted as before.
  const handleCheckIn = async () => {
    if (!shift) return;
    setActing(true);
    try {
      // Undefined when the module, the permission or the fix is unavailable;
      // the backend decides whether this hotel requires coordinates.
      const location = await getCoordinatesIfAvailable();

      await api.attendance.checkIn(shift.id, location);
      await reload();
      // The room board opens and closes with check-in. Without this it waited
      // for the next one-minute poll -- the "long pause" reported 2026-12-14.
      void mutate(BOARD_KEY);
      Alert.alert(t('shifts.checkedIn'), t('shifts.checkInSuccess'));
    } catch (err) {
      Alert.alert(t('errors.title'), translateApiError(err, t, 'shifts.checkInFailed'));
    } finally {
      setActing(false);
    }
  };

  const handleCheckOut = async () => {
    if (!att?.id) return;
    setActing(true);
    try {
      // Undefined when the module, the permission or the fix is unavailable;
      // the backend decides whether this hotel requires coordinates.
      const location = await getCoordinatesIfAvailable();

      await api.attendance.checkOut(att.id, location);
      await reload();
      // The room board opens and closes with check-in. Without this it waited
      // for the next one-minute poll -- the "long pause" reported 2026-12-14.
      void mutate(BOARD_KEY);
      Alert.alert(t('shifts.checkedOut'), t('shifts.checkOutSuccess'));
    } catch (err) {
      Alert.alert(t('errors.title'), translateApiError(err, t, 'shifts.checkOutFailed'));
    } finally {
      setActing(false);
    }
  };

  if (loading) {
    return (
      <ThemedView style={styles.center}>
        <ActivityIndicator />
      </ThemedView>
    );
  }

  if (!shift) {
    return (
      <ThemedView style={styles.center}>
        <ThemedText type="small" themeColor="textSecondary">{t('shifts.notFound')}</ThemedText>
      </ThemedView>
    );
  }

  const wr = shift.work_request;
  const hotel = shift.hotel ?? null;
  // shift.day is the authoritative calendar day (YYYY-MM-DD, always present);
  // work_request.shift_date only exists for request-backed shifts.
  const dayIso = shift.day ?? wr?.shift_date ?? null;

  const openDirections = async () => {
    if (!hotel) return;
    const platform: MapPlatform =
      Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';
    const url = mapsUrlFor(hotel, platform);
    try {
      await Linking.openURL(url);
    } catch {
      // A device with no map app at all: tell the worker rather than failing
      // silently, and leave the address on screen above to copy.
      Alert.alert(t('errors.title'), t('shifts.mapsUnavailable', 'No map app is available on this device.'));
    }
  };

  const canCheckIn = ['CONFIRMED', 'IN_PROGRESS'].includes(shift.status) && !att?.check_in_at;
  const canCheckOut = !!(att?.check_in_at && !att?.check_out_at);

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <BackLink />
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
          <ShiftInfoCard
            status={shift.status}
            hotelName={hotel?.name}
            address={hotel ? formatHotelAddress(hotel) : null}
            day={dayIso}
            start={shift.shift_start_time}
            end={shift.shift_end_time}
            position={wr?.position}
            assignedBy={shift.assigned_by_name}
            description={wr?.description}
            timezone={hotel?.timezone}
          />

          {/* Getting there. An address-based link, because no hotel has
              coordinates yet; mapsUrlFor prefers them automatically once they
              exist. */}
          {hotel && (
            <ShiftLinksCard
              address={formatHotelAddress(hotel)}
              exact={hasCoordinates(hotel)}
              phone={hotel.contact_phone}
              email={hotel.contact_email}
              onDirections={() => void openDirections()}
            />
          )}

          <ThemedText type="small" themeColor="textSecondary" style={styles.sectionLabel}>{t("nav.attendance")}</ThemedText>
          <ShiftAttendanceCard
            att={att ?? null}
            action={
              canCheckIn
                ? { kind: 'checkIn', onPress: () => void handleCheckIn(), busy: acting }
                : canCheckOut
                  ? { kind: 'checkOut', onPress: () => void handleCheckOut(), busy: acting }
                  : null
            }
          />

          {canCheckOut && (
            <Pressable
              onPress={() => router.push('/(app)/rooms')}
              style={({ pressed }) => [
                styles.logRoomBtn,
                { opacity: pressed ? 0.7 : 1, borderColor: theme.primary }
              ]}
            >
              <ThemedText type="smallBold" style={{ color: theme.primary }}>
                {t('rooms.addTitle', 'Log a finished room')}
              </ThemedText>
            </Pressable>
          )}

          {/* The checks recorded against this shift. Owner decision,
              2026-08-29: the worker sees every inspection of their own work,
              passed or sent back, and opens one to the same screen the checker
              sees. Hidden entirely while unloaded, so a failed fetch never
              reads as "nobody has checked this". */}
          {checks && checks.length > 0 ? (
            <>
              <ThemedText type="smallBold" style={styles.title}>
                {t('quality.checksTitle')}
              </ThemedText>
              {/* The box appears only once the list is long enough to need it
                  (owner decision, 2026-08-30: search where there are multiple
                  entries). On a three-room shift it is clutter; at ~100 rooms
                  scrolling to find room 412 is the entire problem. Filtered on
                  the device rather than over the network -- these checks are
                  already loaded, so a round-trip would only add latency to
                  every keystroke. */}
              {checks.length > SEARCH_THRESHOLD ? (
                <TextInput
                  style={[
                    styles.search,
                    { backgroundColor: theme.backgroundElement, color: theme.text },
                  ]}
                  placeholder={t('quality.searchChecksPlaceholder')}
                  placeholderTextColor={theme.textSecondary}
                  value={checkQuery}
                  onChangeText={setCheckQuery}
                  autoCapitalize="none"
                  autoCorrect={false}
                  clearButtonMode="while-editing"
                />
              ) : null}
              <View style={styles.checkList}>
                {visibleChecks.length > 0 ? (
                  visibleChecks.map((check) => (
                    <CheckCard
                      key={check.id}
                      check={check}
                      onPress={() => router.push(`/check/${check.id}`)}
                    />
                  ))
                ) : (
                  /* Distinct from "nobody has checked this shift" below: the
                     checks exist, this search just does not match them. */
                  <ThemedText
                    type="small"
                    themeColor="textSecondary"
                    style={styles.searchEmpty}
                  >
                    {t('quality.searchChecksNoMatch')}
                  </ThemedText>
                )}
              </View>
            </>
          ) : checks && checks.length === 0 ? (
            <>
              <ThemedText type="smallBold" style={styles.title}>
                {t('quality.checksTitle')}
              </ThemedText>
              <ThemedView type="backgroundElement" style={styles.section}>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('quality.checksNoneBody')}
                </ThemedText>
              </ThemedView>
            </>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  checkList: { gap: Spacing.two, marginBottom: Spacing.three },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  safeArea: { flex: 1, paddingHorizontal: Spacing.four, paddingTop: Spacing.four },
  back: { marginBottom: Spacing.three },
  scroll: { paddingBottom: Spacing.six },
  title: { marginBottom: Spacing.three },
  search: {
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    marginBottom: Spacing.two,
    fontSize: 15,
  },
  searchEmpty: { padding: Spacing.three },
  section: { borderRadius: Spacing.two, overflow: 'hidden', marginBottom: Spacing.three },
  sectionLabel: { marginBottom: Spacing.two, textTransform: 'uppercase', letterSpacing: 0.8 },
  logRoomBtn: { borderWidth: 2, borderRadius: Spacing.two, height: 48, justifyContent: 'center', alignItems: 'center', marginBottom: Spacing.three },
});
