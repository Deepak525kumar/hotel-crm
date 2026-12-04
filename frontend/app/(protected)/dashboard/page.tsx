"use client";

import { useMemo } from "react";
import { useAuth } from "@/hooks/useAuth";
import { RoleGate, StaffingWriteGate } from "@/components/auth/RoleGate";
import { MyStatsCard } from "@/components/analytics/MyStatsCard";
import { OnboardingCallout } from "@/components/onboarding/OnboardingCallout";
import { ManagerActionRequired } from "@/components/dashboard/ManagerActionRequired";
import { ManagerRecentActivity } from "@/components/dashboard/ManagerRecentActivity";
import { ManagerToday } from "@/components/dashboard/ManagerToday";
import { ManagerTomorrow } from "@/components/dashboard/ManagerTomorrow";
import { ManagerWeek } from "@/components/dashboard/ManagerWeek";
import { WorkerUpcomingSchedule } from "@/components/dashboard/WorkerUpcomingSchedule";
import { WorkerAlerts } from "@/components/dashboard/WorkerAlerts";
import { todayKeyInCalendarTimezone } from "@/lib/calendar";
import { useTranslation } from "react-i18next";
import { PageHeader } from "@/components/ui";

export default function DashboardPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  // One Berlin day for all three bands, computed once, so a render straddling
  // midnight cannot show today's attendance beside tomorrow's job requests.
  const today = useMemo(() => todayKeyInCalendarTimezone(), []);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("nav.dashboard")}
        description={`${t("home.greetingNoName")}${user ? `, ${user.first_name}` : ""}.`}
      />

      {/* Owner decision 2026-08-12: a brand-new user had NO way to discover
          /onboarding in the UI — the route worked only if you typed it. This
          sits directly under the page header (above "Your account") because
          for an applicant it is the single most important action on the page.
          It self-hides once the record is ACTIVE, and renders nothing at all
          for a user with no onboarding record, so it costs an established
          employee or an Admin no vertical space. */}
      <OnboardingCallout />



      <StaffingWriteGate>
        {/* `grid-cols-1` IS THE FIX, not decoration. With no explicit column
            below `sm`, the grid gets one implicit `auto` track, and an auto
            track grows to fit its widest content -- so a single notification
            title with a long unbroken string (an email, an id, a German
            compound) widened the whole page past a phone's edge. Reported on
            the admin dashboard, whose notifications carry exactly that kind of
            text. `grid-cols-1` compiles to `minmax(0, 1fr)`, a track that is
            allowed to shrink.

            It also explains a second report: the Orla launcher is `fixed` at
            `right: 1rem`, and once the page is wider than the screen that
            edge is off-screen. The launcher was never missing -- it was
            parked beyond the right-hand side of a page that had grown. */}
        {/* Owner decision 2026-12-04: the four stat tiles and the Top
            workers table went. Neither answered the question a manager opens
            this page with, which is "what needs me today". The bands now
            follow the manager app's home: the day's shape, then what needs
            me (hidden when nothing does), then the rest. Rates and the
            leaderboard remain one click away on /analytics. */}
        <div className="mb-6 grid grid-cols-1 gap-4">
          <ManagerToday today={today} />
          <ManagerActionRequired today={today} />
          {/* Look-ahead (owner, 2026-12-04): tomorrow's roster beside the
              week at a glance, so a thin day shows up while there is still
              time to fill it. The week strip replaced a list of unfilled job
              requests the owner found less useful than seeing the week. */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ManagerTomorrow today={today} />
            <ManagerWeek today={today} />
          </div>
          <ManagerRecentActivity />
        </div>
      </StaffingWriteGate>

      {/* GD-06: worker-only, self-scoped counterpart of the staffing dashboard above
          — no leaderboard, no other worker's data (see MyStatsCard's own
          comment). Previously only reachable from /profile. */}
      {/* `checker` added 2026-09-22. A checker signing in got a BLANK page:
          the block above is gated to staffing-write roles and this one was
          gated to `worker`, so a checker matched neither and the dashboard
          rendered nothing at all.

          These three cards need no checker-specific version, which is why none
          was written. Each is self-scoped on the server and already serves the
          role: /assignments narrows to the caller for any self-scoped role and
          `isSelfScopedRole` counts `checker` (lib/scope.ts), /analytics/my-stats
          is deliberately ungated ("any authenticated role, no admin/manager
          permission gate"), and GET /hr/payroll lists `checker` among its
          allowed roles. The mobile checker home fetches this same trio. */}
      <RoleGate allow={["worker", "checker"]}>
        {/* Same flaw as the manager row above, not yet reported only because a
            worker's notifications happen to be short. */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 mb-6">
          <WorkerUpcomingSchedule />
          <WorkerAlerts />
        </div>
        <MyStatsCard />
      </RoleGate>
    </div>
  );
}
