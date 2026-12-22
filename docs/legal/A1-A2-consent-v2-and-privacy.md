# Consent notice v2 (A1) and public privacy page (A2)

**Status:** APPROVED by the owner on 2026-12-23 (answers below); implemented
the same day. The shipped text is the code, not this file:
`backend/src/modules/consent/notice-v2/de.ts` (binding) plus en/fr/uk/ar/ur,
and `frontend/app/privacy/page.tsx`. This file is the record of how it was
decided. Plan 2 decisions: D1, D3, D20, D26.

**Owner answers (2026-12-23):**
- Q1: no data protection officer is appointed. Section 2 points to the
  contact details in section 1.
- Q2: name Apple for processing in the USA under the EU-U.S. Data Privacy
  Framework. Implementation note: Google (Firebase Cloud Messaging) is named
  next to Apple for Android push, because a statement naming Apple alone is
  untrue for Android phones.
- Q3: truthful soft-delete text. Closing an account in the app deactivates
  it and the manager closes it. The data is NOT deleted immediately and is
  kept under the retention rules (section 9). No text may promise erasure.
- Q4: "FHM Hotelservice GmbH" is correct; the website has no analytics.

**Still open for the owner (not blocking):**
- Transactional email goes through Resend, a US provider. It is not named in
  sections 7 and 8. Confirm Resend's data region, then decide whether the
  notice needs a v3.
- Section 2: § 38 BDSG requires a DPO once 20 or more people regularly
  process personal data by automated means. The owner answered "no DPO";
  revisit if headcount in the office grows.

**Numbering:** the app section that this draft called "4a" ships as
section 5, so sections 5 to 13 below are 6 to 14 in the shipped text.

---

**What the owner approves:** the German text below, word for word. After
approval I translate it into en, fr, uk, ar and ur, and every translation
carries the line "Only the German version is legally binding."

**What changes from v1** (`backend/src/modules/consent/service.ts`,
"Stand: Juni 2026"):

1. **Structure.** The notice now has a title, a one-paragraph summary and
   thirteen collapsible sections, instead of one long block. The new
   consent screen in each app renders that shape.
2. **No brackets.** Section 2 of v1 shipped the placeholder
   "[Name / Funktion], [Anschrift], E-Mail: [datenschutz@…]" to every user
   (finding F-001). v2 replaces it. See owner question Q1.
3. **A new section 4a, "Verarbeitung in den Apps".** It covers location at
   check-in, photos, the Orla assistant, push notifications, dictation and
   in-app account deletion. v1 does not mention the apps at all, and App
   Review 2.3.1 / 5.1.1 checks that every feature is disclosed.
4. **Section 7, transfers to third countries.** v1 says a transfer "is not
   planned as a rule". In practice Apple Push Notification service and,
   when a user dictates, Apple's speech recognition may process data in
   the USA. v2 says so, and names the safeguard (EU–US Data Privacy
   Framework). See owner question Q2.
5. **Section 9, your rights.** v2 adds that deletion can be started from
   inside the app (A3).
6. The version becomes **v2**, so every user must accept again once (the
   accepted design, RULE-CONSENT-02). v1 stays in the code for rollback.

## Owner questions (answer before approval)

- **Q1, data protection officer.** Has a DPO been appointed (mandatory under
  § 38 BDSG from 20 people who regularly process personal data by
  automated means)?
  - If yes: their name or function, address and e-mail.
  - If no: v2 uses the alternative wording in section 2, which points to
    the contact details in section 1 and contains no brackets.
- **Q2, the Apple services.** May the notice name Apple (push, speech) as a
  recipient in the USA under the EU–US Data Privacy Framework? This is
  accurate today. The alternative is to turn off server-side dictation.
- **Q3, retention after deletion.** The text says payroll and contract
  records are kept for the statutory periods (6 or 10 years, § 257 HGB,
  § 147 AO) and everything else is deleted when employment ends. That
  matches D21 (soft delete). Confirm.
- **Q4, company name.** The legal entity is "FHM Hotelservice GmbH" (v1),
  and the product name is "FHM Hotel Services" (D26). The notice uses the
  legal entity. Confirm.

