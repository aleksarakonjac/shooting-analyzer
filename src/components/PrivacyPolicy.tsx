import type { ReactNode } from 'react';
import Link from 'next/link';
import { Wordmark } from '@/components/Wordmark';

export type PolicyLang = 'sr' | 'en';

const APP = 'ZeroIn';
const PERMISSIONS_URL = 'https://myaccount.google.com/permissions';
const GOOGLE_POLICY_URL = 'https://developers.google.com/terms/api-services-user-data-policy';

const ext = { rel: 'noopener noreferrer' } as const;

type Doc = {
  title: string;
  updatedLabel: string;
  updated: string;
  back: string;
  switchLabel: string;
  intro: string;
  body: (contact: string | undefined) => ReactNode;
};

const sr: Doc = {
  title: 'Politika privatnosti',
  updatedLabel: 'Poslednja izmena',
  updated: '29. novembar 2026.',
  back: 'Nazad na aplikaciju',
  switchLabel: 'Jezik',
  intro: `${APP} je aplikacija za vođenje streljačkih treninga. Ova stranica objašnjava koje podatke čuvamo, zašto i šta možete da uradite sa njima.`,
  body: (contact) => (
    <>
      <h2>Koje podatke čuvamo</h2>
      <ul>
        <li>Nalog: ime, adresu e-pošte i tip naloga (strelac ili trener). Ako se prijavite preko Google naloga, od Googlea dobijamo samo ime i adresu e-pošte.</li>
        <li>Treninzi: sesije, serije, pogoci, beleške i rezultati koje unesete.</li>
        <li>Fajlovi koje sami otpremite: SCATT, SIUS i slični izvozi i PDF-ovi, kao i podaci o pulsu ako ih uvezete.</li>
        <li>Klub, ako ga sami upišete: vaše ime tada vidi svako ko ima link tog kluba i može preko njega da vam pošalje fajl, ali ne može da vidi vaše fajlove i treninge.</li>
        <li>Podešavanja: vremenska zona, prikaz i passkey-i za prijavu (čuva se samo javni ključ, nikada biometrija).</li>
        <li>Evidenciju izmena (ko je i kada menjao sesiju) radi pregleda i oporavka podataka.</li>
      </ul>

      <h2>Zašto ih koristimo</h2>
      <p>
        Isključivo da bi aplikacija radila: prijava, prikaz i analiza vaših treninga i deljenje sa trenerom koga sami
        povežete. Ne prodajemo podatke, ne koristimo ih za reklame i ne pravimo profile za treće strane.
      </p>

      <h2>Ko može da ih vidi</h2>
      <p>
        Vi. Trener ili strelac vidi samo ono što ste im izričito podelili u delu „Veze i deljenje“, i to možete da
        promenite ili opozovete u svakom trenutku. Izuzetak je puls iz Google Health: kada povežete Google Health, vaš
        trener može da povuče puls za okvir treninga (opisano ispod) i bez posebnog deljenja. Isto važi za SIUS Cloud: kada
        povežete svoj SIUS nalog, vaš trener može da vidi listu vaših SIUS vežbi i da ih uveze. Administrator aplikacije
        odobrava nove naloge i prima obaveštenje o registraciji (ime, e-pošta, tip naloga).
      </p>

      <h2>Servisi koje koristimo</h2>
      <ul>
        <li>Supabase: baza podataka, prijava i čuvanje fajlova.</li>
        <li>Vercel: hosting aplikacije.</li>
        <li>Google: prijava preko Google naloga (samo ime i e-pošta) i, ako to izričito dozvolite, uvoz pulsa iz Google Health (opisano ispod).</li>
        <li>Servis za slanje e-pošte: obaveštenja administratoru o novim nalozima i link za novu lozinku na vašu adresu.</li>
        <li>SIUS Shooting Sports Cloud: ako to izričito zatražite, uvoz vaših treninga sa SIUS meta i javnih rezultata takmičenja (opisano ispod).</li>
      </ul>
      <p>
        Podatke koje dobijemo od Googlea za prijavu koristimo samo za prijavu i prikaz vašeg imena u aplikaciji. Ne
        delimo ih sa trećim stranama.
      </p>

      <h2>Google Health podaci (puls)</h2>
      <p>
        Povezivanje sa Google Health je potpuno opciono i uključuje se samo na vaš zahtev. Služi da se uz svaki hitac
        prikaže puls, kako biste vi i vaš trener videli odnos pulsa, vremena hica i rezultata. Tražimo dve dozvole, obe
        samo za čitanje:
      </p>
      <ul>
        <li>
          <strong>Zdravstvene metrike i merenja</strong> (<code>googlehealth.health_metrics_and_measurements.readonly</code>):
          čitamo uzorke pulsa samo za okvir jednog treninga. Koristimo ih da poravnamo puls sa hicima, da izračunamo
          prosečan puls tokom meča i da prikažemo puls pre i posle meča.
        </li>
        <li>
          <strong>Aktivnost i kondicija</strong> (<code>googlehealth.activity_and_fitness.readonly</code>): izlistavamo
          vežbe tipa „Shooting“ oko datuma treninga da bismo saznali kada je trening počeo i završio se.
        </li>
      </ul>
      <p>
        Okvir treninga određuju vremena hitaca (SCATT ili vremena pogodaka), a ako ih nema, vežba „Shooting“ sa sata ili
        vreme treninga koje ste upisali; uz to 20 minuta pre i posle, a najviše 6 sati ukupno. Puls za taj okvir mogu da
        povuku samo vi i vaš trener (trener ne može da koristi upisano vreme, već samo hice ili vežbu sa sata).
      </p>
      <p>
        Podaci iz Google Health se čitaju samo kada vi ili vaš trener to zatražite i nikada se ne upisuju nazad u vaš
        Google nalog. Povučeni puls se čuva kao fajl uz taj trening, isto kao TCX fajl koji sami otpremite, i briše se
        zajedno sa treningom. Kada prekinete vezu (na stranici Nalog), nova povlačenja više nisu moguća, a puls koji je
        već sačuvan uz treninge ostaje dok ne obrišete trening. Pristup možete da opozovete i na stranici{' '}
        <a href={PERMISSIONS_URL} {...ext}>myaccount.google.com/permissions</a>.
      </p>
      <p>
        Korišćenje i prenos informacija koje primimo od Google API-ja u bilo koju drugu aplikaciju poštovaće{' '}
        <a href={GOOGLE_POLICY_URL} {...ext}>Google API Services User Data Policy</a>, uključujući zahteve ograničene
        upotrebe (Limited Use). Podatke iz Google Health koristimo isključivo da bismo vam prikazali puls u aplikaciji,
        ne prodajemo ih, ne koristimo za reklame ni za procenu kreditne sposobnosti, ne prenosimo trećim stranama, a
        ljudi ih ne čitaju osim uz vašu saglasnost, radi bezbednosti ili kada to zakon zahteva.
      </p>

      <h2>SIUS Cloud podaci</h2>
      <p>
        Povezivanje sa SIUS Shooting Sports Cloud je opciono. Kada ga uključite na stranici Nalog, čuvamo vašu SIUS
        e-poštu, vašu SIUS lozinku i pristupne tokene, lozinku i tokene šifrovano. Koristimo ih isključivo da bismo se u
        vaše ime prijavili na SIUS i pročitali vaše SIUS vežbe kada vi ili vaš trener to zatražite. Posle jedne lozinke
        koju SIUS odbije, lozinka se briše i ne pokušava ponovo. Ništa ne upisujemo u vaš SIUS nalog. Vežba koju
        uvezete čuva se kao izvorni fajl uz taj trening i briše se zajedno sa treningom. Kada prekinete vezu, ili
        obrišete nalog, e-pošta, lozinka i tokeni se brišu. Javne rezultate takmičenja čitamo bez prijave; uz vaš nalog
        pamtimo samo vaš SIUS ID strelca kako bismo vas sledeći put sami pronašli u rezultatima.
      </p>

      <h2>Čuvanje i brisanje</h2>
      <p>
        Podatke čuvamo dok imate nalog. Obrisana sesija ostaje 30 dana u Korpi, a zatim se trajno briše. Brisanje celog
        naloga i svih podataka možete zatražiti u bilo kom trenutku, a mi ćemo ga izvršiti bez nepotrebnog odlaganja.
      </p>

      <h2>Bezbednost</h2>
      <p>
        Veza je šifrovana (HTTPS), a pristup podacima je ograničen pravilima na nivou baze tako da svaki korisnik
        pristupa samo svojim podacima i onome što je podeljeno sa njim.
      </p>

      <h2>Vaša prava</h2>
      <p>Imate pravo da pristupite svojim podacima, ispravite ih, preuzmete ih i zatražite brisanje.</p>

      <h2>Kontakt</h2>
      <p>
        {contact ? (
          <>Za pitanja i zahteve pišite na <a href={`mailto:${contact}`}>{contact}</a>.</>
        ) : (
          <>Za pitanja i zahteve obratite se administratoru aplikacije.</>
        )}
      </p>
    </>
  ),
};

