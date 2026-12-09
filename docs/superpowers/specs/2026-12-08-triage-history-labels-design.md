# Design: faster lead triage, a real call-history dashboard, and custom labels

## Intent & why

Make day-to-day use of VOS Connect easier for someone non-technical. Today,
changing a lead's outcome means navigating into that one lead's page, there's
no single filterable view of call/text history, and there's no way to tag a
lead with anything beyond the three fixed statuses.

## Goals

- Set a lead's status without leaving the list it's in.
- One dashboard-style page for browsing call/text history across campaigns,
  with real filters.
- Tenant-defined custom labels (name + color) attachable to any lead, managed
  from Settings in plain English, with zero risk to the existing Qualified
  rate calculation.
- A "needs attention" flag and filter on Leads: a lead whose most recent
  contact was a missed call, or that's sat untouched (still "new") for more
  than 3 days, so nothing goes cold silently.
- Export Leads or Call History to CSV, honoring whatever filters are
  currently applied, for a client report or records outside the app.

## Non-goals

- Not replacing New/Qualified/Lost or touching how "qualified" is computed
  for the Campaigns stats.
- Not building label-based automation (auto-apply, routing) — manual tagging
  only, for now.
- Not adding fine-grained permissions around labels beyond the existing
  admin/member split.
- Not sending email/SMS notifications for "needs attention" — an in-app
  flag and filter only. There's no email-sending service in this project
  yet; wiring one up is a separate piece of work for later, if it's ever
  wanted.

## Anti-goals

(True even if the code "works" — would still mean this went wrong.)

- A non-technical teammate still has to ask what a label does or read code
  to use this.
- The Qualified rate on the Campaigns page changes because of this work.
- The call-history page is slower or more confusing to scan than today's
  Recordings list.

## Constraints

- RLS: every new table needs `tenant_id` and a policy, following the pattern
  in `backend/migrations/001_init.sql` and `app/db.py`.
- `leads.status` stays exactly `new` / `qualified` / `lost`; `stats.py`'s
  Qualified-rate math is untouched.
- Match the existing VOS design system (tokens, Tailwind v4 `@layer base`,
  existing `Card`/`Th`/`Td`/`StatusBadge`/`Checkbox`/`Toggle` components).
- Backend: FastAPI + Pydantic, `{success, data}` envelope, async/asyncpg,
  snake_case, tenant-scoped transactions via `tenant_tx`.
- Frontend: reuse `useLoad`, `useBulkDelete`, `useSelection`, the existing
  `api.ts` client pattern.

## Approaches considered

**Inline status editing**
- A) A compact pill-picker directly in the row, same look as the one that
  already exists on the lead's own page, no navigation needed. **Chosen.**
- B) A popover/modal triggered from the row. More moving parts, no benefit
  over A. Rejected.

**Call-history dashboard**
- A) Broaden the existing Recordings page: list every contact (not only ones
  with a recording), add filters for status, contact kind (call/sms), and
  date range next to the existing campaign filter; rename it "Call History"
  in the sidebar. One page, one URL, can't drift out of sync with Leads
  data. **Chosen.**
- B) A brand new page alongside Recordings and Leads. More nav items, more
  surface area to keep consistent, no benefit the user asked for. Rejected.

**Custom labels**
- A) Add-on tags: a new `labels` table and a `lead_labels` join table.
  Doesn't touch `leads.status`, the CHECK constraint, or `stats.py` at all.
  **Chosen** — this is the "add a layer on top, don't replace" option from
  the earlier conversation.
- B) Replace status with a free-form list, with a "counts as qualified" flag
  per custom value. Bigger blast radius (stats.py, the CHECK constraint,
  the audit-event table, every place status renders) and a real failure
  mode if that flag is ever unset by mistake. Rejected for now — revisit
  only if New/Qualified/Lost genuinely stops being enough.

## Resolved from the codebase (builder-check questions, settled without
## going back to the user — none of these change what's being built)

- **Call History rows are per-contact, same as today's Recordings page.**
  A lead with several contacts already shows up as several rows (confirmed
  in `Recordings.tsx` — each row links to `/leads/{lead_id}`). Editing
  status/labels from a row edits that row's lead, same as it always has;
  no new ambiguity here.
