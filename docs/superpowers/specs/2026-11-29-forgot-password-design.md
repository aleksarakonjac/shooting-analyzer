# Zaboravljena lozinka

## Namera
Ko zaboravi lozinku sam postavi novu preko mejla, bez administratora.

**Nije cilj:** promena lozinke iz naloga, novi izgled prijave, sopstveni limit slanja, CAPTCHA.
**Neuspeh bi bio:** stranica otkriva da li nalog postoji, link radi samo u istom pregledaču, ili ga skener pošte
potroši pre korisnika.

## Pristupi
| Pristup | Za | Protiv |
|---|---|---|
| **Supabase šalje, Resend kao SMTP** (izabran) | manje koda, limit slanja ugrađen, bez migracije | SMTP i šablon se unose ručno u panelu |
| Aplikacija šalje (`generateLink` + postojeći Resend kod) | tekst mejla i slanje u kodu | sami pišemo limit, uz tabelu i migraciju |

## Tok
1. `/login`: link „Zaboravljena lozinka?” vodi na `/zaboravljena-lozinka`.
2. Korisnik unese e-poštu. `resetPasswordForEmail(email)`. Odgovor je uvek isti: „Ako nalog sa tom adresom postoji,
   poslali smo link.” Greška se upisuje u log servera (kod i status, bez adrese).
3. Mejl vodi na `{{ .SiteURL }}/nova-lozinka?token_hash={{ .TokenHash }}`. Radi na bilo kom uređaju.
4. `/nova-lozinka`: nova lozinka i potvrda. Otvaranje stranice ne troši link.
5. Na „Sačuvaj”: prvo provera (najmanje 8 znakova, oba polja ista), zatim `verifyOtp({ type: 'recovery' })`,
   zatim `updateUser({ password })`.
6. Uspeh: ostale sesije se odjavljuju, korisnik ide na početnu. Nalog na čekanju ili isključen i dalje vidi
   stranicu o čekanju.

## Greške
| Slučaj | Šta korisnik vidi |
|---|---|
| Lozinka kratka ili se polja ne slažu | poruka na formi, link ostaje važeći |
| Nema `token_hash`, istekao ili iskorišćen link | „Link više ne važi” i link za novi zahtev |
| Nova lozinka ista kao stara | računa se kao uspeh |
| Supabase odbije lozinku iz drugog razloga | odjava, poruka da zatraži novi link |

`/nova-lozinka` menja lozinku samo uz važeći `token_hash`. Sama prijavljena sesija nije dovoljna, da neko na
zajedničkom računaru ne bi promenio tuđu lozinku preko ove stranice.

## Delovi
- `src/lib/auth/guard.ts`: obe stranice su dostupne i bez prijave i sa prijavom, u svakom stanju naloga.
- `src/lib/auth/actions.ts`: `requestPasswordReset`, `setNewPassword`.
- `src/app/(auth)/zaboravljena-lozinka`, `src/app/(auth)/nova-lozinka`, u izgledu postojeće prijave.
- `src/components/AuthForm.tsx`: link na prijavi.
- `src/lib/i18n/sr.ts`: tekstovi.
- `src/components/PrivacyPolicy.tsx`: servis za e-poštu šalje i link za novu lozinku (oba jezika).
- `supabase/templates/recovery.html` i `supabase/config.toml`: šablon mejla na srpskom.
- `docs/supabase-setup.md`: koraci za panel.

## Ručno u Supabase panelu (vlasnik)
1. Authentication → Emails → SMTP: `smtp.resend.com`, port 465, korisnik `resend`, lozinka je Resend API ključ,
   pošiljalac na `zeroin.pro`.
2. Authentication → Emails → Reset Password: tema i sadržaj iz `supabase/templates/recovery.html`.
3. Authentication → URL Configuration: Site URL je `https://zeroin.pro`.

Šablon i SMTP treba uneti pre puštanja koda. SMTP posle toga važi za sve Supabase mejlove.

## Provera
- Vitest: pravila rutiranja i obe akcije (uspeh, svaki red tabele grešaka).
- Pregledač: obe stranice lokalno, bez slanja mejla na produkciji.
- Ceo tok sa pravim mejlom: posle podešavanja panela, na sopstvenom nalogu.

## Ostavljeno graditelju
Tačan tekst poruka i raspored polja, u skladu sa postojećom prijavom.

Google nalog koji zatraži reset dobija i lozinku, uz Google prijavu.
