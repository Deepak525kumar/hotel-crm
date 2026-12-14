import { mutate } from 'swr';
import { StyleSheet, ScrollView, ActivityIndicator, Alert, Linking, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { getCoordinatesIfAvailable } from '@/lib/optional-location';
import { ThemedText } from '@/components/themed-text';
import { ShiftAttendanceCard } from '@/components/ShiftAttendanceCard';
import { ShiftInfoCard } from '@/components/ShiftInfoCard';
import { ShiftLinksCard } from '@/components/ShiftLinksCard';
import { ThemedView } from '@/components/themed-view';
import { INSPECTION_BOARD_KEY } from '@/hooks/use-inspection-board';
import { api } from '@/lib/api';
import { Spacing } from '@/constants/theme';
import type { WorkerAssignment, AttendanceRecord } from '@/types/api';
import { useTranslation } from 'react-i18next';
import { BackLink } from '@/components/BackLink';
import { translateApiError } from '../../lib/api-error-i18n';
import { formatHotelAddress, hasCoordinates, mapsUrlFor, type MapPlatform } from '@/lib/map-link';


export default function ShiftDetailScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [shift, setShift] = useState<WorkerAssignment | null>(null);
  const [att, setAtt] = useState<AttendanceRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);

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
      void mutate(INSPECTION_BOARD_KEY);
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
      void mutate(INSPECTION_BOARD_KEY);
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
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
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
  section: { borderRadius: Spacing.two, overflow: 'hidden', marginBottom: Spacing.three },
  sectionLabel: { marginBottom: Spacing.two, textTransform: 'uppercase', letterSpacing: 0.8 },
});