- **Calls and texts already live in one `contacts` table** (`kind` is
  `"call"` or `"sms"` — confirmed in `ingest.py`/`webhooks.py`). Dropping
  the `recording_url IS NOT NULL` filter and adding a `kind` filter is a
  plain WHERE-clause change, no union query needed.
- **The inline status picker reuses the existing `PATCH
  /api/leads/{id}/status` endpoint** — not a new one. That's the endpoint
  that already writes to `lead_status_events`, so the audit trail can't
  drift out of sync with what the row shows.
- **Date range filters on `contacts.occurred_at`** (the same column the
  list is already sorted by and the "When" column already shows). No
  default range — unset means "all," same as today. `list_recordings`
  already paginates (`limit` default 100, `le=500`), so an unbounded
  result set was never actually a risk here; the new filters just narrow
  the same paginated query.
- **Labels come back inline on the list responses**, not fetched
  separately. One extra aggregate query per request (labels for the set
  of lead_ids already on the page), not one query per row.

## What's decided

**Database** (new migration):
- `labels (id, tenant_id, name, color, created_at)` — RLS-scoped like every
  other table.
- `lead_labels (lead_id, label_id, created_at)`, primary key on both columns
  — RLS-scoped, cascades on delete of either side.

**Backend:**
- `GET /api/labels`, `POST /api/labels` (name + color), `DELETE
  /api/labels/{id}` — create/delete require admin, same as other
  team-wide settings; any signed-in user can list them.
- `PUT /api/leads/{id}/labels` — replace a lead's full label set in one call
  (simplest contract for a chip-picker UI); any signed-in user can call it.
- `GET /api/recordings` (becomes the Call History endpoint) gains query
  params: `status`, `kind` (`call`/`sms`), `from`/`to` date range, and
  drops the "must have a recording" filter — the Recording column just
  shows "—" when there's nothing to play, same as other missing data
  already does on this page.

**Frontend:**
- Leads page and the renamed Call History page: the Status column becomes
  the same 3-pill picker LeadDetail already has, sized to fit a table row.
  A new Labels column shows colored chips with a small "+" that opens a
  checklist popover to add/remove labels — no navigation away from the
  list either way.
- Recordings page becomes "Call History" (sidebar label and page heading
  change; route path can stay `/recordings` to avoid touching every
  internal link). Filter bar grows: campaign (existing), status, kind,
  date range.
- Settings gets a new "Labels" tab: a plain list of existing labels, an
  "Add a label" row (name + a small color-swatch picker), delete with the
  same confirm-then-run pattern `useBulkDelete` already uses elsewhere.
  Copy is short and concrete, e.g. "Labels help you tag leads with
  anything useful — no answer, needs a callback, wrong number, whatever
  works for your team," not generic SaaS copy.

**Needs attention:** computed at request time from columns that already
exist (`leads.status`, `leads.last_contact_at`, and the most recent
contact's `kind`/`was_answered`) — no new table, no background job. A
lead qualifies when either: its most recent contact was an unanswered
call, or it's still `status = 'new'` and `last_contact_at` is more than 3
days old. `GET /api/leads` gains a `needs_attention: boolean` on each row
and an optional `?needs_attention=true` filter; the Leads page gets a
small warning badge on a flagged row plus a filter toggle next to the
existing status pills.

**CSV export:** `GET /api/leads/export` and `GET /api/recordings/export`,
each honoring that page's existing filters, returning `text/csv` capped
at 5,000 rows (a guardrail against a runaway query, not a real limit for
how this app is used). An "Export CSV" button on each page triggers a
browser download using the same Bearer-token auth as every other
request — a plain link can't carry that header, so the frontend fetches
the file as a blob and downloads it, rather than navigating to the URL
directly.

## Left to the builder

- Exact color swatch set — pick ~8 from the existing VOS token palette so
  labels look native instead of like a random color picker.
- Exact Settings/empty-state copy, within the plain-English instruction
  above.
- Whether the Call History filter bar sits in one row or wraps at mobile
  widths — follow the existing Recordings/Leads responsive pattern.
- Any index beyond the obvious (`tenant_id`, `lead_id`, `label_id`) — add
  what the actual query patterns need as they're written.
