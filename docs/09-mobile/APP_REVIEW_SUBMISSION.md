# App Review: what to send Apple with each submission

Companion to [`APP_STORE_DISTRIBUTION.md`](APP_STORE_DISTRIBUTION.md), which
covers *how* the apps reach the App Store. This document covers *what App
Review needs to know*. Without it, a submission comes back unreviewed.

## Why this exists

On 2026-12-08 both first submissions came back with **Guideline 2.1 –
Information Needed – New App Submission**:

- **FHM Manager** 1.0.0 (1);
- **FHM Worker** 1.0.0 (3).

This is not a crash or a policy finding. Apple did not get far enough to judge
the apps. The submissions gave a reviewer:

- **no credentials.** All three apps are login-only and accounts are made by
  the employer, so there is no way in;
- **no explanation** of who the apps are for. To a reviewer, an app that only
  serves one company's staff looks like a 3.2 (Business) problem;
- **no disclosure of Orla**, the AI assistant, or of the services it calls.
  This app family has already had one rejection under 2.3.1(a) — see
  `CLAUDE.md` on the Zelle rename. An AI feature the listing does not describe
  repeats that pattern.

Apple asked for a screen recording, the app's purpose, setup and credentials,
external services including AI, regional differences, regulated-industry
status and IAP. Answer **both** in the reply to the rejection **and** in
*App Review Information → Notes*, so the next submission carries the answers
from the start. The Notes field is limited to 4,000 characters. Each block
below fits, with room for the credentials.

**Never put demo passwords in this file.** The repository is public. They
belong only in App Store Connect's sign-in fields and Notes.

## 1. The demo tenant: what a reviewer logs into

A reviewer must not see production staff, and must be able to do the core
action of each app at whatever hour they test. Most reviewers work on US
Pacific time; production hotels are on Berlin time.

Isolation comes from the hotel group. Every non-admin surface scopes to the
actor's hotel group: managers and RMs via `resolveNonAdminScopeFilter`, and
leaderboard and analytics via `resolveScopedFilter`. A separate demo group
therefore shows only demo people.

**Never give App Review an admin account.** Admin is the one role that is
unscoped.

Build it through the **web app as an admin**, so every row is written by the
same code path as a real customer's data. Do not insert rows by hand.

### Hotel group and hotel

1. Create a hotel group named **`Demo Hotels (App Review)`**.
2. Create a hotel named **`Demo Seaside Hotel`** in that group. Set:
   *(As built on 2026-12-16 the production demo is the existing hotel **`test hotel`** in **`test group`**, set up through the same paths. The demo logins are kept outside the repository.)*
   - **Timezone: `America/Los_Angeles`.** Calendar-plan shifts are checked
     against "today" in the hotel's own timezone
     (`attendance/service.ts`, `todayInCalendarTimezone(hotel.timezone)`). A
     Berlin-time hotel would show a Cupertino reviewer tomorrow's or
     yesterday's shift and refuse the check-in.
   - **Latitude and longitude left empty.** A hotel without coordinates has
     no geofence (`geoService.isGeofenceConfigured`). A geofenced demo hotel
     refuses every check-in from Apple Park with *"Check-in denied: outside
     the hotel geofence"*.
   - A fictional address, for example `1 Demo Way, San Jose, CA`.

### Accounts

Create one account per role in the demo group: Worker, Checker, Manager of
`Demo Seaside Hotel`, and Regional Manager of the group. Rules:

- **Use mailboxes you control.** `POST /users` sends a welcome email that
  contains the password (`users/service.ts`, the `ACCOUNT_CREATED` enqueue).
  Four accounts means four real sends through Resend. Do not use
  `example.com`: those sends bounce and damage the sender reputation.
- **Use a long random password for each account, and never rotate it.** Apple
  reuses these credentials for every future submission and update. If one
  stops working, the next release is rejected under 2.1 again.
- Give each person an obviously fake name, for example `Alex Demo (Worker)`.

### Data so every screen has something on it

