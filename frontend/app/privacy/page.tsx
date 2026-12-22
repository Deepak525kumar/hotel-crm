import type { Metadata } from "next";

/**
 * Public privacy policy (A2, owner D1, text approved 2026-12-23).
 *
 * Public on purpose: it lives outside `(protected)`, so App Review, the store
 * listings and the apps' Settings → Privacy row can open it without signing
 * in. Apple's 5.1.1(i) wants a privacy-policy link that works for anyone.
 *
 * Static legal text, not i18n keys: German is binding (D20) and English is
 * shown underneath. The employee notice in the apps (backend
 * modules/consent/notice-v2) is the full text; this page summarises it, and
 * the two must say the same things. In particular, account deletion is a
 * soft-delete (D21), so this page never promises that data is erased (owner,
 * 2026-12-23, Q3).
 */
export const metadata: Metadata = {
  title: "Datenschutzerklärung / Privacy policy – FHM Hotelservice GmbH",
  robots: { index: true, follow: true },
};

type Block = { heading: string; paragraphs: string[]; bullets?: string[] };

const CONTROLLER = [
  "FHM Hotelservice GmbH",
  "Berner Str. 38, 60437 Frankfurt am Main",
  "Telefon / Phone: +49 160 97044182",
  "E-Mail: info@deepcleaninghub.com",
];

const DE: Block[] = [
  {
    heading: "1. Verantwortlicher",
    paragraphs: [
      "Verantwortlich für die Verarbeitung Ihrer personenbezogenen Daten ist die FHM Hotelservice GmbH, vertreten durch die Geschäftsführerin Frau Snezhana Todorova. Für alle Fragen zum Datenschutz erreichen Sie uns unter den folgenden Kontaktdaten:",
    ],
    bullets: CONTROLLER,
  },
  {
    heading: "2. Wer unsere Apps nutzt",
    paragraphs: [
      "Die Apps FHM Worker, FHM Checker und FHM Manager sind ausschließlich für Beschäftigte der FHM Hotelservice GmbH bestimmt. Konten werden vom Arbeitgeber angelegt; eine Registrierung in der App gibt es nicht. Für die Verarbeitung im Beschäftigungsverhältnis gilt die Datenschutzinformation, die in der App angezeigt wird und bestätigt werden muss. Diese Seite fasst sie zusammen.",
    ],
  },
  {
    heading: "3. Welche Daten die Apps verarbeiten",
    paragraphs: ["Neben den Daten zum Beschäftigungsverhältnis (Einsatzplanung, Zeiterfassung, Zimmer- und Qualitätsdokumentation, Lohnabrechnung):"],
    bullets: [
      "Standort nur beim Ein- und Ausstempeln und nur, wenn das Hotel eine Standortprüfung verlangt. Kein Standort im Hintergrund.",
      "Fotos und Dokumente, die Sie selbst aufnehmen oder auswählen.",
      "Der Assistent „Orla“: Ihre Nachricht und die für die Antwort nötigen Daten werden an ein KI-Sprachmodell bei Amazon Web Services in Frankfurt am Main übermittelt und nicht zum Training verwendet.",
      "Diktat nur, wenn Sie auf das Mikrofon tippen; die Sprache kann von Apple in Text umgewandelt werden.",
      "Mitteilungen zu Schichten und Aufgaben über die Mitteilungsdienste von Apple und Google.",
    ],
  },
  {
    heading: "4. Diese Website",
    paragraphs: [
      "Beim Aufruf dieser Website werden Server-Logdaten (IP-Adresse, Zeitpunkt, aufgerufene Seite) zur Sicherheit des Betriebs verarbeitet (Art. 6 Abs. 1 lit. f DSGVO). Nach dem Anmelden wird ein technisch notwendiges Anmelde-Cookie gesetzt. Es gibt kein Tracking und keine Werbe- oder Analyse-Cookies.",
    ],
  },
  {
    heading: "5. Hosting und Übermittlung in Drittländer",
    paragraphs: [
      "Die App-Server und die Datenbank betreibt Amazon Web Services in Frankfurt am Main (EU). Die Website wird über Vercel ausgeliefert; dabei können Server außerhalb der EU beteiligt sein. Die Mitteilungsdienste von Apple und Google und, nur beim Diktieren, die Spracherkennung von Apple können Daten in den USA verarbeiten. Diese Übermittlungen erfolgen auf Grundlage des Angemessenheitsbeschlusses der EU-Kommission zum EU-U.S. Data Privacy Framework (Art. 45 DSGVO).",
    ],
  },
  {
    heading: "6. Konto schließen",
    paragraphs: [
      "Sie können die Schließung Ihres Kontos in der App unter Einstellungen → Konto löschen beantragen oder per E-Mail an info@deepcleaninghub.com. Ihr Konto wird sofort deaktiviert und nach Bestätigung durch Ihre Führungskraft geschlossen. Ihre Daten werden dadurch nicht sofort gelöscht, sondern nach den Aufbewahrungsregeln der Datenschutzinformation aufbewahrt, insbesondere den gesetzlichen Fristen von 6 bzw. 10 Jahren (§ 257 HGB, § 147 AO).",
    ],
  },
  {
    heading: "7. Ihre Rechte",
    paragraphs: [
      "Sie haben das Recht auf Auskunft, Berichtigung, Löschung (soweit keine Aufbewahrungspflicht entgegensteht), Einschränkung der Verarbeitung, Datenübertragbarkeit und Widerspruch (Art. 15 bis 21 DSGVO) sowie das Recht, eine Einwilligung jederzeit mit Wirkung für die Zukunft zu widerrufen. Sie können sich bei einer Aufsichtsbehörde beschweren (Art. 77 DSGVO). Zuständig ist der Hessische Beauftragte für Datenschutz und Informationsfreiheit (HBDI), Postfach 3163, 65021 Wiesbaden, poststelle@datenschutz.hessen.de.",
    ],
  },
];

