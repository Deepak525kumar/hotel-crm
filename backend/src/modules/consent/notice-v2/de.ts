import type { StructuredNotice } from './types.js';

/**
 * The BINDING text (owner D20). Approved by the owner on 2026-12-23 with these
 * answers to the open questions in docs/legal/A1-A2-consent-v2-and-privacy.md:
 * - Q1: no data protection officer is appointed, so section 2 points to the
 *   contact details in section 1;
 * - Q2: Apple may be named for processing in the USA under the EU-U.S. Data
 *   Privacy Framework. Google is named alongside it for Android push, because
 *   the same statement about Apple alone would be untrue for Android phones;
 * - Q3: closing an account in the app is a soft-delete (D21). The notice says
 *   the data is then kept under the retention rules in section 8, and must
 *   never promise that it is erased;
 * - Q4: the legal entity is FHM Hotelservice GmbH; the website has no analytics.
 *
 * Sections 3, 4, 5, 10, 11, 12 and 13 are v1's text unchanged. Any change here
 * is a new notice version: bump CURRENT_NOTICE_VERSION and re-translate.
 */
export const NOTICE_V2_DE: StructuredNotice = {
  title: 'Datenschutzinformation für Beschäftigte – FHM Hotelservice GmbH',
  summary:
    'Wir verarbeiten Ihre personenbezogenen Daten, um Ihr Beschäftigungsverhältnis durchzuführen: Einsatzplanung, Zeiterfassung, Zimmer- und Qualitätsdokumentation und Lohnabrechnung. Rechtsgrundlage ist vor allem § 26 BDSG. Ihre Daten werden auf Servern in Frankfurt am Main (EU) gespeichert. Sie haben das Recht auf Auskunft, Berichtigung und Löschung. Die Schließung Ihres Kontos können Sie direkt in der App beantragen; Ihre Daten bewahren wir danach nach den Regeln in Abschnitt 9 auf. Die folgenden Abschnitte erklären alles im Einzelnen.',
  sections: [
    {
      heading: '1. Verantwortlicher',
      body:
        'Verantwortlich für die Verarbeitung Ihrer personenbezogenen Daten im Sinne des Art. 4 Nr. 7 DSGVO ist:\nFHM Hotelservice GmbH\nBerner Str. 38\n60437 Frankfurt am Main\nVertreten durch die Geschäftsführerin: Frau Snezhana Todorova\nTelefon: +49 160 97044182 · E-Mail: info@deepcleaninghub.com',
    },
    {
      heading: '2. Ansprechpartner für den Datenschutz',
      body:
        'Für alle Fragen zum Datenschutz und zur Ausübung Ihrer Rechte erreichen Sie uns unter den Kontaktdaten in Abschnitt 1.',
    },
    {
      heading: '3. Zwecke der Verarbeitung und Rechtsgrundlagen',
      body:
        'Wir verarbeiten Ihre personenbezogenen Daten ausschließlich zu festgelegten, eindeutigen und legitimen Zwecken:\n• Begründung, Durchführung und Beendigung des Beschäftigungsverhältnisses (z. B. Bewerbung, Arbeitsvertrag, Einsatzplanung, Arbeitszeiterfassung, Leistungs- und Verhaltensbeurteilung) — § 26 Abs. 1 BDSG; Art. 6 Abs. 1 lit. b DSGVO\n• Lohn- und Gehaltsabrechnung sowie Erfüllung steuer- und sozialversicherungsrechtlicher Pflichten — Art. 6 Abs. 1 lit. c DSGVO; § 26 BDSG\n• Erfüllung gesetzlicher Pflichten (z. B. Nachweisgesetz, Mindestlohngesetz, Arbeitsschutz, Aufbewahrungspflichten) — Art. 6 Abs. 1 lit. c DSGVO\n• Wahrung berechtigter Interessen (z. B. IT-Sicherheit, Geltendmachung oder Abwehr von Rechtsansprüchen, Organisation des Betriebs) — Art. 6 Abs. 1 lit. f DSGVO\n• Verarbeitung besonderer Kategorien personenbezogener Daten (z. B. Gesundheitsdaten bei Arbeitsunfähigkeit, Schwerbehinderung) — § 26 Abs. 3 BDSG; Art. 9 Abs. 2 lit. b DSGVO\n• Verarbeitungen, die auf Ihrer freiwilligen Einwilligung beruhen (z. B. Mitarbeiterfotos, freiwillige Angaben) — § 26 Abs. 2 BDSG; Art. 6 Abs. 1 lit. a DSGVO',
    },
    {
      heading: '4. Kategorien der verarbeiteten personenbezogenen Daten',
      body:
        'Je nach Stand des Beschäftigungsverhältnisses verarbeiten wir insbesondere folgende Datenkategorien:\n• Stammdaten: Name, Geburtsdatum, Geburtsort, Anschrift, Staatsangehörigkeit, Familienstand, Kontaktdaten\n• Vertrags- und Abrechnungsdaten: Eintrittsdatum, Funktion/Tätigkeit, Einsatzort, Arbeitszeiten, Vergütung, Bankverbindung, Steuer-ID, Sozialversicherungsnummer, Krankenkasse, Konfession (für Kirchensteuer)\n• Qualifikations- und Leistungsdaten: Zeugnisse, Qualifikationen, Beurteilungen, Fehlzeiten\n• Aufenthalts- und Arbeitserlaubnisdaten (soweit erforderlich) sowie Ausweisdaten\n• Besondere Kategorien (Art. 9 DSGVO): Gesundheitsdaten (z. B. Arbeitsunfähigkeitsbescheinigungen), Daten zu einer Schwerbehinderung – nur soweit gesetzlich erforderlich',
    },
    {
      heading: '5. Verarbeitung in den Apps',
      body:
        '• Standort: nur beim Ein- und Ausstempeln und nur, wenn das Hotel eine Standortprüfung verlangt, um zu bestätigen, dass Sie vor Ort sind. Kein Standort im Hintergrund, keine Bewegungsprofile.\n• Fotos und Dokumente: Fotos, die Sie selbst aufnehmen oder auswählen, von Dokumenten (z. B. Ausweis, Vertrag) oder von Zimmern bei Kontrolle und Nacharbeit.\n• Assistent „Orla“: Wenn Sie Orla nutzen, werden Ihre Nachricht und die für die Antwort nötigen Daten an ein KI-Sprachmodell bei Amazon Web Services in Frankfurt am Main übermittelt. Die Daten werden nicht zum Training des Modells verwendet. Orla ändert nichts ohne Ihre Bestätigung, außer kleinen, rückgängig machbaren Einträgen, die ein Knopf in der App genauso ausführen würde.\n• Diktat: nur wenn Sie auf das Mikrofon tippen. Ihre Sprache kann dabei von Apple in Text umgewandelt werden (siehe Abschnitt 8).\n• Mitteilungen: Hinweise zu Schichten und Aufgaben werden über den Mitteilungsdienst von Apple bzw. Google zugestellt (siehe Abschnitt 8).\n• Konto schließen: In den Einstellungen der App können Sie die Schließung Ihres Kontos beantragen. Ihr Konto wird sofort deaktiviert, und Ihre Führungskraft schließt es endgültig. Ihre Daten werden danach nach Abschnitt 9 aufbewahrt.',
    },
    {
      heading: '6. Herkunft der Daten',
      body:
        'Wir verarbeiten überwiegend Daten, die wir unmittelbar von Ihnen erhalten. Soweit dies für die Durchführung des Beschäftigungsverhältnisses erforderlich ist, verarbeiten wir auch Daten, die wir zulässigerweise von Dritten (z. B. von einem früheren Arbeitgeber, von Behörden oder aus öffentlich zugänglichen Quellen) erhalten haben (Art. 14 DSGVO).',
    },
    {
      heading: '7. Empfänger bzw. Kategorien von Empfängern',
      body:
        'Innerhalb des Unternehmens erhalten nur die Stellen Zugriff auf Ihre Daten, die diese zur Erfüllung ihrer Aufgaben benötigen. Eine Weitergabe an externe Empfänger erfolgt nur, soweit dies gesetzlich vorgeschrieben oder zulässig ist. Empfänger können insbesondere sein:\n• Finanzbehörden (Finanzamt), Träger der Sozialversicherung, Krankenkassen, Berufsgenossenschaft\n• Steuerberater bzw. Lohnabrechnungsstelle (als Auftragsverarbeiter nach Art. 28 DSGVO)\n• Banken zur Durchführung des Zahlungsverkehrs (Gehaltsüberweisung)\n• Auftraggeber bzw. Kunden im Rahmen des Einsatzes (z. B. Zutritts- und Sicherheitslisten in Hotelobjekten), soweit erforderlich\n• IT-Dienstleister sowie Anbieter cloudbasierter Personal- und Buchhaltungssoftware (als Auftragsverarbeiter nach Art. 28 DSGVO)\n• Amazon Web Services EMEA SARL (Hosting und KI-Assistent, Rechenzentrum Frankfurt am Main) als Auftragsverarbeiter nach Art. 28 DSGVO\n• Apple und Google für die Zustellung von Mitteilungen, Apple zusätzlich für die Spracherkennung beim Diktieren (siehe Abschnitt 8)\n• Gerichte, Rechtsanwälte und Behörden, soweit zur Wahrung von Rechten erforderlich',
    },
    {
      heading: '8. Übermittlung an Drittländer',
      body:
        'Ihre Daten werden in der Europäischen Union gespeichert. Zwei Dienste können Daten in den USA verarbeiten: die Mitteilungsdienste von Apple (Apple Push Notification service) und Google (Firebase Cloud Messaging) und, nur wenn Sie diktieren, die Spracherkennung von Apple. Die Übermittlung erfolgt auf Grundlage des Angemessenheitsbeschlusses der EU-Kommission zum EU-U.S. Data Privacy Framework (Art. 45 DSGVO). Andere Übermittlungen in Drittländer finden nicht statt.',
    },
    {
      heading: '9. Dauer der Speicherung',
      body:
        'Wir verarbeiten und speichern Ihre Daten für die Dauer des Beschäftigungsverhältnisses. Darüber hinaus speichern wir Daten nur, solange gesetzliche Aufbewahrungs- oder Nachweispflichten bestehen oder die Daten zur Geltendmachung, Ausübung oder Verteidigung von Rechtsansprüchen erforderlich sind. Maßgeblich sind insbesondere die handels- und steuerrechtlichen Aufbewahrungsfristen (in der Regel 6 bzw. 10 Jahre nach § 257 HGB und § 147 AO). Bewerberdaten werden bei einer Absage regelmäßig nach spätestens 6 Monaten gelöscht, sofern Sie keiner längeren Speicherung zugestimmt haben.\nWenn Sie in der App die Schließung Ihres Kontos beantragen, wird Ihr Konto sofort deaktiviert und nach Bestätigung durch Ihre Führungskraft geschlossen. Ihre Daten werden dadurch nicht sofort gelöscht, sondern nach den Regeln dieses Abschnitts aufbewahrt.',
    },
    {
      heading: '10. Ihre Rechte als betroffene Person',
      body:
        'Ihnen stehen gegenüber dem Verantwortlichen folgende Rechte hinsichtlich Ihrer personenbezogenen Daten zu:\n• Auskunft über die zu Ihrer Person gespeicherten Daten (Art. 15 DSGVO)\n• Berichtigung unrichtiger oder Vervollständigung unvollständiger Daten (Art. 16 DSGVO)\n• Löschung Ihrer Daten, soweit keine gesetzliche Aufbewahrungspflicht entgegensteht (Art. 17 DSGVO). Einen Antrag auf Löschung richten Sie an die Kontaktdaten in Abschnitt 1. Die Schließung Ihres Kontos können Sie zusätzlich in der App unter Einstellungen beantragen.\n• Einschränkung der Verarbeitung (Art. 18 DSGVO)\n• Datenübertragbarkeit der von Ihnen bereitgestellten Daten (Art. 20 DSGVO)\n• Widerspruch gegen Verarbeitungen, die auf Art. 6 Abs. 1 lit. f DSGVO beruhen, aus Gründen Ihrer besonderen Situation (Art. 21 DSGVO)',
    },
    {
      heading: '11. Widerruf einer Einwilligung',
      body:
        'Soweit eine Verarbeitung auf Ihrer Einwilligung beruht (Art. 6 Abs. 1 lit. a, Art. 9 Abs. 2 lit. a DSGVO, § 26 Abs. 2 BDSG), haben Sie das Recht, diese Einwilligung jederzeit mit Wirkung für die Zukunft zu widerrufen. Die Rechtmäßigkeit der bis zum Widerruf erfolgten Verarbeitung bleibt davon unberührt. Ein Widerruf ist formlos gegenüber den unter Abschnitt 1 genannten Kontaktdaten möglich.',
    },
    {
      heading: '12. Beschwerderecht bei einer Aufsichtsbehörde',
      body:
        'Unbeschadet anderweitiger Rechtsbehelfe steht Ihnen ein Beschwerderecht bei einer Datenschutz-Aufsichtsbehörde zu (Art. 77 DSGVO), insbesondere bei der Aufsichtsbehörde Ihres Wohnsitzes oder des Sitzes des Verantwortlichen. Zuständig für die FHM Hotelservice GmbH ist:\nDer Hessische Beauftragte für Datenschutz und Informationsfreiheit (HBDI)\nPostfach 3163, 65021 Wiesbaden · E-Mail: poststelle@datenschutz.hessen.de',
    },
    {
      heading: '13. Pflicht zur Bereitstellung der Daten',
      body:
        'Die Bereitstellung bestimmter personenbezogener Daten ist gesetzlich oder vertraglich vorgeschrieben bzw. für den Abschluss und die Durchführung des Beschäftigungsverhältnisses erforderlich. Werden diese Daten nicht bereitgestellt, kann das Beschäftigungsverhältnis ggf. nicht begründet oder fortgeführt werden bzw. können gesetzliche Pflichten (z. B. die Lohnabrechnung) nicht erfüllt werden. Freiwillige Angaben sind als solche gekennzeichnet.',
    },
    {
      heading: '14. Automatisierte Entscheidungsfindung und Profiling',
      body:
        'Eine ausschließlich auf einer automatisierten Verarbeitung – einschließlich Profiling – beruhende Entscheidung im Sinne des Art. 22 DSGVO, die Ihnen gegenüber rechtliche Wirkung entfaltet oder Sie in ähnlicher Weise erheblich beeinträchtigt, findet nicht statt.',
    },
  ],
  footer: 'FHM Hotelservice GmbH · Frankfurt am Main · Stand: Dezember 2026 · Version 2',
  binding_note: null,
};