const en: Doc = {
  title: 'Privacy Policy',
  updatedLabel: 'Last updated',
  updated: 'November 29, 2026',
  back: 'Back to the app',
  switchLabel: 'Language',
  intro: `${APP} is a training log for sport shooters. This page explains what data we keep, why, and what you can do with it.`,
  body: (contact) => (
    <>
      <h2>What data we keep</h2>
      <ul>
        <li>Account: your name, email address and account type (shooter or coach). If you sign in with Google, we receive only your name and email address from Google.</li>
        <li>Training: the sessions, series, shots, notes and scores you enter.</li>
        <li>Files you upload yourself: SCATT, SIUS and similar exports and PDFs, and heart-rate data if you import it.</li>
        <li>Your club, if you enter one: anyone who has that club’s link then sees your name and can send you a file through it, but cannot see your files or training sessions.</li>
        <li>Settings: time zone, display preferences and sign-in passkeys (only the public key is stored, never biometrics).</li>
        <li>An audit log (who changed a session, and when) so changes can be reviewed and recovered.</li>
      </ul>

      <h2>Why we use it</h2>
      <p>
        Only to make the app work: signing in, showing and analysing your training, and sharing with a coach you
        choose to connect. We do not sell data, we do not use it for advertising, and we do not build profiles for
        third parties.
      </p>

      <h2>Who can see it</h2>
      <p>
        You. A coach or shooter sees only what you have explicitly shared with them under &ldquo;Connections and
        sharing&rdquo;, and you can change or revoke that at any time. The exception is Google Health heart rate: once
        you connect Google Health, your coach can pull heart rate for a training&apos;s frame (described below) without a
        separate share. The same applies to SIUS Cloud: once you connect your SIUS account, your coach can list your SIUS
        exercises and import them. The app administrator approves new accounts and receives a notification about each registration
        (name, email, account type).
      </p>

      <h2>Services we use</h2>
      <ul>
        <li>Supabase: database, authentication and file storage.</li>
        <li>Vercel: hosting.</li>
        <li>Google: sign-in with a Google account (name and email only) and, if you explicitly allow it, heart-rate import from Google Health (described below).</li>
        <li>An email delivery service: notifications to the administrator about new accounts, and the link for a new password sent to your address.</li>
        <li>SIUS Shooting Sports Cloud: if you explicitly ask for it, import of your trainings on SIUS targets and of public competition results (described below).</li>
      </ul>
      <p>
        Data we receive from Google for sign-in is used only to sign you in and to show your name in the app. We do not
        share it with third parties.
      </p>

      <h2>Google Health data (heart rate)</h2>
      <p>
        Connecting Google Health is entirely optional and happens only when you ask for it. It lets the app show your
        heart rate alongside each shot, so you and your coach can see how pulse relates to shot timing and score. We
        request two permissions, both read-only:
      </p>
      <ul>
        <li>
          <strong>Health metrics and measurements</strong> (<code>googlehealth.health_metrics_and_measurements.readonly</code>):
          we read heart-rate samples only for the frame of one training. We use them to align pulse with shots, to
          compute your average heart rate during the match and to show heart rate before and after the match.
        </li>
        <li>
          <strong>Activity and fitness</strong> (<code>googlehealth.activity_and_fitness.readonly</code>): we list
          &ldquo;Shooting&rdquo; workouts around the training date to learn when the training started and ended.
        </li>
      </ul>
      <p>
        A training&apos;s frame is set by the shot times (SCATT or shot timestamps), otherwise by the
        &ldquo;Shooting&rdquo; workout from your watch or the training time you entered, plus 20 minutes before and
        after, at most 6 hours in total. Only you and your coach can pull heart rate for that frame (a coach cannot use
        the entered time, only shots or the watch workout).
      </p>
      <p>
        Google Health data is read only when you or your coach request it and is never written back to your Google
        account. The pulled heart rate is stored as a file with that training, like a TCX file you upload yourself,
        and is deleted together with the training. When you disconnect (on the Account page), no new pulls are
        possible, and heart rate already saved with trainings stays until you delete the training. You can also revoke
        access at <a href={PERMISSIONS_URL} {...ext}>myaccount.google.com/permissions</a>.
      </p>
      <p>
        {APP}&apos;s use and transfer to any other app of information received from Google APIs will adhere to the{' '}
        <a href={GOOGLE_POLICY_URL} {...ext}>Google API Services User Data Policy</a>, including the Limited Use
        requirements. We use Google Health data solely to show you your heart rate in the app. We do not sell it, use
        it for advertising or to determine creditworthiness, or transfer it to third parties, and humans do not read it
        unless you give consent, it is needed for security purposes, or the law requires it.
      </p>

      <h2>SIUS Cloud data</h2>
      <p>
        Connecting SIUS Shooting Sports Cloud is optional. When you turn it on on the Account page, we keep your SIUS
        email, your SIUS password and access tokens, the password and tokens encrypted. We use them only to sign in to
        SIUS on your behalf and read your SIUS exercises when you or your coach ask for them. After SIUS rejects the
        password once, it is deleted and never tried again. We never write to your SIUS account. An exercise you import
        is kept as a source file with that training and is deleted with it. When you disconnect, or delete your
        account, the email, password and tokens are deleted. Public competition results are read without signing in;
        with your account we keep only your SIUS athlete ID, so we can find you in results next time.
      </p>

      <h2>Retention and deletion</h2>
      <p>
        We keep your data while you have an account. A deleted session stays in the Trash for 30 days and is then
        permanently removed. You can request deletion of your whole account and all your data at any time, and we will
        carry it out without undue delay.
      </p>

      <h2>Security</h2>
      <p>
        Connections are encrypted (HTTPS), and access is restricted by database-level rules so each user can reach only
        their own data and what has been shared with them.
      </p>

      <h2>Your rights</h2>
      <p>You have the right to access, correct and download your data and to request its deletion.</p>

      <h2>Contact</h2>
      <p>
        {contact ? (
          <>For questions and requests, write to <a href={`mailto:${contact}`}>{contact}</a>.</>
        ) : (
          <>For questions and requests, contact the app administrator.</>
        )}
      </p>
    </>
  ),
};

