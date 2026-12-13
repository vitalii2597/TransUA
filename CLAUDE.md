# TransUA — Project Specification & Claude Instructions

## What is TransUA
A web app for booking bus rides and sending parcels on routes between **Ukraine ↔ Norway / Sweden**.
Target users: Ukrainian migrants in Scandinavia booking trips home or sending parcels to family.

### Supported languages
Ukrainian (`uk`), Norwegian (`no`), Swedish (`sv`), Polish (`pl`)

### Example routes
Kyiv → Oslo / Bergen / Stavanger, Lviv → Oslo / Stockholm, Odessa → Stockholm / Gothenburg

---

## Working Rules (read first)
Shared by every Claude working on this repo: the cloud sessions and the local Claude Code on Vi's machine.

- **Trunk = `chore/security/remove-hardcoded-dev-creds`** (the GitHub default branch). `main` is stale (dozens of commits behind): never branch from it or target PRs at it.
- **Work through PRs** into the trunk, one topic per PR, merged only with green CI and the owner's OK. No force-push, no rewriting shared history, no direct pushes to the trunk. Subagents never commit or push (see Development Workflow).
- **Nothing is deployed.** The app runs only locally, in Docker, on Vi's Windows machine (PowerShell). Railway/Vercel/R2 below are the *planned* hosting, not live; the Railway-specific code paths are for later. Don't assume a server, a deploy or a production DB exists.
- **Secrets live only in the local `apps/api/.env`** (gitignored; template `apps/api/.env.example`). Never commit `.env` files, and never print secret values (JWT secrets, `TELEGRAM_BOT_TOKEN`, API keys) in chat, logs, PRs or commits.
- **Required local env:** `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` set and *different* (the API refuses to boot otherwise, `config/env-check.ts`). `THROTTLE_DISABLED`/`MAIL_LOG_TO_CONSOLE` = `true` are local/e2e only, never on a server. `TELEGRAM_BOT_TOKEN`/`TELEGRAM_CHAT_ID`/`TELEGRAM_STAFF_IDS` are optional (empty = bot off); keep them empty for e2e runs.
- **After pulling:** `pnpm install`, then `cd apps/api` and `npx prisma migrate deploy` (new migrations), then `pnpm dev` from the root. `docker-compose.yml` publishes Postgres on host port **5433**, so `DATABASE_URL` must match that port (the `.env.example` still says 5432).
- **CI** (`.github/workflows/ci.yml`, ~5 min): build job (api + web) then Playwright e2e against a throwaway Postgres. Runners are pinned to `ubuntu-24.04` (Playwright 1.58 can't install browsers on `ubuntu-latest` = 26.04): don't unpin. Never skip or disable a test to get green.
- **Contacts and company details are data, not code** (since 2026-12-13): staff fill them in at `/[locale]/admin/settings` (stored in the `SiteSettings` DB row). Never commit real phones, addresses or company data to the repo (it is public); empty settings show placeholders (`apps/web/src/lib/siteSettings.ts`).
- **Dependabot:** major bumps broke the API before (reverted in PR #16). Don't bulk-merge Dependabot PRs; take majors one at a time, each with green CI and a local check. Minor/patch npm bumps arrive grouped in one weekly PR, GitHub Actions bumps in one monthly PR (`.github/dependabot.yml`).
- **CodeQL** (`.github/workflows/codeql-analysis.yml`) scans JS/TS on every push/PR to the trunk and weekly; findings are under Security > Code scanning.
- **Talking to Vi:** reply in Ukrainian, informal ("ти"), short and direct. No em dashes (—) in any text written for Vi.

---

## Tech Stack

### Backend
| Technology | Version | Use |
|---|---|---|
| NestJS | 10 | Backend framework |
| TypeScript | 5 | Language |
| Prisma ORM | 5 | Database access |
| PostgreSQL | 16 | Main database (Docker) |
| Redis | 7 | Cache, seat locks, queues *(Phase 3+)* |
| Bull | 4 | Async job queues: SMS, email, PDF *(Phase 3+)* |
| pdfkit | 0.18 | PDF ticket generation *(built)* |
| Stripe | latest | Online payments *(deferred)* |
| Twilio | latest | SMS notifications *(Phase 3)* |
| SendGrid | latest | Email *(Phase 3)* |

### Frontend
| Technology | Version | Use |
|---|---|---|
| Next.js | 15.5 | App Router + SSR (React 19) |
| TypeScript | 5 | Language |
| Tailwind CSS | 3 | Styles + custom fjord/sun/arctic palette |
| next-intl | 3 | i18n (uk/no/sv/pl) |
| React Hook Form | 7 | Forms |
| Zod | 3 | Validation |
| axios | 1 | HTTP client with JWT interceptor |
| Inter | Google Fonts | Typography |

### Infrastructure
*Planned hosting: nothing is deployed yet, the app runs locally (see Working Rules).*

| Service | Use | Cost/month |
|---|---|---|
| Railway | NestJS + PostgreSQL + Redis | ~$25 |
| Vercel | Next.js frontend | $0 |
| Cloudflare R2 | PDFs, delivery photos | ~$5 |
| Twilio | SMS (~200/month) | ~$2 |
| Stripe | 1.4% + 0.25€ per transaction | variable |

---

## Running the Project
```bash
docker compose up -d                              # start PostgreSQL
pnpm install                                      # after every pull
cd apps/api && npx prisma migrate deploy         # apply new migrations
pnpm dev                                          # API on :3001 + Web on :3000
cd apps/api && npx ts-node prisma/seed.ts         # seed sample trips
cd apps/api && npx prisma studio                  # visual DB browser at :5555
```
**Windows notes:**
- Use PowerShell for kill: `Get-Process node -ErrorAction SilentlyContinue | Stop-Process -Force`
- PowerShell does NOT support `&&` — run commands separately
- `Jest worker` error = port conflict, kill Node and restart
- Prisma DLL locked → stop servers, delete `.dll.node` manually, then `prisma generate`

---

## Development Workflow (subagents)
Project agents live in `.claude/agents/`: `developer`, `code-reviewer`, `tester`, `security-auditor`.

**After every non-trivial code change, run this pipeline before reporting the work as done:**
1. **`code-reviewer`** — on the change. Fix the confirmed findings (or explain why one is wrong), then re-run the reviewer only if the fixes were substantial.
2. **`tester` + `security-auditor` in parallel** — once review passes. Fix app bugs they report; the tester updates `e2e/` itself.
3. Report to the user: what changed, each agent's verdict, what was fixed, and what was deliberately left open.

- **Skip the pipeline** for docs-only, copy/i18n-text-only, or config/comment-only changes, and say that it was skipped.
- **`developer`** is optional: use it to delegate a well-scoped feature (or several independent ones in parallel); the main session still runs the pipeline on its output.
- Agents never commit or push — the main session does, after the pipeline passes and the user agrees.

---

## Architecture Decisions
- JWT access token (15m) + refresh token (7d) stored in cookies via `js-cookie`
- Refresh tokens persisted in DB (`RefreshToken` table) as a SHA-256 hash, never the raw token; deleted on logout
- Password reset: `forgot-password` emails a random 1h single-use token (only its SHA-256 stored in `PasswordResetToken`; issuing a new one expires older unused ones; per account at most one email per 5 min and 10 per 24h, extra requests are silently skipped). A successful reset deletes all the user's refresh tokens (logs out every session). Email goes through `MailService` (`apps/api/src/mail/`) via SendGrid's HTTP API when `SENDGRID_API_KEY` is set; without a key it logs an error only, unless `MAIL_LOG_TO_CONSOLE="true"` (local-dev opt-in, never on a deployed server) prints the email incl. reset link to the API console. The forgot-password lookup/token/email all run after the response is sent, so timing doesn't reveal whether an account exists
- **Migrations run on deploy:** `apps/api` `start` = `prisma migrate deploy && node dist/main`, so Railway applies pending migrations on every boot (a failed migration stops the API from starting instead of running on a stale schema). `start:nomigrate` skips it. If Railway's service settings define a custom Start Command, it overrides this
- API sets Express `trust proxy` (`trustProxyHops()` in `config/env-check.ts`): 1 hop on Railway so the global throttler sees real client IPs behind its proxy, 0 elsewhere (a directly reached copy must not trust a client's `X-Forwarded-For`), `TRUST_PROXY_HOPS` overrides. Login runs a bcrypt compare against a dummy hash for unknown emails, so response time doesn't reveal accounts
- `DELETE /users/me` fulfils GDPR erasure for real: wraps the full delete in a transaction that unlinks/removes owned vehicles, bookings (cascades passengers), payments, and parcels (cascades status logs) before deleting the user row — a bare `user.delete()` would FK-violate for any account with activity
- All API responses: `{ data, error }` envelope; meta for pagination: `{ data, meta, error }`
- Global `HttpExceptionFilter` → `{ error: { code, message } }`
- Next.js `[locale]` routing — all pages under `app/[locale]/`
- Protected pages use route groups: `(dashboard)`, `(driver)`, `(admin)` with guard layouts
- i18n messages: `apps/web/src/messages/{uk,no,sv,pl}.json`
- Cash-only payments in current build; Stripe planned but deferred
- Navbar auth state re-checked on every route change via `usePathname()` dep in `useEffect`
- Signed-in pages (`/dashboard`) redirect to login if not authenticated
- Design system: see **Design System** section below (redesigned to "Nordic Blue" — minimal Scandinavian SaaS)
- `/[locale]/trips` reflects how the route actually operates: a recurring Ukraine ↔ Norway courier+passenger cycle published a couple of months ahead (no per-seat/per-hour booking exists for it). The schedule is DB-backed (`ScheduleRun` model, see below) and managed at `/[locale]/admin/schedule-runs` — the public page fetches `GET /schedule-runs` on load. The `Trip`/booking API still exists (`GET /trips`, `/trips/:id`, `/bookings`), but its seat-picker pages were removed on 2026-12-13.
- **Booking a run = a request, not a booking, no account needed.** The corridor has no seat map or fixed price, so each run on `/trips` with a passenger leg still ahead shows "Book a seat" → `/[locale]/book/[runId]` (public since 2026-12-10; a signed-in user just gets name/phone prefilled) → `POST /booking-requests` creates a `BookingRequest` (status NEW) with its own `contactName` and phone; `userId` is set only when a valid JWT came along (`OptionalJwtAuthGuard`), so `DELETE /users/me` still erases a signed-in user's requests. Anti-spam: 5 req/min and 20/day per IP (shared opt-in `daily` throttler), hidden `website` honeypot and max 3 NEW per phone per run answer with a fake success (`{ id: null }`, nothing stored); max 300 NEW per run answers 409 `RUN_FULL` (visible, so real customers are told to call); control/bidi characters stripped (`common/transforms.ts`). Staff call the customer back and set CONFIRMED/CANCELLED at `/[locale]/admin/booking-requests`. A run with open (NEW/CONFIRMED) requests can't be deleted (409 `SCHEDULE_RUN_HAS_REQUESTS`); cancelled requests are deleted with it.
- **Parcel pickup requests, no account needed.** Replaces requests customers used to send over Viber. `/[locale]/parcels/request?run=<id>` (public, linked from each open run on `/trips` and from the nav) → `POST /parcel-requests` creates a `ParcelRequest` (NEW) with its own name/phone(s)/pickup address, no user link and no price (staff agree it by phone). Window per run: `TO_NORWAY` (picked up in Ukraine) until `parcelsCutoff`, `TO_UKRAINE` (picked up in Norway) until `destinationEnd`; later → 400 `RUN_CLOSED`. Anti-spam: 5 req/min per IP; max 20/day per IP (the opt-in `daily` throttler in `app.module.ts`); hidden `website` honeypot and max 3 NEW per phone per run answer with a fake success (`{ id: null }`, nothing stored), so they can't be used to probe or lock out a phone; max 300 NEW per run answers 409 `RUN_FULL` openly (the form tells the customer to call), so a flood can't silently swallow real requests; control/bidi-override characters are stripped from free text. Staff work them at `/[locale]/admin/parcel-requests` (filter by run/status, status NEW/CONFIRMED(shown as "Записано")/CANCELLED, pickup date, delete for GDPR/spam). Open parcel requests also block deleting a run.
- **Owner alerts in Telegram.** Every stored seat request (`BookingRequest`) and parcel pickup request (`ParcelRequest`) sends a plain-text message (name, phone, run, direction, route/address, comment) to `TELEGRAM_CHAT_ID` via the bot `TELEGRAM_BOT_TOKEN` (`apps/api/src/notify/telegram.service.ts`, global `NotifyModule`), with an "open in admin" button when `FRONTEND_URL` is https. Fire-and-forget with a 5s timeout: it never throws or delays the response, and is off (one warning in the log) when either env var is empty. Silently dropped spam (honeypot/caps) sends nothing. Customer text: control/format/bidi chars stripped, every field flattened to one line (no faked lines), capped at 500 chars. Max 15 alerts/min; the rest are skipped and the next alert says how many. Keep `TELEGRAM_*` empty in local/e2e `.env`, or every e2e run pings the real chat.
- **Staff add requests from the Telegram bot.** Same bot, two-way: `/nova_posylka` / `/nove_misce` (old names `/posylka` / `/misce` still work, renamed 2026-12-13 because `/posylka` was one letter from the `/posylky` list; or menu buttons) start a step-by-step wizard (run → direction → name → phone → … → summary → Save) that creates a `ParcelRequest` / `BookingRequest` (status NEW, no user; staff override: no caps, no date window; the alerts chat gets the usual alert unless the wizard runs in that same chat) for requests that came by phone/Viber. `POST /api/telegram/webhook` (`notify/telegram.controller.ts`, `telegram-bot.service.ts`): 404 unless the `X-Telegram-Bot-Api-Secret-Token` header equals sha256 of `transua-webhook:` + bot token (no extra env var), and only allowed people are served (everyone else is ignored silently): with `TELEGRAM_STAFF_IDS` (comma-separated Telegram user ids) only those staff, in their own private chat with the bot (in the alerts group they get lists and status buttons, and a pointer to the private chat for adding); without it, anyone in `TELEGRAM_CHAT_ID`. The wizard runs in private chats only (in groups, privacy mode hides plain-text answers): in the alerts group, the add commands, menu "add" buttons and other commands get a pointer to the private chat. **Lists and status buttons also work in the alerts group** (Vi, 2026-12-11; the group is staff only): `/posylky`, `/pasazhyry` and the session-free `list:`/`lr:`/`lp:`/`lb:`/`ro:`/`rs:` buttons, only when `TELEGRAM_STAFF_IDS` is set and only for listed people (without it the group gets just the pointer, since group membership alone would guard every request; a list message is shared, so whoever taps last moves it). The group's command menu advertises only the two lists. Team setup: `TELEGRAM_CHAT_ID` = staff group (alerts), `TELEGRAM_STAFF_IDS` = who may add requests (`TELEGRAM_CHAT_ID` is required either way; non-numeric ids are ignored with a boot warning; all commands are advertised in private chats, the two lists also in the alerts group). Always answers 200 so Telegram doesn't redeliver. The webhook + command list are registered on every boot via `setWebhook` at `API_PUBLIC_URL`, or `https://$RAILWAY_PUBLIC_DOMAIN` only when `RAILWAY_ENVIRONMENT_NAME=production` (so a preview deploy can't steal the webhook). Neither (e.g. the app runs only on a local machine, as it does today) → long polling: `deleteWebhook`, then a `getUpdates` loop (25s waits, 5s back-off, each distinct error logged once), same staff checks; only one running copy per bot token can poll (a second gets 409). Never polls on a non-production Railway environment. Polling deletes the webhook, so once deployed, a local copy with the production token steals the bot until the deployed API restarts: use a separate test bot locally. Messages older than 2 min before boot are skipped (the wizard state is gone). Because the bot is meant to run from the local `.env`, stop the dev API and run e2e against one started with `TELEGRAM_*` empty, or every e2e request pings the real staff chat. Wizard buttons carry a per-wizard nonce, so taps on old buttons are ignored. **Lists:** `/posylky` / `/pasazhyry` (or menu buttons) show a run's parcel / passenger requests (pick a run, then one message per page, ◀ ▶ edit it in place; `notify/telegram-lists.ts`): grouped by direction, new before confirmed, cancelled only counted, private chat or the alerts group, allowed staff only, same plain-text `clean()` rules as the alerts. **Status from the bot:** each list page has a numbered button per request (numbers run through the whole list); it opens that request's card in place with status buttons (NEW → "Записати" (parcel) / "Підтвердити" (seat) or "Скасувати"; CONFIRMED → back to new or cancel; CANCELLED → restore as new, so no confirm step is needed) and "До списку" back to the same page. Callback data is session-free (`ro:`/`rs:` + kind + request id (+ shown and new status) + page); a status change applies only if the status is still the one the card showed (`updateMany`), otherwise the card redraws with a "someone already changed it" note; the change is logged with the staff Telegram id and request id only. **Parcel pickup date from the bot:** a parcel card has a 📅 button (NEW: "Записати на дату") that opens a week of day buttons in place (`rd:<id>:<yyyymmdd|0>:<page>` opens/moves by a week with ◀ ▶, `rp:<id>:<yyyymmdd|0>:<page>` sets or (0) removes the date; session-free, also in the alerts group). The week starts at `parcelsCutoff - 6d` (TO_NORWAY, picked up in Ukraine) or `destinationStart` (TO_UKRAINE), or around an already set date. In a private chat a typed `10.12` / `10.12.2026` also works for 10 min after opening the picker (year nearest the run; any other button or command ends it). Setting a date on a NEW request also makes it CONFIRMED ("Записано", like "Записали на 10/12"); removing it leaves the status; a cancelled request gets no date. Stored as UTC midnight like the admin panel (`notify/telegram-dates.ts`). Wizard state is in memory, 30 min TTL (single API instance; a restart just drops an unfinished wizard). Phone/text checks mirror the public DTOs.
- **GDPR retention and erasure (long archive).** Vi wants old requests kept as an archive (2026-12-13), so `retention/retention.service.ts` never deletes them: a minute after boot and every 6h it *anonymizes* seat and parcel requests (sets `anonymizedAt`, name → "Анонімізовано", phone(s)/address emptied, comment and user link cleared, cities cut to the place name, `createdAt` to the day, NEW turned CANCELLED; run, direction, places, passengers, status and dates stay for statistics; archived rows can't be changed: admin PATCH answers 409 `REQUEST_ARCHIVED`, bot cards show no buttons). CONFIRMED requests are anonymized `REQUEST_ARCHIVE_YEARS` (default 3, min 1; kept for possible claims, the general Norwegian limitation period) after their run's `returnDate`, NEW/CANCELLED after `REQUEST_UNCONFIRMED_DAYS` (default 365, min 7); `createdAt` must be past the same cutoff, and a 400 `RUN_DATES_ORDER` on a `returnDate` before `parcelsDate` keeps a typo'd run date from wiping open requests. It also deletes expired refresh tokens and reset tokens older than 2 days (the forgot-password daily cap counts the last 24h). Admin call buttons hide on anonymized rows (empty phone). The privacy policy (`/[locale]/privacy`, `privacyPolicy` messages) quotes both periods, the staff Telegram group's 1-month auto-delete timer (a Telegram setting Vi turns on) and the controller: periods from `apps/web/src/lib/contact.ts` (change together with the API env), controller/emails from the admin settings. Staff find one person's requests (access/erasure requests) with the `q` search on both admin request lists: a phone-only query matches stored (normalised) phones incl. `extraPhone`, otherwise every word must match the name or a phone; they delete a request early on request. Signed-in users delete their account from `/dashboard` (`DELETE /users/me`; the last ADMIN gets 409 `LAST_ADMIN`).
- **Site settings (admin-editable contacts).** One `SiteSettings` row (id 1): main/Viber/WhatsApp phones, Telegram username, extra contacts text, Nova Poshta drop-off address for parcels to Norway, company name, org number, address, privacy/support emails. `GET /settings` (public) feeds the site; `GET`/`PUT /admin/settings` (ADMIN) edit it from `/[locale]/admin/settings` (PUT changes only the fields sent; empty string clears; phones normalised, Telegram `@name`/`t.me/name` reduced to the username, multi-line text max 500 chars/12 lines). The web `[locale]` layout fetches it server-side (`fetchSiteSettings()`, 30s revalidate, 2s timeout, falls back to placeholders; uses `API_INTERNAL_URL` if set, else `NEXT_PUBLIC_API_URL`) and provides it via `SiteSettingsProvider` / `useContact()`; privacy and terms pages read it with `legalDetails()`. The parcel request form shows the drop-off address for parcels going to Norway when it is set.
- **ScheduleRun dates auto-derive from one date.** The corridor's 4 phases follow a fixed offset from the parcels departure date: cutoff = `parcelsDate - 1d`, passengers = `parcelsDate + 2d`, destination start = `passengers + 2d`, destination end = `start + 3d`, return = destination end. `POST /admin/schedule-runs` only requires `month`, `number`, `parcelsDate` — the rest are computed server-side (`AdminService.createScheduleRun`) unless explicitly overridden in the same request. `PATCH /admin/schedule-runs/:id` sets fields as given, no re-derivation (for correcting a typo'd date without recomputing the others).

---

## Design System (Nordic Blue)
Redesign on branch `feat/redesign/nordic-blue`. Direction: minimal, modern, Scandinavian. **Rolled out across all pages** — foundation + shell + homepage, plus auth (split-layout via `components/auth/AuthAside`), trips schedule, dashboard, driver dashboard + trip detail, all admin tables, and privacy/terms (shared `components/legal/LegalPage`). Every page now builds from the `components/ui/*` primitives + `brand`/`ink`/`slate` tokens; no legacy `fjord`/`sun` classes remain in page code.

- **2026-11 refresh ("night drive north")**, branch `feat/redesign/ui-ux-refresh`: the homepage hero, closing CTA, footer and auth aside sit on a dark `night` surface (aurora + stars + moonlit `NordicMountains night` + a full-bleed road strip with the van, `SprinterJourney`); everything between stays white/slate. Sections use a real heading instead of a mono uppercase eyebrow label — don't reintroduce eyebrows. Homepage copy that still contains a `[…]` placeholder (prices, trust figures) is hidden until real values are filled in; the hardcoded route prices were removed.
- **Palette:** slate neutrals + `brand` blue accent (`#2563eb`) on light surfaces. `ink` = `#0f172a`. `night` = `#0a1a33` (dark surfaces). `sun` (`#ffd23f`, Ukrainian-flag yellow) is the accent for night surfaces (`Button variant="accent"`, footer logo); on white it may only fill an icon chip (homepage selling points) — never text or a CTA. Defined in `tailwind.config.ts` + CSS vars in `globals.css`. Prefer Tailwind tokens over inline hex; legacy `fjord` palette retired. Adding a Tailwind colour needs a dev-server restart to show up.
- **Typography** (via `next/font` in `[locale]/layout.tsx`, exposed as CSS vars):
  - `font-display` — Unbounded (headings; has Cyrillic, unlike the previous Bricolage Grotesque which silently fell back to Inter for Ukrainian). Loaded at weight 600 only, so `font-bold`/`font-semibold` next to `font-display` are no-ops — it's a wide face, keep headings ≤ `text-4xl` and use `text-balance`
  - `font-sans` — Inter (body/UI)
  - `font-mono` — JetBrains Mono (all transport *data*: times, prices, seat #s, `TUA-PKG` codes, locale codes). Use `.tabular` for tabular figures.
- **UI primitives** in `apps/web/src/components/ui/`: `Button` (primary/secondary/ghost/danger, plus accent/onDark for night surfaces; `href` renders a Link), `Card` (`interactive` for hover lift), `Input`+`Field`, `Badge` (tones), `Container` (max-w-6xl). Build pages from these, not ad-hoc styling.
- **Signature motif:** `RouteLine` (origin ●——○ destination) — reused on route cards, journey, tickets. Hero showpiece `SprinterJourney` = the van driving the night road strip at the bottom of the hero. Van, headlight beam and light trail share one moving layer (`.road-run` in `globals.css`), so the trail always ends under the van; the lap time follows the strip width so the on-screen speed (150 px/s) and wheel spin stay the same on every screen. Reduced motion parks the van mid-road.
- **Flags:** crisp SVG (not emoji) in `components/Flags.tsx`. Canonical order everywhere: **UA · PL · SE · NO**.
- **Decorative:** `NordicMountains` (snow-capped fjord range + sun + pines) hero backdrop; aurora shimmer + keyframes in `globals.css`.
- **Rules:** `overflow-x: clip` on `html/body` (no horizontal scroll, keeps sticky nav); all animations respect `prefers-reduced-motion`; visible `:focus-visible` rings; lucide-react for icons.

---

## Database Schema

### Current (built) models
```prisma
enum UserRole { PASSENGER, DRIVER, ADMIN }
enum TripStatus { SCHEDULED, BOARDING, IN_PROGRESS, COMPLETED, CANCELLED }
enum BookingStatus { CONFIRMED, CANCELLED }
enum PaymentMethod { CARD, BLIK, CASH }
enum PaymentStatus { PENDING, COMPLETED, FAILED, REFUNDED }

model User {
  id, firstName, lastName, phone, email, passwordHash, role, preferredLang
  refreshTokens, bookings, vehicles, driverTrips, payments
}
model RefreshToken { id, userId, tokenHash, expiresAt }  // tokenHash = SHA-256 of the signed JWT, never stored raw
model PasswordResetToken { id, userId, tokenHash, expiresAt, usedAt? }  // SHA-256 of emailed token, 1h, single-use

model Route {
  id, originCountry, destinationCountry, originCity, destinationCity, durationHours, active
}
model Vehicle { id, driverId, plateNumber, model, capacity, active }

model Trip {
  id, fromCity, toCity, departureAt, arrivalAt, priceUah, totalSeats, status
  routeId? (optional FK), driverId?, vehicleId?
}
model Payment { id, payerId, amount, currency, method, status, providerTxId?, paidAt? }

model Booking {
  id, userId, tripId, seatNumber, passengerName, status
  pickupAddress?, dropoffAddress?, luggageKg?, paymentId?
  passengers BookingPassenger[]
  @@unique([tripId, seatNumber])
}
model BookingPassenger { id, bookingId, fullName, phone? }   // documentNumber dropped 2026-12-13 (GDPR minimisation)

model ScheduleRun {
  id, month, number
  parcelsDate, parcelsCutoff, passengersDate, destinationStart, destinationEnd, returnDate
  @@unique([month, number])
}
enum TravelDirection { TO_NORWAY, TO_UKRAINE }   // = run.passengersDate / run.returnDate
enum BookingRequestStatus { NEW, CONFIRMED, CANCELLED }
model BookingRequest {
  id, scheduleRunId (onDelete: Restrict), userId? (onDelete: Cascade, legacy), contactName?
  direction, passengers (1–8), fromCity, toCity, phone, comment?, status, createdAt, anonymizedAt?
}
model SiteSettings {   // single row id=1, admin-editable contacts/company data
  id, mainPhone?, viberPhone?, whatsappPhone?, telegram?, extraContacts?, parcelDropoff?,
  companyName?, orgNumber?, companyAddress?, privacyEmail?, supportEmail?, updatedAt
}
model ParcelRequest {   // public, no user link
  id, scheduleRunId (onDelete: Restrict), direction, senderName, phone, extraPhone?,
  pickupAddress, comment?, status (BookingRequestStatus), pickupDate?, createdAt, anonymizedAt?
}
```

### Target schema (future phases)
```prisma
// Phase 3
enum ParcelStatus { PENDING_PICKUP, PICKED_UP, IN_TRANSIT, DELIVERED, RETURNED }
model ParcelOrder {
  id, senderId, tripId?, pickupAddress, deliveryAddress,
  recipientName, recipientPhone, weightKg, dimensions, description,
  status, trackingCode (unique, format: TUA-PKG-XXXXX), paymentId?
}
model ParcelStatusLog { id, parcelId, status, location?, note?, loggedAt }

// Phase 4
enum NotificationChannel { SMS, EMAIL, PUSH }
model Notification { id, userId, channel, subject, body, sent, sentAt }
```

---

## API Endpoints

### Format
```json
{ "data": { ... }, "meta": { "page": 1, "total": 42 }, "error": null }
{ "error": { "code": "BOOKING_NOT_FOUND", "message": "..." } }
```

### Auth `/api/auth`
| Method | Endpoint | Auth | Status |
|---|---|---|---|
| POST | `/auth/register` | public | ✅ built |
| POST | `/auth/login` | public | ✅ built |
| POST | `/auth/refresh` | public | ✅ built |
| POST | `/auth/logout` | JWT | ✅ built |
| POST | `/auth/forgot-password` | public | ✅ built (`{ email, locale? }` → always `{ sent: true }`, no account enumeration) |
| POST | `/auth/reset-password` | public | ✅ built (`{ token, password }`; `INVALID_RESET_TOKEN` if bad/used/expired) |

### Users `/api/users`
| Method | Endpoint | Auth | Status |
|---|---|---|---|
| GET | `/users/me` | JWT | ✅ built |
| PATCH | `/users/me` | JWT | ✅ built |
| DELETE | `/users/me` | JWT | ✅ built (GDPR erasure — cascades bookings/payments/parcels/vehicles in one transaction, not just the user row) |
| GET | `/users` | admin | 🔲 Phase 4 |
| PATCH | `/users/:id/role` | admin | 🔲 Phase 4 |

### Routes `/api/routes`
| Method | Endpoint | Auth | Status |
|---|---|---|---|
| GET | `/routes` | public | ✅ built (active only; feeds the home page "Regular routes" list) |
| POST | `/routes` | admin | ✅ built |
| GET | `/admin/routes` | admin | ✅ built (all routes incl. hidden; feeds `/admin/routes`) |
| POST | `/admin/routes` | admin | ✅ built (country ∈ UA/PL/SE/NO, city ≤60 chars cleaned to one line, `durationHours` 1–200, `active?`) |
| PATCH | `/admin/routes/:id` | admin | ✅ built (any of the above fields, incl. `active` to hide/show) |
| DELETE | `/admin/routes/:id` | admin | ✅ built (legacy trips keep existing: FK is SET NULL) |

### Trips `/api/trips`
| Method | Endpoint | Auth | Status |
|---|---|---|---|
| GET | `/trips?from&to&date&seats` | public | ✅ built (`date` optional → omitting it lists all upcoming SCHEDULED trips, capped at 60; used internally by the seat-picker flow via trip id, not exposed via a public search UI) |
| GET | `/trips/:id` | public | ✅ built (returns takenSeats[]) |
| POST | `/trips` | admin | 🔲 Phase 4 |
| PATCH | `/trips/:id/status` | driver | 🔲 Phase 4 |

### Schedule Runs `/api/schedule-runs`, `/api/admin/schedule-runs`
| Method | Endpoint | Auth | Status |
|---|---|---|---|
| GET | `/schedule-runs` | public | ✅ built (feeds `/trips` public page, ordered by parcelsDate asc) |
| GET | `/admin/schedule-runs` | admin | ✅ built (paginated) |
| POST | `/admin/schedule-runs` | admin | ✅ built (`month`, `number`, `parcelsDate` required; other 4 dates auto-derived unless overridden) |
| PATCH | `/admin/schedule-runs/:id` | admin | ✅ built (sets given fields as-is, no re-derivation) |
| DELETE | `/admin/schedule-runs/:id` | admin | ✅ built |

### Booking Requests `/api/booking-requests`, `/api/admin/booking-requests`
| Method | Endpoint | Auth | Status |
|---|---|---|---|
| POST | `/booking-requests` | public | ✅ built (`scheduleRunId`, `direction`, `passengers`, `contactName`, `fromCity`, `toCity`, `phone`, `comment?`, honeypot `website?`; `RUN_DEPARTED` if that leg has left; returns only `{ id }`; anti-spam as in Architecture Decisions) |
| GET | `/admin/booking-requests` | admin | ✅ built (paginated, newest first, includes run + user; `runId`/`status` filters, `q` name/phone search; `limit` clamped to 1–100) |
| GET | `/admin/overview` | admin | ✅ built (runs not yet finished, max 4, with parcel / passenger counts per status and direction (passengers = people, not requests), plus NEW totals across all runs; feeds the admin home) |
| PATCH | `/admin/booking-requests/:id/status` | admin | ✅ built (`NEW`/`CONFIRMED`/`CANCELLED`) |
| DELETE | `/admin/booking-requests/:id` | admin | ✅ built (GDPR/spam: public requests are not tied to an account, so `DELETE /users/me` doesn't reach them) |

### Parcel Requests `/api/parcel-requests`, `/api/admin/parcel-requests`
| Method | Endpoint | Auth | Status |
|---|---|---|---|
| POST | `/parcel-requests` | public | ✅ built (`scheduleRunId`, `direction`, `senderName`, `phone`, `extraPhone?`, `pickupAddress`, `comment?`, honeypot `website?`; phones normalised (spaces/brackets/dashes stripped); returns only `{ id }`) |
| GET | `/admin/parcel-requests` | admin | ✅ built (paginated, newest first, `runId`/`status` filters, `q` name/phone search) |
| PATCH | `/admin/parcel-requests/:id` | admin | ✅ built (`status?`, `pickupDate?` as `yyyy-mm-dd` or `null`) |
| DELETE | `/admin/parcel-requests/:id` | admin | ✅ built |

### Bookings `/api/bookings`
| Method | Endpoint | Auth | Status |
|---|---|---|---|
| POST | `/bookings` | JWT | ✅ built (cash, with passengers/pickup/dropoff/luggage) |
| GET | `/bookings/my` | JWT | ✅ built |
| GET | `/bookings/:id/ticket.pdf` | JWT | ✅ built |
| DELETE | `/bookings/:id` | JWT | ✅ built (cancel, no refund) |

### Parcels `/api/parcels`
| Method | Endpoint | Auth | Status |
|---|---|---|---|
| POST | `/parcels/quote` | public | 🔲 Phase 3 |
| POST | `/parcels` | JWT | 🔲 Phase 3 |
| GET | `/parcels` | JWT | 🔲 Phase 3 |
| GET | `/parcels/:id` | JWT | 🔲 Phase 3 |
| GET | `/parcels/track/:code` | public | 🔲 Phase 3 |
| PATCH | `/parcels/:id/status` | driver, admin | ✅ built (also appends a `ParcelStatusLog`; used by the admin parcels page) |

### Payments `/api/payments`
| Method | Endpoint | Auth | Status |
|---|---|---|---|
| POST | `/payments/webhook` | public* | 🔲 deferred (Stripe) |
| GET | `/payments/:id` | JWT | 🔲 deferred |
| GET | `/payments` | admin | 🔲 Phase 4 |

### Vehicles `/api/vehicles`
| Method | Endpoint | Auth | Status |
|---|---|---|---|
| GET | `/vehicles` | admin | 🔲 Phase 4 |
| POST | `/vehicles` | admin | 🔲 Phase 4 |

### Site settings `/api/settings`, `/api/admin/settings`
| Method | Endpoint | Auth | Status |
|---|---|---|---|
| GET | `/settings` | public | ✅ built (contacts, drop-off address, company data; nulls when unset) |
| GET | `/admin/settings` | admin | ✅ built |
| PUT | `/admin/settings` | admin | ✅ built (partial update; `""` clears a field) |

### Admin `/api/admin`
| Method | Endpoint | Auth | Status |
|---|---|---|---|
| GET | `/admin/stats` | admin | 🔲 Phase 4 |
| PATCH | `/admin/users/:id/role` | admin | 🔲 Phase 4 |
| GET | `/admin/users` | admin | ✅ built (paginated `page`/`limit`, clamped 1–10000 / 1–100; `q` = space-separated words, each must match email/first/last name (case-insensitive) or phone) |

### WebSocket — GPS
Removed 2026-12-10 (see Phase 4). No WebSocket server exists now.

---

## Frontend Pages

### Built ✅
- `/[locale]` (`app/[locale]/(home)/page.tsx`) — night hero (aurora, fjord range, van on a road strip) with a ticket-shaped next-run card from `GET /schedule-runs` (the earliest run with a parcels or passengers departure today or later, else one still underway: `pickNextRun` in `lib/scheduleRun.ts`; its buttons deep-link to `/book/[runId]` and `/parcels/request?run=[runId]`), then why-us points, numbered 4 steps, routes list from `GET /routes` (managed at `/admin/routes`, section hidden while empty), night CTA
- `/[locale]/login` — login form
- `/[locale]/register` — register form
- `/[locale]/forgot-password` — request reset link (linked from login); `/[locale]/reset-password?token=` — set new password
- `/[locale]/trips` — published schedule (2026-07 redesign, DB-backed since 2026-07-13; layout refreshed 2026-11), fetched from `GET /schedule-runs`. Upcoming/underway runs come first, one card each ("Run №N · month"), as a status timeline — parcel departure (+ drop-off cutoff) → passenger departure → days at destination → return — horizontal from `sm` up, vertical on phones, with done/current/upcoming states. Finished runs fold into a collapsed "past runs" list; with nothing upcoming the page shows a call-us empty state. No search form, seats or prices; runs with a passenger leg still ahead get a "Book a seat" button → `/book/[runId]` request form (see Architecture Decisions).
- `/[locale]/(dashboard)/dashboard` — profile with i18n labels + quick links to the schedule and the parcel request form + delete account
- **Removed 2026-12-13 (Vi):** the legacy customer pages `/[locale]/trips/[id]` (seat-map booking that collected document numbers; the `documentNumber` column was dropped too, `POST /bookings` silently ignores the field), `/[locale]/(dashboard)/bookings` ("My tickets", always empty under the request model) and `/[locale]/parcels` (fixed-price calculator + order form whose orders reached neither the bot nor the request lists). `next.config.mjs` redirects them to `/trips`, `/dashboard` and `/parcels/request`. Their APIs (`/trips/:id`, `/bookings`, parcel orders) and the admin pages `/admin/trips`, `/admin/parcels` still exist, just unlinked

- `/[locale]/(driver)/driver` — driver's trip list + status management
- `/[locale]/(driver)/driver/trips/[id]` — passengers list
- `/[locale]/(admin)/admin` — "what needs doing now" overview from `GET /admin/overview`: NEW parcel / seat requests waiting for a call, then each upcoming run with its counts, linking to the request lists pre-filtered (`?run=` / `?status=`). The users page (roles) is linked small at the bottom
- Admin shell: `(admin)/layout.tsx` renders its own `components/admin/AdminHeader` (tabs Огляд / Посилки / Пасажири / Графік рейсів / Маршрути, "На сайт", logout) and shows pages only once `/users/me` confirms ADMIN; the public Navbar, Footer and MobileActionBar hide on `/admin`. Admins get an "Адмінка" link in the public navbar (role read from the access token, display only)
- `/[locale]/(admin)/admin/users` — user list (server-paginated, debounced search, total count) + role management
- `/[locale]/(admin)/admin/trips` (unlinked since 2026-12-13) — trip list + create + status management
- `/[locale]/(admin)/admin/parcels` (unlinked since 2026-12-13) — parcel overview + inline status select (any status, incl. backwards, as an admin override)
- `/[locale]/(admin)/admin/schedule-runs` — manage the published `/trips` schedule: list + create (month/number/parcelsDate only, other 4 dates auto-derived) + inline edit + delete
- `/[locale]/(admin)/admin/booking-requests` — passenger requests from `/book/[runId]`: run/status filters (also from `?run=`/`?status=`), run summary, server-paginated table with inline status select + delete; cards with a call button on phones (`useIsMobile`). Same layout on `parcel-requests`. Runs are labelled "Рейс №N · month" (`useRunLabel`, `components/admin/adminUi.ts`)
- `/[locale]/book/[runId]` — public booking request form for a schedule run (direction, passengers, name, cities, phone, comment); linked from each run on `/trips` and the home page's next-run card
- Mobile: `components/layout/MobileActionBar` pins Seat / Parcel / Call to the bottom of the screen on home and `/trips` (hidden on forms, auth, cabinet, admin)
- SEO: `lib/seo.ts` `pageMetadata()` gives localized title/description (`meta.*` messages), canonical and hreflang per locale; used by the `(home)`, `trips` and `parcels/request` layouts only (the `[locale]` layout sets site-wide title/description, never a canonical, so no page inherits another's). `book/[runId]` is noindex. Nav/footer "Parcels" links go to the public `/parcels/request` form
- `/[locale]/parcels/request` — public parcel pickup request form (`?run=` preselects a run); linked from `/trips` runs and the nav
- `/[locale]/(admin)/admin/parcel-requests` — parcel pickup requests: run/status filters, inline status + pickup date, delete
- `/[locale]/(admin)/admin/routes` — routes on the home page: add, edit, hide/show, delete
- `/[locale]/(admin)/admin/settings` — contacts, Nova Poshta drop-off address, company data shown on the site (tab "Налаштування")
- `/[locale]/privacy` — privacy policy (GDPR), localized in all 4 languages (`privacyPolicy` messages), own metadata
- `/[locale]/terms` — terms of service, localized in all 4 languages (`termsPage` messages, rewritten 2026-12-13 for the request model: confirmed by phone, cash to the driver, parcel rules, consumer rights kept), own metadata

### Planned / Deferred
- `/[locale]/parcels/track/[code]` — public tracking, no login required *(deferred)*

---

## Roadmap

### Phase 1 ✅ Complete
- Register / Login / Logout with JWT
- Access token (15m) + refresh token (7d) with DB persistence
- User profile GET/PATCH
- 4-language UI (uk/no/sv/pl)
- Route protection (client + server)

### Phase 2 ✅ Complete
- Trip search (from/to/date/seats)
- Visual seat picker grid
- 4-step booking form: Seat + addresses → Passengers → Payment → Confirmation
- Multiple passengers per booking (up to 3) with phone (document numbers were collected until 2026-12-13, then the column was dropped)
- Pickup/dropoff address + luggage weight on bookings
- Cash payment — creates Payment record (CASH/PENDING) in same Prisma transaction
- Cancel booking
- PDF ticket download (pdfkit, auth via Bearer token)
- Route model + Routes API (GET/POST)
- Vehicle model in schema
- BookingPassenger model
- Payment model
- Navbar auth state synced to route changes
- Auth redirect on booking page load (not just submit)
- Scandinavian UI design (fjord navy + amber palette, Inter font, Sprinter van SVG hero)
- Dashboard quick links + i18n field labels
- Bookings empty state CTA

**Still deferred (not blocking):**
- Stripe PaymentIntent + webhook
- Email confirmation via SendGrid
- 15-min Redis seat lock
- Refund logic

### Phase 3 ✅ Complete
- `ParcelOrder` + `ParcelStatusLog` DB models + Prisma migration
- Pricing calculator: base 15€ for 5kg, +2€/kg, +5€ for Sweden, max 50kg
- Tracking code format: `TUA-PKG-XXXXX` (auto-generated on order)
- Status flow: PENDING_PICKUP → PICKED_UP → IN_TRANSIT → DELIVERED / RETURNED
- Driver can update parcel status via `PATCH /parcels/:id/status`
- Parcels page: live price calculator + order form (auth-gated) + my parcels list
- i18n for all 4 languages (uk/no/sv/pl)

**Deferred from Phase 3:**
- Public tracking page `/parcels/track/[code]` (excluded by decision)
- SMS via Twilio on status changes (excluded by decision)

### Phase 4 ✅ Complete (partial)
- Driver dashboard + trip management (`/driver/trips`)
- Driver trip detail: passengers list
- GPS tracking (Socket.io gateway + Redis) was built here and **removed 2026-12-10** (not needed yet, and it had no auth). Rebuild with JWT auth on the handshake if it comes back
- Admin panel: user management (role changes), trip management (create + status), parcel overview (the original stats dashboard home was replaced by the requests overview on 2026-12-11)
- Vehicle management API (CRUD, driver/admin roles)
- `DELETE /users/me` — GDPR account deletion
- `helmet()` security headers on all API routes; the web app sets its own (CSP, `frame-ancestors 'none'`, nosniff, HSTS, etc.) in `apps/web/next.config.mjs`, where the Next image optimizer is also off (`images.unoptimized`, no page uses `next/image`)
- **Unsafe config refuses to boot:** `apps/api/src/config/env-check.ts` (`assertSafeEnv`, called in `main.ts`) stops the API if `JWT_ACCESS_SECRET`/`JWT_REFRESH_SECRET` are missing, and on a deployed server (`NODE_ENV=production` or Railway's `RAILWAY_ENVIRONMENT[_NAME]`) also if a secret is under 32 chars or starts with `change-me`, or if `THROTTLE_DISABLED`/`MAIL_LOG_TO_CONSOLE` is `true`. There is no JWT secret fallback
- `@nestjs/throttler` — bound globally via `APP_GUARD` at 200 req/min, stricter 5 req/min on `/auth/*`. `@SkipThrottle()` exempts authenticated role-gated controllers where bursty legitimate use is expected (`admin`, `driver`, `vehicles`, `users`); public/write endpoints flagged in a 2026-10-25 audit (`trips`, `routes`, `schedule-runs`, `bookings`, `parcels`) are not exempted
- E2E tests (Playwright, `e2e/`): auth, booking flow, booking requests, admin parcels, i18n, parcels, trips, UI, password reset. Test accounts are always `e2e_…@test.com`; `e2e/global-teardown.ts` deletes them (GDPR-style cascade via `deleteE2eUsers`) after every run, so keep new test emails on that pattern. `e2e/helpers/db.ts` throws unless `DATABASE_URL`'s host is local (`localhost`/`127.0.0.1`/`::1`/`postgres`), so the suite can never promote or delete users on a remote DB. Home and `/trips` states are tested against a mocked `GET /schedule-runs` (`e2e/helpers/schedule.ts`) so they don't depend on today's date. Run with `pnpm test:e2e` (reuses running dev servers). Needs `THROTTLE_DISABLED="true"` in `apps/api/.env`, otherwise the 5/min auth limit fails registration/login tests. The seed creates schedule runs relative to the day it runs (2 past, 1 in progress, 3 upcoming), so re-seed if the local DB is older than ~5 weeks or the booking-request tests can't find an upcoming run. `e2e/helpers/db.ts` writes reset tokens straight to the DB (the suite can't read emails). Only `@playwright/test` is a dependency — adding the bare `playwright` package at a different version breaks the runner ("did not expect test.describe() to be called here")
- SEO: `sitemap.ts` (all locale × static paths), `robots.ts`, JSON-LD (TravelAgency) in layout
- Privacy policy page `/[locale]/privacy`
- Terms of service page `/[locale]/terms`
- Cookie consent banner: removed 2026-12-11 (the site sets only strictly necessary auth cookies, described in the privacy policy; add a consent banner back if analytics or other non-essential cookies are ever added)

**Still deferred:**
- Stripe payments
- SMS trip reminder (Bull scheduled job)
- Google OAuth

### Phase 5 — UX Polish 🔲 Not started
Identified via audit (2026-03-22). 107 issues across all pages.

#### Critical ✅ Done (2026-03-23)
- [x] Toast/notification system — `Toast.tsx` (ToastProvider + useToast hook), slide-in animation, auto-dismiss 4s, positioned above cookie banner
- [x] Loading states — `Spinner.tsx` component replaces all generic "Loading..." text on data pages
- [x] Error handling — all API calls now show user-facing error toasts; success actions (cancel booking, role save, status change, trip create) show success toasts

#### High ✅ Done (2026-03-23)
- [x] Confirmation dialogs — logout (Navbar), advance trip status (driver), role save (admin/users) use confirm()
- [x] Password show/hide toggle — both login and register, button inside input, label translated in all 4 langs
- [x] Admin tables pagination — `Pagination.tsx` component, PAGE_SIZE=20, applied to users/trips/parcels tables
- [x] Form validation messages — Zod schemas updated with readable English messages (Required, Max 50 chars, Invalid email, etc.)
- [x] Empty states — all admin tables show translated "no data" message in an empty colSpan row
- [x] Status indicators — icon (○◑●✓✕) added alongside color badge in trips (driver+admin) and parcels tables
- [x] Register ToS checkbox — linked to /terms page, Zod refine validation, stripped before API call
- [x] Admin hardcoded strings — all table headers now use t() i18n keys (name, email, phone, code, sender, recipient, weight, priceEur, date, arrival added to all 4 message files)

#### Medium ✅ Done (2026-03-23)
- [x] Accessibility — `aria-hidden` on nav SVG, `aria-label`+`aria-expanded` on hamburger, `aria-label`+`aria-pressed` on seat picker buttons, `focus:ring` on seat buttons
- [x] GPS/driver undo — mitigated by confirmation dialog added in High phase; full reverse-status requires backend change (deferred)
- [x] Cookie banner — "Decline" button added (GDPR-compliant); slide-up animation; full i18n in all 4 languages; mobile wraps properly
- [x] Parcels success state — enhanced with checkmark, prominent tracking code, new order button; loading state uses Spinner; error toast on load failure
- [x] Admin hardcoded strings — done in High phase
- [x] Date formatting — `intlLocale` map (uk-UA/nb-NO/sv-SE/pl-PL) applied to driver/page, admin/trips, admin/parcels
- [x] Seat picker mobile — changed to `grid-cols-4 sm:grid-cols-5`

#### Low / Polish ✅ Done (2026-03-23)
- [x] NProgress bar — `nextjs-toploader` installed, amber (#f59e0b) 3px bar, no spinner, added to root layout
- [x] PDF download loading state — `downloading` state per booking; button shows tc('loading') and is disabled while fetching; error toast on failure
- [x] Trip times timezone — added `timeZoneName: 'short'` to trips and booking pages; also fixed locale to use intlLocale map
- [x] Long city names truncation — `truncate max-w-[120px]` with `title` tooltip on from/to/driver cells in admin trips; `truncate max-w-xs` on driver dashboard cards

### Deferred (no timeline)
- Google OAuth (credentials not yet obtained)
- Stripe payments (currently cash-only, Stripe ready to add)
- React Native mobile app

---

## Business Rules

### Bookings
| Rule | Implementation |
|---|---|
| Seat uniqueness | `@@unique([tripId, seatNumber])` in Prisma |
| Cash payment | Creates Payment(CASH/PENDING) + Booking in one transaction |
| Cancel | Sets status CANCELLED, no refund in current build |
| Overbooking | Validate seat not taken before insert |

### Parcels Pricing
| Parameter | Value |
|---|---|
| Base price (UA → NO/SE) | 15€ for first 5 kg |
| Extra weight | +2€ per kg above 5 kg |
| Sweden surcharge | +5€ |
| Max weight | 50 kg (above → phone contact) |
| Delivery time | NO: 4 days, SE: 5 days |

---

## Environment Variables

### Backend `apps/api/.env`
```env
DATABASE_URL="postgresql://transua:transua@localhost:5432/transua"
JWT_ACCESS_SECRET="change-me-access-secret"   # ⚠️ change before deploying!
JWT_REFRESH_SECRET="change-me-refresh-secret" # ⚠️ change before deploying!
JWT_ACCESS_EXPIRES_IN="15m"
JWT_REFRESH_EXPIRES_IN="7d"
PORT=3001
FRONTEND_URL="http://localhost:3000"

# Phase 3+
REDIS_URL="redis://localhost:6379"
TWILIO_ACCOUNT_SID=""
TWILIO_AUTH_TOKEN=""
TWILIO_PHONE_NUMBER=""
SENDGRID_API_KEY=""
SENDGRID_FROM_EMAIL="noreply@transua.no"
SENDGRID_FROM_NAME="TransUA"
TELEGRAM_BOT_TOKEN=""        # owner alerts on new seat/parcel requests; empty = off
TELEGRAM_CHAT_ID=""          # alerts go here: a private chat id or the staff group id
TELEGRAM_STAFF_IDS=""        # comma-separated Telegram user ids allowed to add requests via the bot
API_PUBLIC_URL=""            # optional: https URL of this API for the bot webhook; empty (local) = the bot polls Telegram instead
MAIL_LOG_TO_CONSOLE="true"   # local dev only: print emails (reset links) to console when no SendGrid key
THROTTLE_DISABLED="true"     # local dev/e2e only: skip rate limiting; never on a deployed server
REQUEST_ARCHIVE_YEARS="3"    # GDPR: anonymize CONFIRMED requests this many years after the run returns (min 1)
REQUEST_UNCONFIRMED_DAYS="365" # GDPR: anonymize NEW/CANCELLED requests this many days after the run returns (min 7)

# Deferred
STRIPE_SECRET_KEY=""
STRIPE_WEBHOOK_SECRET=""
STRIPE_CURRENCY="eur"
BOOKING_REFUND_HOURS=48
CANCELLATION_FEE_PERCENT=50
```

### Frontend `apps/web/.env.local`
```env
NEXT_PUBLIC_API_URL=http://localhost:3001/api
NEXT_PUBLIC_APP_URL=http://localhost:3000
API_INTERNAL_URL=""   # optional: API URL the Next server uses for server-side fetches (site settings); empty = NEXT_PUBLIC_API_URL

# Deferred
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=""
NEXT_PUBLIC_GOOGLE_MAPS_KEY=""
```

> **Security note:** `NEXT_PUBLIC_*` variables are visible in the browser bundle — never put secrets there.
> Generate strong JWT secrets with: `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"`
