# VOS Connect

Homeowners get mail with a VOS Connect tracking number instead of the client's
direct line. When they call or text it, we record who they are and which campaign they
came from, then connect them to the client. The client talks to the homeowner's
real number from there — VOS Connect is the measurement layer, not a party to
the conversation.

The point is to answer one question per mail list: **how many homeowners
responded, and what came of them.**

## Stack

React (Vite + TS) + Tailwind · FastAPI · PostgreSQL · Docker → Railway

## The screens

| Screen | What it is for |
|---|---|
| **Campaigns** | Response, interested and answer rate, average call length, and the busiest hour and day per mail list, for any date range |
| **All leads** | Every homeowner who made contact, filterable by outcome |
| **Lead detail** | Full contact history, recordings, per-call transcripts with an AI summary, team notes, and the outcome dropdown |
| **Recordings** | Every call and text in one place, filterable by campaign and searchable by phone number |
| **Settings → Tracking numbers** | Buy a number, set where it forwards, release it |
| **Settings → Campaigns** | Create a campaign and record how many were mailed |
| **Settings → General** | The time zone charts and date ranges use (default Eastern) |
| **Settings → Team** | Add people to your account |
| **Settings → Integrations** | Carrier connection status and the webhook URLs |

## Setting up a number

Settings → Tracking numbers → **Add a number**. Three steps:

1. **Campaign** — what the number is attributed to.
2. **Choose number** — search by area code and pick one. Local area codes get
   better response rates from homeowners than toll-free.
3. **Call settings** — where calls forward, an optional whisper message, whether
   to record, whether to relay texts.

Buying the number also **configures its webhooks on Twilio**, so there is nothing
to paste into their console afterwards — it works on the very next call.

The whisper message is worth using: it plays to your client as they pick up
("Call from the Spring Mailer campaign") so they know the context before saying
hello. The homeowner never hears it.

## Layout

```
backend/
  app/
    routers/     webhooks (carriers) + api (dashboard)
    services/    ingest, signatures, security, twilio client
  migrations/    001 schema + RLS, 002 app role + resolvers
  scripts/       migrate.py, seed.py
  tests/         test_flow.py — end-to-end against real Postgres
frontend/src/    pages, components, api client
```

## Running it locally

```bash
createdb resva_dev
cd backend && python3.12 -m venv .venv && ./.venv/bin/pip install -r requirements.txt
DATABASE_URL="postgresql://$USER@localhost:5432/resva_dev" ./.venv/bin/python scripts/migrate.py
```

Seed a tenant and a login (add `--demo` for sample campaigns and leads):

```bash
cd backend && DATABASE_URL="postgresql://$USER@localhost:5432/resva_dev" ./.venv/bin/python scripts/seed.py --email you@example.com --password yourpassword --demo
```

Then run the API and the dashboard in two terminals:

```bash
cd backend && DATABASE_URL="postgresql://resva_app:resva_local_dev@localhost:5432/resva_dev" JWT_SECRET=dev-secret VERIFY_WEBHOOK_SIGNATURES=false ./.venv/bin/uvicorn app.main:app --port 8000
```

```bash
cd frontend && npm install && npm run dev
```

Dashboard on http://localhost:5173, API docs on http://localhost:8000/docs.

## Tests

```bash
cd backend && ./.venv/bin/python tests/test_flow.py
```

212 checks against a real Postgres (`resva_e2e`, dropped and recreated each run)
so the row-level security policies are genuinely exercised. Covers webhook
capture, signature rejection, retry idempotency, recording attachment, per-number
call options, the rate maths, and cross-tenant isolation on both the API and
recording playback.

## Transcripts

Transcripts start automatically when a call's recording arrives. Each call is
transcribed once: AssemblyAI turns the recording into text, then Groq writes a 2-3
sentence summary and the homeowner's intent. The result is saved once, so a call is
never paid for twice, even if Twilio sends the recording callback again.

The AI also sets the lead's status from that verdict: interested, not interested,
needs follow-up, or needs manual review. It never overwrites a status a person chose.
Calls recorded before the keys were set are not transcribed automatically; press Transcribe on them.

