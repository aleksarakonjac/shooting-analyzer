# Zaboravljena lozinka: plan implementacije

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Korisnik preko mejla sam postavi novu lozinku.

**Architecture:** Supabase šalje mejl za oporavak (Resend kao SMTP). Link nosi `token_hash` na `/nova-lozinka`, a
token se troši tek u server akciji koja čuva lozinku. Nema migracije.

**Tech Stack:** Next 16.4.5 (App Router, `cacheComponents`), `@supabase/ssr`, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-forgot-password-design.md`

## Global Constraints

- Pre pisanja koda pročitati odgovarajući vodič u `node_modules/next/dist/docs/` (`AGENTS.md`).
- Lozinka: najmanje 8 znakova, ne skraćuje se (bez `trim`).
- Odgovor na zahtev za reset je uvek isti. U log idu samo kod i status greške, bez adrese i tokena.
- Tekstovi na srpskom, u `src/lib/i18n/sr.ts`.
- `.env.local` pokazuje na produkciju: ne slati mejlove i ne menjati naloge pri proveri.
- Bez komita dok vlasnik ne zatraži. Repo je javan.

## Review Focus

- Isti link poslat dvaput (dupli klik, drugi tab): drugi put „Link više ne važi”, bez pada.
- Prijavljen korisnik otvori `/nova-lozinka` bez tokena: lozinka se ne menja.
- `?token_hash=a&token_hash=b`: tretira se kao neispravan link.
- Lozinka sa razmakom na početku ili kraju: čuva se tačno tako.
- E-pošta sa razmacima oko adrese: skraćuje se pre slanja.

---

### Task 1: Rutiranje i server akcije

**Files:**
- Modify: `src/lib/auth/guard.ts`, `src/lib/auth/actions.ts`
- Test: `tests/auth/guard.test.ts` (dopuna), `tests/auth/passwordReset.test.ts` (novo)

**Interfaces (Produces):**
- `requestPasswordReset(_: ResetState, form: FormData): Promise<ResetState>`, `ResetState = { sent: true } | undefined`, polje `email`.
- `setNewPassword(_: NewPasswordState, form: FormData): Promise<NewPasswordState>`,
  `NewPasswordState = { error: 'passwordShort' | 'passwordMismatch' | 'linkExpired' | 'passwordRejected' } | undefined`,
  polja `token_hash`, `password`, `confirm`.

- [ ] **Step 1: Testovi koji padaju**

`guard.test.ts`: za obe putanje `/zaboravljena-lozinka` i `/nova-lozinka` rezultat je `{ allow: true }` za: bez
prijave; `active`; `pending`; `disabled`; `pending` sa `onboarded: false`; prijavljen bez profila.

`passwordReset.test.ts`: `vi.mock` za `@/lib/supabase/server` (lažni `auth.resetPasswordForEmail`, `verifyOtp`,
`updateUser`, `signOut`) i `next/navigation` (`redirect` baca `REDIRECT:<url>`). Slučajevi:

| Test | Očekivano |
|---|---|
| reset: `'  a@b.rs '` | poziv sa `'a@b.rs'`, vraća `{ sent: true }` |
| reset: Supabase vrati grešku | i dalje `{ sent: true }`; `console.error` bez adrese |
| lozinka `'1234567'` | `passwordShort`; `verifyOtp` nije pozvan |
| `password !== confirm` | `passwordMismatch`; `verifyOtp` nije pozvan |
| bez `token_hash` | `linkExpired`; `updateUser` nije pozvan |
| `verifyOtp` vrati grešku | `linkExpired`; `updateUser` nije pozvan |
| uspeh sa `' lozinka1 '` | `verifyOtp({ type: 'recovery', token_hash })`, `updateUser({ password: ' lozinka1 ' })`, `signOut({ scope: 'others' })`, `REDIRECT:/sesije` |
| `updateUser` greška `code: 'same_password'` | kao uspeh |
| `updateUser` druga greška | `signOut({ scope: 'local' })`, `passwordRejected` |

- [ ] **Step 2:** `npx vitest run tests/auth` pada (nove putanje preusmerene, funkcije ne postoje).
- [ ] **Step 3:** U `decideRoute` dozvoliti obe putanje pre provere prijave (`isUnder`). U `actions.ts` dodati obe
  akcije; redosled u `setNewPassword`: dužina, poklapanje, token, `verifyOtp`, `updateUser`.
- [ ] **Step 4:** `npx vitest run tests/auth` prolazi.

### Task 2: Stranice, link i tekstovi

**Files:**
- Create: `src/app/(auth)/zaboravljena-lozinka/page.tsx`, `src/app/(auth)/nova-lozinka/page.tsx`,
  `src/components/ForgotPasswordForm.tsx`, `src/components/NewPasswordForm.tsx`
- Modify: `src/components/AuthForm.tsx`, `src/lib/i18n/sr.ts`

**Interfaces:** Consumes: akcije iz Task 1. `NewPasswordForm({ tokenHash }: { tokenHash: string })`.

- [ ] **Step 1:** U `sr.auth` dodati: `forgot: 'Zaboravljena lozinka?'`, `forgotTitle: 'Zaboravljena lozinka'`,
  `forgotLead`, `forgotSubmit: 'Pošalji link'`, `forgotSent: 'Ako nalog sa tom adresom postoji, poslali smo link.'`,
  `newPasswordTitle: 'Nova lozinka'`, `newPassword`, `confirmPassword`, `savePassword: 'Sačuvaj'`,
  `passwordShort`, `passwordMismatch`, `linkExpired: 'Link više ne važi.'`, `passwordRejected` (traži novi link),
  `requestNewLink`, `backToLogin`.
- [ ] **Step 2:** Forme po uzoru na `AuthForm` (`main.auth`, `auth__card`, `stack`, `useActionState`,
  `role="alert"`, dugme onemogućeno dok traje). Oba polja lozinke: `autoComplete="new-password"`, `minLength={8}`.
- [ ] **Step 3:** `nova-lozinka/page.tsx` čita `searchParams` unutar `Suspense` (uzor `src/app/odobrenje/page.tsx`).
  Ako `token_hash` nije neprazan string: `linkExpired` i link na `/zaboravljena-lozinka`. Greške `linkExpired` i
  `passwordRejected` iz akcije prikazuju isti link. Strana ne poziva Supabase.
- [ ] **Step 4:** Na prijavi (samo `mode === 'login'`) link na `/zaboravljena-lozinka` ispod polja lozinke.
- [ ] **Step 5:** `npm run lint` i `npm run build` prolaze.

### Task 3: Mejl, privatnost i uputstvo

**Files:**
- Create: `supabase/templates/recovery.html`
- Modify: `supabase/config.toml`, `src/components/PrivacyPolicy.tsx`, `docs/supabase-setup.md`

- [ ] **Step 1:** Šablon na srpskom sa jednim linkom `{{ .SiteURL }}/nova-lozinka?token_hash={{ .TokenHash }}` i
  rečenicom da se mejl zanemari ako reset nije zatražen. U `config.toml` sekcija `[auth.email.template.recovery]`,
  `subject = "Nova lozinka za ZeroIn"`, `content_path = "./supabase/templates/recovery.html"`.
- [ ] **Step 2:** U politici privatnosti stavka o servisu za e-poštu pominje i link za novu lozinku (srpski i
  engleski); datum izmene ažurirati ako postoji.
- [ ] **Step 3:** U `docs/supabase-setup.md` poglavlje sa koracima iz dizajna (SMTP, šablon, Site URL).

### Završna provera

- [ ] `npm test`, `npm run lint`, `npm run build`.
- [ ] Pregledač (`next dev` sa lažnim Supabase vrednostima, ne produkcijom): link na prijavi, obe stranice, poruke
  za nevažeći link, kratku i različitu lozinku, uzak ekran.
- [ ] Ceo tok sa pravim mejlom radi vlasnik posle podešavanja panela.