---

## A1: consent notice v2, German (binding)

**Titel:** Datenschutzinformation für Beschäftigte – FHM Hotelservice GmbH

**Zusammenfassung:** Wir verarbeiten Ihre Daten, um Ihr
Beschäftigungsverhältnis durchzuführen: Einsatzplanung, Zeiterfassung,
Zimmer- und Qualitätsdokumentation, Lohnabrechnung. Rechtsgrundlage ist vor
allem § 26 BDSG. Ihre Daten liegen auf Servern in Frankfurt (EU). Sie können
jederzeit Auskunft, Berichtigung und Löschung verlangen – die Löschung Ihres
Kontos können Sie direkt in der App beantragen. Unterlagen, die wir
gesetzlich aufbewahren müssen, bewahren wir bis zum Ablauf der Frist auf.
Die einzelnen Abschnitte unten erklären alles im Detail.

**1. Verantwortlicher**
FHM Hotelservice GmbH, Berner Str. 38, 60437 Frankfurt am Main. Vertreten
durch die Geschäftsführerin Frau Snezhana Todorova. Telefon +49 160 97044182,
E-Mail info@deepcleaninghub.com.

**2. Ansprechpartner für den Datenschutz**
*(Version, falls kein DPO bestellt ist; Q1)* Für alle Fragen zum Datenschutz
und zur Ausübung Ihrer Rechte erreichen Sie uns unter den Kontaktdaten in
Abschnitt 1.
*(Version mit DPO: „Unseren Datenschutzbeauftragten erreichen Sie unter …"
– wird mit den Angaben aus Q1 gefüllt.)*

**3. Zwecke und Rechtsgrundlagen** — unchanged from v1, section 3 (six
bullets: employment § 26 Abs. 1 BDSG / Art. 6 Abs. 1 lit. b; payroll lit. c;
legal duties lit. c; legitimate interests lit. f; special categories § 26
Abs. 3 BDSG / Art. 9 Abs. 2 lit. b; consent § 26 Abs. 2 BDSG / Art. 6 Abs. 1
lit. a).

**4. Kategorien der Daten** — unchanged from v1, section 4.

**4a. Verarbeitung in den Apps (neu)**
• *Standort:* Nur beim Ein- und Ausstempeln, und nur wenn das Hotel eine
Standortprüfung verlangt, um zu bestätigen, dass Sie vor Ort sind. Kein
Standort im Hintergrund, keine Bewegungsprofile.
• *Fotos und Dokumente:* Fotos, die Sie selbst aufnehmen oder auswählen –
von Dokumenten (z. B. Ausweis, Vertrag) oder von Zimmern bei Nacharbeit und
Kontrolle.
• *Assistent „Orla":* Wenn Sie Orla nutzen, werden Ihre Nachricht und die zur
Antwort nötigen Daten an ein KI-Sprachmodell bei Amazon Web Services in
Frankfurt (eu-central-1) übermittelt. Die Daten werden nicht zum Training
verwendet. Orla ändert nichts ohne Ihre Bestätigung, außer kleinen,
rückgängig machbaren Einträgen, die ein Knopf in der App genauso ausführen
würde.
• *Diktat:* Nur wenn Sie auf das Mikrofon tippen. Die Sprache kann von Apple
in Text umgewandelt werden (siehe Abschnitt 7).
• *Mitteilungen:* Für Schicht- und Aufgabenhinweise über den Push-Dienst
von Apple bzw. Google.
• *Kontolöschung:* In den Einstellungen können Sie die Löschung Ihres Kontos
beantragen. Ihr Konto wird sofort deaktiviert, und Ihre Führungskraft
schließt die Löschung ab.

**5. Herkunft der Daten** — unchanged from v1.

**6. Empfänger** — v1, plus one bullet: „Amazon Web Services EMEA SARL
(Hosting und KI-Assistent, Rechenzentrum Frankfurt) als Auftragsverarbeiter
nach Art. 28 DSGVO".