- **Calendar plan.** Place the demo worker and the demo checker at the demo
  hotel for **every day of the next 8 weeks**. Calendar placements carry no
  start time, so check-in is allowed at any hour of that day
  (`resolveScheduledStart` returns `null`, and the check-in falls through to
  the calendar branch).
- **Top up the placements before every submission.** When they run out, the
  worker app is empty again.
- **Job requests.** Raise one open job request at the demo hotel so the
  worker's job-offer list is not empty. Leave one unanswered so the
  manager's Action-required band shows something.
- **History.** Check the demo worker in and out once. A completed shift
  gives the checker something to inspect and gives the manager's attendance
  and analytics screens data. (Attendance verification was removed
  2026-12-17; there is nothing to verify.)

### Check the tenant before submitting

Sign in to each app with each credential on a physical device:

- the worker home shows today's shift, and **Check in** succeeds with
  location permission denied;
- the checker and manager lists show only `Demo …` people and the one demo
  hotel;
- Orla answers "What is my shift today?".

## 2. Reply to the rejection and Notes, per app

**Before pasting, confirm the model names against the running host.** They
were taken from the last recorded live run
(`docs/10-testing/e2e/runs/2026-09-15-zelle-live-end-to-end.md`: mantle,
`qwen.qwen3-235b-a22b-2507`, `eu-central-1`) and from the `CHATBOT_MANTLE_*`
defaults in `backend/src/config/env.ts`. The EC2 `.env` can override both. Run
`grep '^CHATBOT_' backend/.env` on the host. If it names another model, change
the sentence. An AI disclosure that names the wrong vendor is the kind of
inaccuracy that 2.3.1 exists to catch. The 2026-12-08 draft of this file
named Anthropic Claude, which is the default of the unused `bedrock` provider,
not of `mantle`.

Paste the block into **both** the Resolution Center reply and
*App Review Information → Notes*. Put the credentials in the
*Sign-in required* fields as well as in the Notes.

### FHM Worker (`com.fhmhotelservices.workerapp`)

```text
PURPOSE AND AUDIENCE
FHM Worker is an internal workforce app for housekeeping staff employed by FHM Hotel Services, a contract cleaning company in Germany. Staff use it during their shift to see where they are scheduled, check in and out, see the rooms their manager assigned to them with the ideal cleaning time for each, start and finish rooms, see the time they have earned for the rooms they finished, accept extra shifts their employer offers, read inspection results, request payslips and leave, and upload employment documents. It is not for the general public.

DISTRIBUTION
Because the app serves one company's employees, we are requesting Unlisted App Distribution and will file the request form after this submission.

ACCOUNTS AND SIGN-IN
There is no sign-up in the app. The employer creates each account and gives the employee their login. For that reason there is no in-app registration.

DATA-PROTECTION NOTICE
After signing in, the user sees the employer's data-protection notice for employees, which German employment law requires, and taps Grant to continue. It is shown once a day, in the device language, with German as the binding version. Decline keeps the app closed and offers Sign Out. The same information is public at https://deepcleaninghub.de/privacy, linked from Settings → Privacy policy. The app asks for notification permission only after this step.

ACCOUNT DELETION
The user can delete their account in the app: Settings → Delete account → confirm. The account is deactivated and the user signed out at once, and can no longer sign in. A deletion request goes to their manager, who completes it from the Deletion requests screen; the account's data is then handled under the employer's GDPR retention policy.

Demo account (role: Worker), in a demo company with fictional data only:
Email: <WORKER_DEMO_EMAIL>
Password: <WORKER_DEMO_PASSWORD>
A shift is scheduled at the demo hotel ("test hotel", Pacific time) for every day, so Home → today's shift → Check in works at any hour. Rooms → start and finish any room assigned to the demo worker. Location permission is optional. The demo hotel has no location check.

EXTERNAL SERVICES
- Our own backend API, hosted on Amazon Web Services (EC2, RDS, S3) in the Frankfurt region (eu-central-1).
- Orla, an AI assistant (Assistant screen). It answers questions about the user's own shifts, contract and payslips, and can carry out the same actions as the app's buttons. Before checking in or out, accepting a shift or changing the calendar, it shows the change and waits for the user to tap Confirm. Small, reversible entries, such as logging a cleaned room, are applied directly, exactly as the matching button would. It runs on a large language model hosted by Amazon Web Services on Amazon Bedrock in eu-central-1 (currently Qwen3, an open-weight model, with OpenAI's open-weight gpt-oss model as a fallback on the same AWS service). Requests go only to AWS, never to the model developers, and AWS does not use them to train models. Only the user's message and the data needed to answer it are sent, and the server re-checks the user's permissions for every action.
- Apple's Speech framework, only if the user taps the microphone to dictate a message to Orla.
- Apple Push Notification service for shift notifications.
- Expo (EAS Update) to deliver JavaScript bug-fix updates under Guideline 2.5.2.
No advertising, analytics or tracking SDKs are included.

USER CONTENT
Photos and documents the employee uploads are visible only to the employee and their employer's managers. There is no public or social content.

REGIONS AND LANGUAGES
Used in Germany. The app follows the device language (English, German, French, Ukrainian, Urdu, Arabic). Features are the same in all regions.

REGULATED INDUSTRY
Not applicable. The app does not provide medical, financial, legal, gambling or other regulated services. Pay is processed by the employer outside the app. The app only lets an employee request a payslip.

IN-APP PURCHASES
None. The app is free, with no paid content or subscriptions.

SCREEN RECORDING
A recording made on a physical iPhone, starting at launch and covering sign-in, check-in and check-out, logging rooms, accepting a job offer, the assistant, documents and sign-out, is attached / available at: <RECORDING_LINK>
```