The **Transcribe** button is still there (admins only, because it is billed). Use it
to retry a failed transcript. Set `ASSEMBLYAI_API_KEY` and `GROQ_API_KEY`; until both
are set, recordings still save but no transcript starts, and the button says which
key is missing. Transcript text is tenant-scoped, never logged, never put in a URL,
and left out of list responses.

## Signing in

Google only — no passwords in production. One account is the **owner**
(`OWNER_EMAIL` in the environment, defaults to your Gmail): only that account
sees Settings → Team and can add or remove people. Everyone else who signs in
with a Google account you invited gets in, sees the same data (single tenant
per company), but the Team tab does not exist for them — hidden in the UI and
returning 404 from the API either way, so hiding the tab isn't the only thing
stopping them.

**To turn Google sign-in on**, you need one thing from Google Cloud Console —
I can't create this for you, it needs your Google account:

1. [console.cloud.google.com/apis/credentials](https://console.cloud.google.com/apis/credentials) → Create Credentials → OAuth Client ID → Web application
2. Under "Authorized JavaScript origins" add your Railway URL (and
   `http://localhost:5173` for local testing)
3. Copy the Client ID → set `GOOGLE_CLIENT_ID` in Railway's variables
4. Set `OWNER_EMAIL` to your Gmail address (already the default)
5. Leave `ALLOW_PASSWORD_LOGIN` unset or `false`

First sign-in with the owner's Google account creates the tenant automatically
— nothing to seed by hand. Anyone else has to be added first, from Settings →
Team, using the exact Gmail address they'll sign in with.

## How tenant isolation works

Every tenant table has `tenant_id` and a row-level policy. The app connects as
`resva_app`, which is **not** the table owner, so the policies actually apply to
it — a forgotten `WHERE` clause in Python cannot leak across clients. Each request
opens a transaction and does `SET LOCAL app.tenant_id`, and the setting dies with
the transaction so a pooled connection never carries one tenant's scope into the
next request. With no scope set, queries return nothing: it fails closed.

Three flows have no logged-in user to scope them — login (knows an email, not a
tenant), webhook routing (knows a phone number), and recording callbacks (know
only a carrier call id). Each goes through a narrow `SECURITY DEFINER` function
that returns just what it needs. Those three functions are the only way around
RLS; everything else is fenced.

## Deploying to Railway

One service plus the Postgres plugin. The Dockerfile builds the React app and
FastAPI serves it alongside the API, so there is a single domain and no CORS.

1. New project → Deploy from repo. Railway picks up `railway.json`.
2. Add the Postgres plugin. It sets `DATABASE_URL`.
3. Set the variables from `.env.example` — at minimum `JWT_SECRET`,
   `PUBLIC_BASE_URL`, and your carrier credentials.
4. Migrations run automatically on each deploy.

`PUBLIC_BASE_URL` must exactly match the URL carriers call. Twilio signs the full
URL, and behind Railway's proxy the request object sees an internal host — a
mismatch here is the usual cause of every webhook failing signature validation.

## Webhook URLs to register

| Carrier | Setting | URL |
|---|---|---|
| Twilio | Voice → A call comes in | `POST {base}/webhooks/twilio/voice` |
| Twilio | Messaging → A message comes in | `POST {base}/webhooks/twilio/sms` |

Settings → Integrations shows these with copy buttons, filled in with your actual
public URL. Numbers bought inside the app need none of this.

The voice route returns TwiML that sets up the status and recording callbacks
itself, so those two need no configuration in the Twilio console.

## Before going live

- **Buy a Twilio number and place a real test call.** Everything below the carrier
  is tested; the carrier itself is not, because it needs a live account.
- **A2P 10DLC registration.** US long codes cannot send application-to-person SMS
  without a registered brand and campaign. Allow weeks, not days.
- **TCPA.** Cold outreach to homeowners is the highest-risk category. Consent
  records, STOP handling, and quiet hours are not optional.
- **Recording consent.** `RECORDING_ANNOUNCEMENT` is on by default because several
  states require all-party consent. Clear it only on legal advice.