**7. Übermittlung an Drittländer (geändert)**
Ihre Daten werden in der EU gespeichert. Zwei Dienste können Daten in den
USA verarbeiten: der Push-Dienst von Apple (Apple Push Notification service)
und, nur wenn Sie diktieren, die Spracherkennung von Apple. Die Übermittlung
erfolgt auf Grundlage des Angemessenheitsbeschlusses der EU-Kommission zum
EU-U.S. Data Privacy Framework (Art. 45 DSGVO). Andere Übermittlungen in
Drittländer finden nicht statt. *(Q2)*

**8. Speicherdauer** — v1, plus one sentence: „Wenn Sie Ihr Konto löschen
lassen, löschen wir Ihre Daten, soweit keine gesetzliche
Aufbewahrungspflicht besteht; Lohn- und Vertragsunterlagen bewahren wir bis
zum Ablauf der Frist auf." *(Q3)*

**9. Ihre Rechte** — v1, with this added to the deletion bullet: „– die
Löschung Ihres Kontos können Sie auch direkt in der App unter Einstellungen
beantragen".

**10.–13.** Unchanged from v1 (withdrawal of consent, the right to complain
to the HBDI, the obligation to provide data, no automated decisions).

**Schlusszeile:** FHM Hotelservice GmbH · Frankfurt am Main · Stand:
Dezember 2026 · Version 2. In allen Übersetzungen ergänzt: „Rechtsverbindlich
ist allein die deutsche Fassung."

---

## A2: public privacy page `https://deepcleaninghub.de/privacy` (DE and EN)

This is a public page that needs no sign-in, so App Review and the store
listing can link to it. It is shorter than the employee notice, because it
also serves people who only visit the site.

**Datenschutzerklärung** (DE, binding; EN translation shown alongside)

1. **Verantwortlicher:** as in A1 §1.
2. **Wer unsere Apps nutzt:** Die Apps FHM Worker, FHM Checker und FHM
   Manager sind ausschließlich für Beschäftigte und Auftraggeber der FHM
   Hotelservice GmbH. Konten werden vom Arbeitgeber angelegt. Für die
   Verarbeitung im Beschäftigungsverhältnis gilt die
   Datenschutzinformation, die in der App angezeigt und bestätigt wird
   (A1). Diese Seite fasst sie zusammen.
3. **Welche Daten die Apps verarbeiten:** A1 §4a in short form: location at
   check-in only, your own photos and documents, Orla (AWS Frankfurt, no
   training), dictation (Apple), push notifications.
4. **Diese Website:** Server-Logdateien (IP-Adresse, Zeitpunkt, aufgerufene
   Seite) zur Sicherheit, Speicherdauer 14 Tage, Art. 6 Abs. 1 lit. f DSGVO.
   Ein technisch notwendiges Anmelde-Cookie nur nach dem Einloggen. Kein
   Tracking, keine Werbe- oder Analyse-Cookies. *(Owner: confirm that there
   is no analytics on the Vercel site. I found none in the repo.)*
5. **Hosting:** Amazon Web Services (Frankfurt) for the app servers and the
   database; Vercel for the website. Vercel's edge network may serve the
   page from outside the EU, under the EU–US Data Privacy Framework.
   *(Owner: confirm the Vercel region.)*
6. **Kontolöschung:** Löschung in der App unter Einstellungen → Konto
   löschen, oder per E-Mail an info@deepcleaninghub.com. Gesetzlich
   aufzubewahrende Unterlagen bleiben bis Fristablauf.
7. **Ihre Rechte und Beschwerde:** A1 §§ 9–11 (rights, withdrawal, the HBDI).
8. **Stand:** Dezember 2026.

---

## After approval (implementation, already planned)

- **Backend:** `CURRENT_NOTICE_VERSION = 'v2'`, served as
  `{version, title, summary, sections[]}` in six languages. v1 stays for
  rollback. Tests: no "[" in any served notice, EN gets EN, v2 required
  after the bump.
- **Apps:** the redesigned consent screen (heading, summary, collapsible
  sections, sticky Accept/Decline, RTL), and a "Privacy" row in Settings
  that opens `/privacy`.
- **Web:** `frontend/app/privacy/page.tsx`, public, outside `(protected)`.
- **Rollback:** set the version back to `v1`; the public page can stay.