### FHM Manager (`com.fhmhotelservices.managerapp`)

```text
PURPOSE AND AUDIENCE
FHM Manager is an internal app for hotel managers, regional managers and administrators at FHM Hotel Services, a contract cleaning company in Germany. They use it to plan which housekeepers work at which hotel each day, assign rooms to each housekeeper with an ideal cleaning time per room, see each person's earned time next to their clock time, raise job requests when a shift is short-staffed, see who checked in and out, review cleaning-quality inspections, manage their team and hotels, approve payslip requests, and see performance analytics. It is not for the general public.

DISTRIBUTION
Because the app serves one company's employees, we are requesting Unlisted App Distribution and will file the request form after this submission.

ACCOUNTS AND SIGN-IN
There is no sign-up in the app. The company creates each manager's account. A manager can create accounts for their own staff (from the Team screen); this is employer provisioning, not consumer registration. For that reason there is no in-app registration.

DATA-PROTECTION NOTICE
After signing in, the user sees the employer's data-protection notice for employees, which German employment law requires, and taps Grant to continue. It is shown once a day, in the device language, with German as the binding version. Decline keeps the app closed and offers Sign Out. The same information is public at https://deepcleaninghub.de/privacy, linked from Profile → Privacy policy. The app asks for notification permission only after this step.

ACCOUNT DELETION
The user can delete their account in the app: Profile → Delete account → confirm. The account is deactivated and the user signed out at once, and can no longer sign in. A deletion request goes to their regional manager, who completes it from the Deletion requests screen; the account's data is then handled under the employer's GDPR retention policy. Managers and regional managers also complete their own staff's requests in this app (More → Deletion requests).

Demo account (role: Manager), in a demo company with fictional data only:
Email: <MANAGER_DEMO_EMAIL>
Password: <MANAGER_DEMO_PASSWORD>
Optional second account (role: Regional Manager, sees every hotel in the demo group):
Email: <RM_DEMO_EMAIL>
Password: <RM_DEMO_PASSWORD>
Worker and checker accounts are refused by this app by design. They have their own apps.

EXTERNAL SERVICES
- Our own backend API, hosted on Amazon Web Services (EC2, RDS, S3) in the Frankfurt region (eu-central-1).
- Orla, an AI assistant (Assistant screen). It answers questions about the manager's own hotels and team, and can prepare actions such as placing staff on the calendar plan or raising a job request. Changes to staff, shifts or attendance are shown to the manager and applied only after they tap Confirm. It runs on a large language model hosted by Amazon Web Services on Amazon Bedrock in eu-central-1 (currently Qwen3, an open-weight model, with OpenAI's open-weight gpt-oss model as a fallback on the same AWS service). Requests go only to AWS, never to the model developers, and AWS does not use them to train models. Only the user's message and the data needed to answer it are sent, and the server re-checks the user's permissions for every action.
- Apple's Speech framework, only if the user taps the microphone to dictate to Orla.
- Apple Push Notification service.
- Expo (EAS Update) to deliver JavaScript bug-fix updates under Guideline 2.5.2.
No advertising, analytics or tracking SDKs are included.

USER CONTENT
Photos and documents are visible only inside the employer's organisation. There is no public or social content.

REGIONS AND LANGUAGES
Used in Germany. The app follows the device language (English, German, French, Ukrainian, Urdu, Arabic). Features are the same in all regions.

REGULATED INDUSTRY
Not applicable. No medical, financial, legal, gambling or other regulated services. Payroll is run by the employer outside the app.

IN-APP PURCHASES
None. The app is free, with no paid content or subscriptions.

SCREEN RECORDING
A recording made on a physical iPhone, starting at launch and covering sign-in, the dashboard, the calendar plan, raising a job request, attendance, the team, the assistant and sign-out, is attached / available at: <RECORDING_LINK>
```