const EN: Block[] = [
  {
    heading: "1. Controller",
    paragraphs: [
      "The controller for the processing of your personal data is FHM Hotelservice GmbH, represented by its managing director Ms Snezhana Todorova. For any question about data protection, contact us at:",
    ],
    bullets: CONTROLLER,
  },
  {
    heading: "2. Who uses our apps",
    paragraphs: [
      "The apps FHM Worker, FHM Checker and FHM Manager are only for employees of FHM Hotelservice GmbH. Accounts are created by the employer; there is no sign-up in the app. Processing in the employment relationship is governed by the privacy notice shown in the app, which must be accepted. This page summarises it.",
    ],
  },
  {
    heading: "3. What the apps process",
    paragraphs: ["Besides employment data (scheduling, time recording, room and quality records, payroll):"],
    bullets: [
      "Location only when you check in or out, and only if the hotel requires a location check. No background location.",
      "Photos and documents you take or choose yourself.",
      "The assistant “Orla”: your message and the data needed to answer it are sent to an AI language model at Amazon Web Services in Frankfurt am Main and are not used for training.",
      "Dictation only when you tap the microphone; Apple may convert the speech to text.",
      "Notifications about shifts and tasks through Apple’s and Google’s notification services.",
    ],
  },
  {
    heading: "4. This website",
    paragraphs: [
      "When you visit this website, server log data (IP address, time, page requested) is processed to keep the service secure (Art. 6(1)(f) GDPR). After you sign in, a technically necessary sign-in cookie is set. There is no tracking and there are no advertising or analytics cookies.",
    ],
  },
  {
    heading: "5. Hosting and transfers outside the EU",
    paragraphs: [
      "The app servers and the database run at Amazon Web Services in Frankfurt am Main (EU). The website is delivered through Vercel, which may involve servers outside the EU. Apple’s and Google’s notification services and, only when you dictate, Apple’s speech recognition may process data in the USA. These transfers rely on the European Commission’s adequacy decision for the EU-U.S. Data Privacy Framework (Art. 45 GDPR).",
    ],
  },
  {
    heading: "6. Closing your account",
    paragraphs: [
      "You can ask for your account to be closed in the app under Settings → Delete account, or by email to info@deepcleaninghub.com. Your account is deactivated at once and closed when your manager confirms. This does not delete your data immediately: it is kept under the retention rules of the privacy notice, in particular the statutory periods of 6 or 10 years (§ 257 HGB, § 147 AO).",
    ],
  },
  {
    heading: "7. Your rights",
    paragraphs: [
      "You have the right of access, rectification, erasure (unless a retention duty applies), restriction of processing, data portability and objection (Art. 15 to 21 GDPR), and the right to withdraw consent at any time with effect for the future. You may complain to a supervisory authority (Art. 77 GDPR). The competent authority is the Hessian Commissioner for Data Protection and Freedom of Information (HBDI), Postfach 3163, 65021 Wiesbaden, poststelle@datenschutz.hessen.de.",
    ],
  },
];

function Section({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((b) => (
        <section key={b.heading} className="mt-6">
          <h3 className="text-base font-semibold">{b.heading}</h3>
          {b.paragraphs.map((p) => (
            <p key={p.slice(0, 40)} className="mt-2 leading-relaxed">
              {p}
            </p>
          ))}
          {b.bullets ? (
            <ul className="mt-2 list-disc space-y-1 ps-6 leading-relaxed">
              {b.bullets.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ))}
    </>
  );
}

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-10 text-sm text-gray-900 dark:text-gray-100">
      <nav className="text-xs text-gray-500">
        <a href="#de" className="underline">
          Deutsch
        </a>
        {" · "}
        <a href="#en" className="underline">
          English
        </a>
      </nav>

      <article id="de" lang="de" className="mt-6">
        <h1 className="text-2xl font-bold">Datenschutzerklärung</h1>
        <p className="mt-1 text-gray-500">FHM Hotelservice GmbH · Stand: Dezember 2026</p>
        <Section blocks={DE} />
      </article>

      <hr className="my-10 border-gray-200 dark:border-gray-700" />

      <article id="en" lang="en">
        <h2 className="text-2xl font-bold">Privacy policy</h2>
        <p className="mt-1 text-gray-500">FHM Hotelservice GmbH · As of December 2026</p>
        <p className="mt-2 italic text-gray-500">This is a translation. Only the German version is legally binding.</p>
        <Section blocks={EN} />
      </article>
    </main>
  );
}