const DOCS: Record<PolicyLang, Doc> = { sr, en };
export const POLICY_PATH: Record<PolicyLang, string> = { sr: '/privatnost', en: '/privacy' };
export const policyTitle = (lang: PolicyLang) => `${DOCS[lang].title} | ${APP}`;
export const policyDescription = (lang: PolicyLang) =>
  lang === 'sr'
    ? `Koje podatke ${APP} čuva, zašto i kako ih možete obrisati.`
    : `What data ${APP} keeps, why, and how you can delete it.`;

export function PrivacyPolicy({ lang }: { lang: PolicyLang }) {
  const doc = DOCS[lang];
  // Optional public contact; set PRIVACY_CONTACT_EMAIL in the environment to show it.
  const contact = process.env.PRIVACY_CONTACT_EMAIL;
  return (
    <main className="auth">
      <div className="auth__brand"><Wordmark /></div>
      <article className="auth__card" aria-labelledby="privacy-title" style={{ width: 'min(44rem, calc(100vw - 2rem))' }}>
        <nav className="lang-switch" aria-label={doc.switchLabel}>
          <Link href={POLICY_PATH.sr} hrefLang="sr" lang="sr" aria-current={lang === 'sr' ? 'true' : undefined}>Srpski</Link>
          <Link href={POLICY_PATH.en} hrefLang="en" lang="en" aria-current={lang === 'en' ? 'true' : undefined}>English</Link>
        </nav>
        <h1 id="privacy-title" className="auth__title">{doc.title}</h1>
        <p><small>{doc.updatedLabel}: {doc.updated}</small></p>
        <p>{doc.intro}</p>
        {doc.body(contact)}
        <p><Link href="/">{doc.back}</Link></p>
      </article>
    </main>
  );
}