### FHM Checker (`com.fhmhotelservices.checkerapp`)

This app was not in the rejection. Submit it with this block from the start.

```text
PURPOSE AND AUDIENCE
FHM Checker is an internal app for quality inspectors employed by FHM Hotel Services, a contract cleaning company in Germany. Inspectors use it during their shift to inspect rooms cleaned by housekeepers, rate the work with photos, send rooms back for rework, check in and out of their own shifts, and see their inspection history. It is not for the general public.

DISTRIBUTION
Because the app serves one company's employees, we are requesting Unlisted App Distribution and will file the request form after this submission.

ACCOUNTS AND SIGN-IN
There is no sign-up in the app. The employer creates each account. For that reason there is no in-app registration.

DATA-PROTECTION NOTICE
After signing in, the user sees the employer's data-protection notice for employees, which German employment law requires, and taps Grant to continue. It is shown once a day, in the device language, with German as the binding version. Decline keeps the app closed and offers Sign Out. The same information is public at https://deepcleaninghub.de/privacy, linked from Settings → Privacy policy. The app asks for notification permission only after this step.

ACCOUNT DELETION
The user can delete their account in the app: Settings → Delete account → confirm. The account is deactivated and the user signed out at once, and can no longer sign in. A deletion request goes to their manager, who completes it from the Deletion requests screen; the account's data is then handled under the employer's GDPR retention policy.

Demo account (role: Checker), in a demo company with fictional data only:
Email: <CHECKER_DEMO_EMAIL>
Password: <CHECKER_DEMO_PASSWORD>
A shift is scheduled at the demo hotel ("test hotel", Pacific time) for every day, so check-in works at any hour. Location permission is optional.

EXTERNAL SERVICES
- Our own backend API, hosted on Amazon Web Services (EC2, RDS, S3) in the Frankfurt region (eu-central-1).
- Orla, an AI assistant (Assistant screen). It answers questions about the inspector's own shifts and inspections. Before changing a shift or attendance it shows the change and waits for the user to tap Confirm. It runs on a large language model hosted by Amazon Web Services on Amazon Bedrock in eu-central-1 (currently Qwen3, an open-weight model, with OpenAI's open-weight gpt-oss model as a fallback on the same AWS service). Requests go only to AWS, never to the model developers, and AWS does not use them to train models. Only the user's message and the data needed to answer it are sent, and the server re-checks the user's permissions for every action.
- Apple's Speech framework, only if the user taps the microphone to dictate to Orla.
- Apple Push Notification service.
- Expo (EAS Update) to deliver JavaScript bug-fix updates under Guideline 2.5.2.
No advertising, analytics or tracking SDKs are included.

USER CONTENT
Inspection photos are visible only inside the employer's organisation. There is no public or social content.

REGIONS AND LANGUAGES
Used in Germany. The app follows the device language (English, German, French, Ukrainian, Urdu, Arabic). Features are the same in all regions.

REGULATED INDUSTRY
Not applicable.

IN-APP PURCHASES
None. The app is free, with no paid content or subscriptions.

SCREEN RECORDING
Available at: <RECORDING_LINK>
```

