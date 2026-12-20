# Static inventory (2026-12-20), first pass

Built from source by a read-only agent with grep-level depth, so it is approximate. Element counts are handler hits and are not deduplicated. Labels are not yet resolved from en.json. The Phase 1 traversal agents fill in visible labels and coverage.

## Counts
| Client | Screens | Interactive handlers (approx.) |
|---|---|---|
| worker-app | 24 (+ index redirect, 3 layouts) | ~130 |
| checker-app | 27 (+ index redirect) | ~150 |
| manager-app | 36 (+ index, settings redirects) | ~300 |
| web (frontend/app) | 44 (41 protected, 3 public) | ~350 |

## Role gates
- Mobile admission (`constants/app-config.ts` ALLOWED_ROLES): worker-app admits worker, manager, admin, RM. checker-app admits checker, manager, admin, RM. manager-app admits manager, RM, admin; anyone else goes to /wrong-app.
- Tabs: worker = Home, Rooms, Schedule, Attendance, Profile. checker = Home, Schedule, Attendance, History, Profile. manager = Home, Calendar, Team, More, Profile.
- RM on mobile: no RM-specific logic in worker or checker. In manager-app, RM gets team create (manager role only), org chart, hotel groups, reports/analytics.
- Web sidebar (`components/layout/SidebarNav.tsx`): Users, Housekeeping, Analytics for admin+manager+RM. Hotels, Hotel groups, Payslips, Review Queue for manager+RM+admin. Archive admin only. History checker+admin. Rooms worker only.
- Web page gates: hotel create/edit admin only (HotelWriteGate). Hotel groups new/edit admin. Org chart admin+RM. User role edit admin+RM. Deactivate: admin, or manager/RM for PENDING users only.
- **Lead to verify:** `requests/broadcasts/new` compares `role === "CHECKER"` (uppercase), which never matches the lowercase roles in the auth store.

## Worker app (mobile/worker-app/src/app)
- /(auth)/login: email, password, Sign in, forgot password (requestPasswordReset; **sends email, don't exercise**)
- /(app) home: shift and job cards → /shift/:id, /job/:id, marketplace, shifts
- /(app)/shifts, calendar (markAbsence, deleteAbsence), attendance, rooms, marketplace, notifications (markRead, mark all), leaderboard, profile
- /shift/[id]: check in/out, open maps, rooms
- /job/[id], /offer/[id]: acceptBroadcast
- /room/[id]: Start, Finish, Cancel, Do not disturb
- /check/[id], /rework/[id], /consent, /documents (delete), /hr (requestPayslip), /settings, /profile-details, /onboarding (submitForReview), /assistant, /notification/[id]

## Checker app (mobile/checker-app/src/app)
- login, home, shifts, attendance, calendar, history, jobs, leaderboard, notifications, profile
- /inspection/board, select-room, select-worker, room/[roomDayId]: check boxes, Complete/Rework (recordBoardInspection)
- /rating/[id] (recordInspection), /verification/[id] (assign rework)
- /attendance/[id], /shift/[id], /job/[id], /offer/[id], /notification/[id], /consent, /documents, /hr, /settings, /onboarding, /assistant

## Manager app (mobile/manager-app/src/app)
- login; home, calendar, team, attendance, more, profile
- /reports: exportTeam (POST /reports/export), exportMine
- /requests, /request/[id], /requests/new, /requests/new-broadcast
- /assignments, /assignment/[id]: reassign, cancel, logRoomsCompleted
- /review-queue: approve, reject, assign
- /team/new (**creates a user and sends email, don't exercise**), /team/[id], /team/contract
- /hotels, /hotel/[id], /hotel-groups, /admin/* (admin only)
- /housekeeping: board, assignRooms, setRoomMinutes, setStatus, copyAssignments, setOccupancy, importRooms
- /attendance/[id], /payslips, /analytics, /leaderboard, /org-chart/[id], /documents, /notifications, /onboarding, /assistant, /wrong-app

## Web (frontend/app)
- Public: /login, /forgot-password, /reset-password
- All roles: /dashboard, /assistant, /notifications(/[id]), /profile, /settings, /leaderboard
- /users, /users/new (**sends email**), /users/[id], /users/[id]/edit
- /hotels(/new, /[id], /[id]/edit), /hotel-groups(/new, /[id], /[id]/edit, /[id]/org-chart)
- /assignments(/[id]), /assignments/calendar-entries(/new), /calendar, /attendance(/[id]), /inspections, /rooms, /housekeeping
- /requests(/new, /[id]), /requests/broadcasts(/new, /[id])
- /payslips, /analytics, /archive, /onboarding, /onboarding/review-queue
- error.tsx, not-found.tsx