## 3. The screen recording

Apple's rules for the recording:

- Make it on a **physical iPhone**, not the Simulator. Use Control Centre
  → Screen Recording.
- It must start at **app launch**, from a cold start with the app
  force-quit, logged out.
- It must show sign-in. Apple's list also includes account creation,
  account deletion and paid content. There is no account creation or paid
  content, and the Notes say so. **Account deletion exists from 1.0.6**: end
  each recording on Settings (Profile in the manager app) → Delete account,
  showing the confirm dialog and then **Cancel**. Never confirm it on the demo
  account, which would deactivate the reviewer's login.

Upload it to a link Apple can open without signing in, or attach it to the
Resolution Center reply. One recording per app, 2–4 minutes, signed in as
the **demo** account, never a real one.

**Worker**

1. Launch, then sign in with the demo worker account.
2. If the data-consent screen appears, answer it.
3. Home → today's shift → **Check in**. Deny location to show that it is
   optional.
4. Rooms: log two rooms cleaned.
5. Job offers: open one and accept it.
6. Calendar, then Notifications.
7. Assistant: type "What is my shift today?". Then tap the mic, which shows
   the permission prompt, and dictate a question.
8. Profile → Documents → Settings, then **Sign out**.

**Manager**

1. Launch, then sign in with the demo manager account.
2. Dashboard: Today, Action required, and This week at a glance.
3. Tap a week cell → Calendar plan for that day → place the demo worker.
4. Raise a job request.
5. Attendance: the demo worker's check-in and check-out.
6. Team → open the demo worker. Then Hotels.
7. Assistant: "Who is working tomorrow?"
8. **Sign out**.

**Checker**

1. Launch, then sign in.
2. Jobs → start an inspection → select a room → select the worker → rate it
   and add a photo.
3. History, then Leaderboard.
4. Assistant question.
5. **Sign out**.

## 4. App Store description: disclose Orla

Guideline 2.3.1 is about features the listing does not describe, not only
about names. Each app's description must say that it contains an AI
assistant. Add this paragraph, adapted per app:

> **Orla, your AI assistant** – Ask Orla about your shifts, hotels or team in
> plain language, by typing or speaking. Orla can also do things for you, such
> as checking you in or planning the week, and asks you to confirm before it
> changes a shift. Orla is an AI and can make mistakes, so check important
> details.

Also check, per app, before submitting:

- **Screenshots (2.3.3)** show the real app signed in as the demo tenant. No
  marketing mock-ups, and no real staff names.
- **App Privacy** declares, at minimum:
  - contact info (name, email, phone);
  - user content (photos, documents, assistant messages);
  - location for worker and checker, collected only when the user taps
    Verify Location / Check in.

  All of it is linked to the user, used for app functionality, and not
  used for tracking.
- **Support URL** and **Privacy Policy URL** load without a login. The
  Privacy Policy URL is `https://deepcleaninghub.de/privacy` (public, DE and
  EN, from 2026-12-23). Every app also links to it from Settings (Profile in
  the manager app), and the web sign-in page links to it.
- **Daily data-protection notice.** Each person accepts a notice once a day
  before using the app. From 1.0.6 it opens with a short summary, then
  sections that expand, with Accept and Decline always visible, in the
  person's language (German binding). A reviewer who taps Decline can still
  accept, or tap Sign Out on the same screen.
