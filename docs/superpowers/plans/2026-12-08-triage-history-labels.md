# Triage, Call History & Labels Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a user set a lead's status inline from a list row, turn the Recordings page into a filterable Call History dashboard, add tenant-defined custom labels that can be attached to any lead, flag leads that need attention, and let Leads/Call History export to CSV.

**Architecture:** One new migration adds `labels` and `lead_labels` (RLS-scoped like every other table). A new `labels` router owns label CRUD and a `fetch_labels_by_lead` helper that `leads.py` and `recordings.py` both call to attach `labels: [...]` to their list responses. `recordings.py`'s list endpoint gains `status`/`kind`/`from`/`to` filters and drops its "must have a recording" filter. `leads.py`'s list endpoint gains a `needs_attention` column computed from existing data (no new table) and an optional filter on it. Both list endpoints get a sibling `/export` route returning CSV. The frontend gets two small reusable components (`StatusPicker`, `LabelChips`) used on both the Leads and Call History tables, plus a new Settings tab for managing labels, a "needs attention" badge/filter on Leads, and an Export CSV button on both list pages.

**Tech Stack:** Python 3.12 / FastAPI / asyncpg / Postgres (RLS) · React 18 / TypeScript / Vite / Tailwind v4, existing `useLoad`/`useBulkDelete`/`useSelection` hooks.

**Spec:** `docs/superpowers/specs/2026-12-08-triage-history-labels-design.md`

## Global Constraints

- `leads.status` and `stats.py`'s Qualified-rate math are never touched — labels are purely additive.
- Every new table is tenant-scoped: `tenant_id` column + RLS policy, following `backend/migrations/001_init.sql`'s pattern.
- Backend responses use the existing `{"success": true, "data": ...}` envelope (`app.services.responses.ok`). Routers use `tenant_tx`, async/await throughout.
- Frontend reuses `useLoad`, `useBulkDelete`, `useSelection`, and the existing `ui.tsx`/`ui/*` components — no new UI library, no new state-management dependency.
- Label colors are a fixed set of 8 hex values (not a free color picker), identical on both ends:
  `#2563eb, #0f9d58, #d97706, #dc2626, #7c3aed, #0891b2, #db2777, #64748b`.
- This project's backend tests are the custom script `backend/tests/test_flow.py` (`check(label, cond, detail)` calls against a live local Postgres), not pytest — run with `.venv/bin/python tests/test_flow.py`, takes ~2 minutes, run with a long timeout or in the background. There is no frontend test framework in this project; frontend tasks are verified by building (`npm run build`) and a manual click-through in the browser preview, not by adding one.
- Match the existing code style exactly: snake_case Python, the project's existing import grouping, Tailwind utility classes matching sibling components (don't invent new design tokens — `tokens.css` is vendored from vos-tool and off-limits for this feature).

## Review Focus

- **Duplicate label names** (same name, different case) within a tenant — must be rejected with a clear error, not create a confusing near-duplicate. (Task 1, Task 2)
- **Deleting a label still attached to leads** — must cleanly remove the attachment (cascade), never 500 or leave an orphaned `lead_labels` row. (Task 1, Task 2)
- **A `label_id` from another tenant** sent to `PUT /api/leads/{id}/labels` — must be rejected, never silently attached (RLS must not be bypassed by trusting client-supplied IDs). (Task 3)
- **Call History filters combined with the existing pagination** — `status`/`kind`/date-range filters must compose with `limit`/`offset`, and a filter combination with zero matches must show the existing empty state, not an error. (Task 4)
- **A lead with several contacts on Call History** — since each contact is its own row, changing status or labels from one row must be reflected on every other row for that same lead on screen, not just the row clicked. (Task 7, Task 8)
- **A label or lead field containing a comma or quote** (e.g. a label named `Needs, callback`) — the CSV export must escape it properly, not produce a file that opens with shifted columns. (Task 13)
- **The `needs_attention` filter combined with other Leads filters** (campaign, status) — must compose with them, not silently override or ignore them. (Task 12)

---

## Task 1: Migration — `labels` and `lead_labels` tables

**Files:**
- Create: `backend/migrations/010_labels.sql`

**Interfaces:**
- Produces: tables `labels(id, tenant_id, name, color, created_at)` and `lead_labels(tenant_id, lead_id, label_id, created_at)`, both RLS-scoped (`tenant_isolation` policy reading `app.tenant_id`, same as every other table).

- [ ] **Step 1: Write the migration**

```sql
-- labels: tenant-defined tags a lead can be given, independent of
-- leads.status -- see docs/superpowers/specs/2026-12-08-triage-history-labels-design.md.
-- name is citext so "VIP" and "vip" can't both exist in one tenant, same
-- pattern as tenants.slug / users.email.

CREATE TABLE labels (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name       citext NOT NULL,
    color      text NOT NULL CHECK (color IN (
                   '#2563eb', '#0f9d58', '#d97706', '#dc2626',
                   '#7c3aed', '#0891b2', '#db2777', '#64748b'
               )),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, name)
);
CREATE INDEX labels_tenant_idx ON labels (tenant_id);

CREATE TABLE lead_labels (
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    lead_id    uuid NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    label_id   uuid NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (lead_id, label_id)
);
CREATE INDEX lead_labels_label_idx ON lead_labels (label_id);

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['labels', 'lead_labels'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format(
            'CREATE POLICY tenant_isolation ON %I USING '
            '(tenant_id = current_setting(''app.tenant_id'', true)::uuid)', t);
    END LOOP;
END $$;
```

- [ ] **Step 2: Apply it and verify**

Run: `cd backend && .venv/bin/python scripts/migrate.py`
Expected: prints the new filename as applied; `\d labels` and `\d lead_labels` in `psql` show the tables, their CHECK/UNIQUE constraints, and `rowsecurity = t`.

- [ ] **Step 3: Commit**

```bash
git add backend/migrations/010_labels.sql
git commit -m "feat: add labels and lead_labels tables"
```

---

## Task 2: Backend — label CRUD endpoints

**Files:**
- Modify: `backend/app/models/schemas.py` (add `LabelCreate`)
- Create: `backend/app/routers/labels.py`
- Modify: `backend/app/main.py` (register the router)
- Modify: `backend/tests/test_flow.py` (new section)

**Interfaces:**
- Consumes: `tenant_tx` (`app.db`), `ok` (`app.services.responses`), `CurrentUser`/`current_user`/`require_admin` (`app.services.auth_dep`).
- Produces: `fetch_labels_by_lead(conn, lead_ids: list[UUID]) -> dict[UUID, list[dict]]` (maps a lead id to its `[{"id","name","color"}, ...]`, empty dict for an empty input) — Task 3 and Task 4 both import this from `app.routers.labels`.
- Produces: `GET /api/labels`, `POST /api/labels`, `DELETE /api/labels/{label_id}`.

- [ ] **Step 1: Add `LabelCreate` to `backend/app/models/schemas.py`**

```python
LABEL_COLORS = (
    "#2563eb", "#0f9d58", "#d97706", "#dc2626",
    "#7c3aed", "#0891b2", "#db2777", "#64748b",
)

class LabelCreate(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    color: str = Field(pattern="^(" + "|".join(re.escape(c) for c in LABEL_COLORS) + ")$")
```

Add `import re` to the file's imports. `LABEL_COLORS` is the single source of truth the migration's CHECK constraint values must match exactly (the Pydantic pattern catches a bad value before it ever reaches Postgres).

- [ ] **Step 2: Write the failing test in `backend/tests/test_flow.py`**

Add a new numbered section (after the existing numbers section, before whatever follows) using the file's own `client`/`hdr`/`check` helpers:

```python
r = client.get("/api/labels", headers=hdr)
check("labels list starts empty", r.status_code == 200 and r.json()["data"] == [], r.json())

r = client.post("/api/labels", headers=hdr, json={"name": "VIP", "color": "#2563eb"})
check("creating a label succeeds", r.status_code == 201, r.json())
label_id = r.json()["data"]["id"]

r = client.post("/api/labels", headers=hdr, json={"name": "vip", "color": "#0f9d58"})
check("duplicate label name (any case) is rejected", r.status_code == 400, r.json())

r = client.post("/api/labels", headers=hdr, json={"name": "Bad", "color": "#000000"})
check("a color outside the fixed palette is rejected", r.status_code == 422, r.json())

r = client.delete(f"/api/labels/{label_id}", headers=hdr)
check("deleting a label succeeds", r.status_code == 200, r.json())

r = client.get("/api/labels", headers=hdr)
check("deleted label is gone", r.json()["data"] == [], r.json())
```

- [ ] **Step 3: Run it to verify it fails**

Run (background, long timeout — see Global Constraints): `.venv/bin/python tests/test_flow.py`
Expected: FAIL at "labels list starts empty" (or a 404), because `/api/labels` doesn't exist yet.

- [ ] **Step 4: Implement `backend/app/routers/labels.py`**

```python
"""Tenant-defined tags a lead can carry, independent of leads.status."""

from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, status

from app.db import tenant_tx
from app.models.schemas import LabelCreate
from app.services.auth_dep import CurrentUser, current_user, require_admin
from app.services.responses import ok

router = APIRouter(prefix="/api/labels", tags=["labels"])


async def fetch_labels_by_lead(conn: asyncpg.Connection, lead_ids: list[UUID]) -> dict[UUID, list[dict]]:
    if not lead_ids:
        return {}
    rows = await conn.fetch(
        """
        SELECT ll.lead_id, l.id, l.name, l.color
        FROM lead_labels ll JOIN labels l ON l.id = ll.label_id
        WHERE ll.lead_id = ANY($1::uuid[])
        ORDER BY l.name
        """,
        lead_ids,
    )
    out: dict[UUID, list[dict]] = {}
    for r in rows:
        out.setdefault(r["lead_id"], []).append({"id": r["id"], "name": r["name"], "color": r["color"]})
    return out


@router.get("")
async def list_labels(user: CurrentUser = Depends(current_user)):
    async with tenant_tx(user.tenant_id) as conn:
        rows = await conn.fetch("SELECT id, name::text AS name, color FROM labels ORDER BY name")
    return ok([dict(r) for r in rows])


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_label(payload: LabelCreate, user: CurrentUser = Depends(require_admin)):
    async with tenant_tx(user.tenant_id) as conn:
        try:
            row = await conn.fetchrow(
                "INSERT INTO labels (tenant_id, name, color) VALUES ($1,$2,$3) "
                "RETURNING id, name::text AS name, color",
                user.tenant_id, payload.name, payload.color,
            )
        except asyncpg.UniqueViolationError:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f'A label named "{payload.name}" already exists')
    return ok(dict(row))


@router.delete("/{label_id}")
async def delete_label(label_id: UUID, user: CurrentUser = Depends(require_admin)):
    async with tenant_tx(user.tenant_id) as conn:
        row = await conn.fetchval("DELETE FROM labels WHERE id = $1 RETURNING id", label_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Label not found")
    return ok({"id": row})
```

- [ ] **Step 5: Register the router in `backend/app/main.py`**

Add `from app.routers import labels` to the existing `from app.routers import ...` block and `app.include_router(labels.router)` alongside the other `include_router` calls.

- [ ] **Step 6: Run the test to verify it passes**

Run: `.venv/bin/python tests/test_flow.py`
Expected: all "labels" checks PASS, and the suite still ends "ALL CHECKS PASSED".

- [ ] **Step 7: Commit**

```bash
git add backend/app/models/schemas.py backend/app/routers/labels.py backend/app/main.py backend/tests/test_flow.py
git commit -m "feat: add label CRUD endpoints"
```

---

## Task 3: Backend — attach/detach labels on a lead, and surface them on `GET /api/leads`

**Files:**
- Modify: `backend/app/models/schemas.py` (add `LeadLabelsUpdate`)
- Modify: `backend/app/routers/leads.py`
- Modify: `backend/tests/test_flow.py`

**Interfaces:**
- Consumes: `fetch_labels_by_lead` from Task 2 (`app.routers.labels`).
- Produces: `PUT /api/leads/{lead_id}/labels` → `{"label_ids": [...]}`. `GET /api/leads` rows gain a `"labels": [{"id","name","color"}, ...]` key.

- [ ] **Step 1: Add `LeadLabelsUpdate` to `backend/app/models/schemas.py`**

```python
class LeadLabelsUpdate(BaseModel):
    label_ids: list[UUID] = Field(default_factory=list, max_length=50)
```

- [ ] **Step 2: Write the failing test in `backend/tests/test_flow.py`** (reuse the `label_id` created in Task 2's section — create a second label here instead, since Task 2's label was deleted by its own test)

```python
r = client.post("/api/labels", headers=hdr, json={"name": "Needs callback", "color": "#d97706"})
label_id = r.json()["data"]["id"]
lead_id = psql_value("SELECT id FROM leads LIMIT 1")

r = client.put(f"/api/leads/{lead_id}/labels", headers=hdr, json={"label_ids": [label_id]})
check("attaching a label to a lead succeeds", r.status_code == 200, r.json())

r = client.get("/api/leads", headers=hdr)
row = next(x for x in r.json()["data"] if x["id"] == lead_id)
check("the lead's labels show up in the list", row["labels"] == [{"id": label_id, "name": "Needs callback", "color": "#d97706"}], row)

r = client.put(f"/api/leads/{lead_id}/labels", headers=hdr, json={"label_ids": []})
check("clearing a lead's labels succeeds", r.status_code == 200, r.json())

other_tenant_label = "00000000-0000-0000-0000-000000000000"
r = client.put(f"/api/leads/{lead_id}/labels", headers=hdr, json={"label_ids": [other_tenant_label]})
check("an unknown/foreign label id is rejected", r.status_code == 400, r.json())

r = client.put(f"/api/leads/{lead_id}/labels", headers=hdr, json={"label_ids": [label_id]})
r = client.delete(f"/api/labels/{label_id}", headers=hdr)
check("deleting a label that's attached to a lead still succeeds", r.status_code == 200, r.json())
r = client.get("/api/leads", headers=hdr)
row = next(x for x in r.json()["data"] if x["id"] == lead_id)
check("the deleted label's attachment is gone too, not orphaned", row["labels"] == [], row)
```

- [ ] **Step 3: Run it to verify it fails**

Run: `.venv/bin/python tests/test_flow.py`
Expected: FAIL at "attaching a label to a lead succeeds" (404 — the route doesn't exist).

- [ ] **Step 4: Implement in `backend/app/routers/leads.py`**

Add the import `from app.routers.labels import fetch_labels_by_lead` and `LeadLabelsUpdate` to the existing schema import line.

In `list_leads`, after fetching `rows`, attach labels before returning:

```python
    labels_by_lead = await fetch_labels_by_lead(conn, [r["id"] for r in rows])
    return ok([dict(r) | {"labels": labels_by_lead.get(r["id"], [])} for r in rows])
```

(Move this `return` inside the existing `async with tenant_tx(...) as conn:` block — `fetch_labels_by_lead` needs that same `conn`.)

Add a new endpoint:

```python
@router.put("/{lead_id}/labels")
async def set_lead_labels(
    lead_id: UUID, payload: LeadLabelsUpdate, user: CurrentUser = Depends(current_user)
):
    async with tenant_tx(user.tenant_id) as conn:
        exists = await conn.fetchval("SELECT 1 FROM leads WHERE id = $1", lead_id)
        if not exists:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Lead not found")

        if payload.label_ids:
            valid = await conn.fetch(
                "SELECT id FROM labels WHERE id = ANY($1::uuid[])", payload.label_ids
            )
            if len(valid) != len(set(payload.label_ids)):
                raise HTTPException(status.HTTP_400_BAD_REQUEST, "One or more labels not found")

        await conn.execute("DELETE FROM lead_labels WHERE lead_id = $1", lead_id)
        if payload.label_ids:
            await conn.executemany(
                "INSERT INTO lead_labels (tenant_id, lead_id, label_id) VALUES ($1,$2,$3)",
                [(user.tenant_id, lead_id, lid) for lid in payload.label_ids],
            )
    return ok({"label_ids": payload.label_ids})
```

(RLS on `labels` scopes the `SELECT ... WHERE id = ANY(...)` to this tenant automatically, which is why a foreign-tenant id comes back short and trips the 400 — no explicit `tenant_id` check needed.)

- [ ] **Step 5: Run the test to verify it passes**

Run: `.venv/bin/python tests/test_flow.py`
Expected: all new checks PASS, suite still ends "ALL CHECKS PASSED".

- [ ] **Step 6: Commit**

```bash
git add backend/app/models/schemas.py backend/app/routers/leads.py backend/tests/test_flow.py
git commit -m "feat: let a lead's labels be set and listed"
```

---

## Task 4: Backend — broaden Call History (`list_recordings`): filters + labels, drop the recording-only filter

**Files:**
- Modify: `backend/app/routers/recordings.py:28-59`
- Modify: `backend/tests/test_flow.py`

**Interfaces:**
- Consumes: `fetch_labels_by_lead` (Task 2).
- Produces: `GET /api/recordings` gains query params `status: str | None`, `kind: str | None` (`"call"`/`"sms"`), `date_from: date | None`, `date_to: date | None`; drops the implicit "has a recording" requirement; each row gains `"kind"` and `"labels"`; `"audio_url"` is omitted (not `null`) when the contact has no recording.

- [ ] **Step 1: Write the failing test in `backend/tests/test_flow.py`**

```python
r = client.get("/api/recordings", headers=hdr)
before = len(r.json()["data"])

r = client.get("/api/recordings?kind=sms", headers=hdr)
check("kind=sms filter returns only texts", all(c["kind"] == "sms" for c in r.json()["data"]), r.json())

r = client.get("/api/recordings?status=lost", headers=hdr)
check("status filter returns only that status", all(c["lead_status"] == "lost" for c in r.json()["data"]), r.json())

r = client.get("/api/recordings?date_from=2099-01-01", headers=hdr)
check("a date range with no matches returns an empty list, not an error", r.status_code == 200 and r.json()["data"] == [], r.json())

r = client.get("/api/recordings", headers=hdr)
check("recordings now include contacts with no recording_url", len(r.json()["data"]) >= before, r.json())
row = r.json()["data"][0]
check("each row carries kind and labels", "kind" in row and "labels" in row, row)
```

(These assume the existing seed/fixture data from earlier in `test_flow.py` includes at least one `sms` contact and one non-`"lost"`-only mix — check what the file's existing seed inserts; if it only seeds calls, add one `sms` contact via the existing Twilio SMS webhook helper `post_twilio` earlier in the file, the same way the existing seed creates calls, before this section.)

- [ ] **Step 2: Run it to verify it fails**

Run: `.venv/bin/python tests/test_flow.py`
Expected: FAIL — `kind` isn't a recognized filter yet (either ignored, giving back the wrong rows, or a 422 if a stray param rejection exists; either way the assertions on `row["kind"]` fail with a `KeyError` first, since `kind` isn't selected yet).

- [ ] **Step 3: Implement in `backend/app/routers/recordings.py`**

```python
from datetime import date
...
from app.routers.labels import fetch_labels_by_lead

@router.get("")
async def list_recordings(
    user: CurrentUser = Depends(current_user),
    campaign_id: UUID | None = None,
    status: str | None = None,
    kind: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    limit: int = Query(default=100, le=500, ge=1),
    offset: int = Query(default=0, ge=0),
):
    args: list = []
    where = []
    if campaign_id:
        args.append(campaign_id)
        where.append(f"c.campaign_id = ${len(args)}")
    if status:
        args.append(status)
        where.append(f"l.status = ${len(args)}")
    if kind:
        args.append(kind)
        where.append(f"c.kind = ${len(args)}")
    if date_from:
        args.append(date_from)
        where.append(f"c.occurred_at >= ${len(args)}")
    if date_to:
        args.append(date_to)
        where.append(f"c.occurred_at < ${len(args)} + interval '1 day'")
    clause = f"WHERE {' AND '.join(where)}" if where else ""

    args.extend([limit, offset])
    async with tenant_tx(user.tenant_id) as conn:
        rows = await conn.fetch(
            f"""
            SELECT c.id, c.kind, c.occurred_at, c.duration_seconds, c.was_answered,
                   c.recording_url, c.lead_id, l.phone_e164, l.status AS lead_status,
                   c.campaign_id, ca.name AS campaign_name,
                   n.phone_e164 AS tracking_number
            FROM contacts c
            JOIN leads l      ON l.id = c.lead_id
            JOIN campaigns ca ON ca.id = c.campaign_id
            LEFT JOIN tracking_numbers n ON n.id = c.tracking_number_id
            {clause}
            ORDER BY c.occurred_at DESC
            LIMIT ${len(args) - 1} OFFSET ${len(args)}
            """,
            *args,
        )
        labels_by_lead = await fetch_labels_by_lead(conn, [r["lead_id"] for r in rows])

    out = []
    for r in rows:
        d = dict(r)
        has_recording = d.pop("recording_url") is not None
        if has_recording:
            d["audio_url"] = audio_url(d["id"])
        d["labels"] = labels_by_lead.get(d["lead_id"], [])
        out.append(d)
    return ok(out)
```

`status` as a parameter name shadows the imported `fastapi.status` module used elsewhere in this file (e.g. `status.HTTP_404_NOT_FOUND` in `stream_audio`) — keep that usage in the other endpoint working by referring to it only inside functions that don't have a `status` parameter (already true; `stream_audio` and `bulk_delete` don't take a `status` query param).

- [ ] **Step 4: Run the test to verify it passes**

Run: `.venv/bin/python tests/test_flow.py`
Expected: all new checks PASS, suite still ends "ALL CHECKS PASSED".

- [ ] **Step 5: Commit**

```bash
git add backend/app/routers/recordings.py backend/tests/test_flow.py
git commit -m "feat: filter and broaden call history, attach labels"
```

---

## Task 5: Frontend — `api.ts` types and client methods

**Files:**
- Modify: `frontend/src/api.ts`

**Interfaces:**
- Produces: `export interface Label { id: string; name: string; color: string }`; `export const LABEL_COLORS: readonly string[]`; `api.labels()`, `api.createLabel(name, color)`, `api.deleteLabel(id)`, `api.setLeadLabels(leadId, labelIds)`; `Lead`, `LeadDetail`, `Recording` gain `labels: Label[]`; `Recording` gains `kind: "call" | "sms"` and `audio_url?: string` (now optional); `api.recordings(params)` accepts `status`, `kind`, `date_from`, `date_to` alongside the existing `campaign_id`.

- [ ] **Step 1: Add the `Label` type and `LABEL_COLORS` constant**

Place near the top of the type-exports region (after `LeadStatus`):

```typescript
export type Label = { id: string; name: string; color: string };

export const LABEL_COLORS = [
  "#2563eb", "#0f9d58", "#d97706", "#dc2626",
  "#7c3aed", "#0891b2", "#db2777", "#64748b",
] as const;
```

- [ ] **Step 2: Extend `Recording`, `Lead`, `LeadDetail`**

In `Recording`: add `kind: "call" | "sms";` and `labels: Label[];`, and change `audio_url: string;` to `audio_url?: string;`.
In `Lead`: add `labels: Label[];`.
(`LeadDetail extends Lead`, so it inherits `labels` automatically — no change needed there.)

- [ ] **Step 3: Widen `recordings()`'s params and add the label methods**

```typescript
  recordings: (params: {
    campaign_id?: string; status?: string; kind?: string;
    date_from?: string; date_to?: string;
  } = {}) => request<Recording[]>(`/recordings${toQuery(params)}`),
```

Add alongside the other `api` methods:

```typescript
  labels: () => request<Label[]>("/labels"),
  createLabel: (name: string, color: string) =>
    request<Label>("/labels", { method: "POST", body: JSON.stringify({ name, color }) }),
  deleteLabel: (id: string) => request<{ id: string }>(`/labels/${id}`, { method: "DELETE" }),
  setLeadLabels: (leadId: string, labelIds: string[]) =>
    request<{ label_ids: string[] }>(`/leads/${leadId}/labels`, {
      method: "PUT",
      body: JSON.stringify({ label_ids: labelIds }),
    }),
```

- [ ] **Step 4: Verify the project still builds**

Run: `cd frontend && npm run build`
Expected: succeeds (these are additive type/client changes; nothing consumes them yet, so nothing should break).

- [ ] **Step 5: Commit**

```bash
git add frontend/src/api.ts
git commit -m "feat: add label types and client methods"
```

---

## Task 6: Frontend — `StatusPicker` component

**Files:**
- Create: `frontend/src/components/ui/StatusPicker.tsx`

**Interfaces:**
- Produces: `StatusPicker({ value, onChange, disabled }: { value: LeadStatus; onChange: (s: LeadStatus) => void; disabled?: boolean })` — Task 7 wires this into Leads and Call History rows.

- [ ] **Step 1: Implement the component**

A native `<select>`, styled like the project's other inline selects (e.g. the campaign filter `<select>` in `Recordings.tsx`), listing the same three values `LeadDetail.tsx` already uses (`new`, `qualified`, `lost`), each capitalized the same way (`s[0].toUpperCase() + s.slice(1)`). `onChange` fires with the new `LeadStatus`; the component holds no state of its own — the caller owns the status value and what happens after the call succeeds or fails, same division of responsibility as `Toggle`.

- [ ] **Step 2: Verify the project still builds**

Run: `cd frontend && npm run build`
Expected: succeeds (not imported anywhere yet).

- [ ] **Step 3: Commit**

```bash
git add frontend/src/components/ui/StatusPicker.tsx
git commit -m "feat: add StatusPicker component"
```

---

## Task 7: Frontend — `LabelChips` component (display + add/remove popover)

**Files:**
- Create: `frontend/src/components/ui/LabelChips.tsx`

**Interfaces:**
- Consumes: `Label`, `LABEL_COLORS` (`../../api`).
- Produces: `LabelChips({ leadLabels, allLabels, onChange }: { leadLabels: Label[]; allLabels: Label[]; onChange: (labelIds: string[]) => void })` — Task 8 and Task 9 wire this into Leads and Call History rows, passing the full tenant label catalog as `allLabels` (loaded once per page, not per row) and that row's own `leadLabels`.

- [ ] **Step 1: Implement the component**

Renders `leadLabels` as small colored chips (background = `color + "1a"` for a ~10% tint, text/border = `color`, matching the soft-bg/solid-text pattern `StatusBadge` already uses) plus a small "+" button. Clicking "+" opens an anchored checklist popover (`position: absolute`, a `useRef` + a `mousedown` document listener to close on outside-click, no new dependency — there's no existing lightweight popover in this codebase to reuse; `AddNumberWizard`'s full-screen modal is for a heavier flow and isn't a fit here) listing every label in `allLabels` with a checkbox, checked if present in `leadLabels`. Toggling a checkbox calls `onChange` with the full resulting id list (the parent decides when/how to call the API — see Task 8).

- [ ] **Step 2: Verify the project still builds**

Run: `cd frontend && npm run build`
Expected: succeeds (not imported anywhere yet).

- [ ] **Step 3: Commit**

```bash
git add frontend/src/components/ui/LabelChips.tsx
git commit -m "feat: add LabelChips component"
```

---

## Task 8: Frontend — inline status + labels on the Leads page

**Files:**
- Modify: `frontend/src/pages/Leads.tsx`

**Interfaces:**
- Consumes: `StatusPicker` (Task 6), `LabelChips` (Task 7), `api.setLeadStatus` (existing), `api.setLeadLabels`, `api.labels` (Task 5).

- [ ] **Step 1: Load the label catalog**

Add `const { data: allLabels } = useLoad(() => api.labels(), []);` alongside the existing `rows` load. Use `allLabels ?? []` wherever it's passed down, so a still-loading catalog doesn't crash the chip picker.

- [ ] **Step 2: Replace the read-only Status column**

Where the Status column currently renders `<StatusBadge status={r.status} />`, render `<StatusPicker value={r.status} onChange={(s) => changeStatus(r.id, s)} />` instead. Implement:

```typescript
async function changeStatus(leadId: string, status: LeadStatus) {
  try {
    await api.setLeadStatus(leadId, status);
    setData((prev) => prev?.map((r) => (r.id === leadId ? { ...r, status } : r)) ?? prev);
  } catch (e) {
    setMutationError(e instanceof Error ? e.message : "Could not update status");
  }
}
```

(`setData` is `useLoad`'s setter, as already used in `LeadDetail.tsx`.)

- [ ] **Step 3: Add a Labels column**

New `<Th>Labels</Th>` / `<Td>` rendering `<LabelChips leadLabels={r.labels} allLabels={allLabels ?? []} onChange={(ids) => changeLabels(r.id, ids)} />`. Implement:

```typescript
async function changeLabels(leadId: string, labelIds: string[]) {
  try {
    await api.setLeadLabels(leadId, labelIds);
    const next = (allLabels ?? []).filter((l) => labelIds.includes(l.id));
    setData((prev) => prev?.map((r) => (r.id === leadId ? { ...r, labels: next } : r)) ?? prev);
  } catch (e) {
    setMutationError(e instanceof Error ? e.message : "Could not update labels");
  }
}
```

(Reuses the already-loaded `allLabels` to build the new chip list locally, instead of a second round trip.)

- [ ] **Step 4: Manual verification**

Build (`npm run build`), then in the browser preview: open Leads, change a row's status via the new picker and confirm the badge/pill updates without navigating away and the change still shows after a refresh; open the labels "+" popover, toggle a label, confirm the chip appears/disappears and survives a refresh.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/pages/Leads.tsx
git commit -m "feat: inline status and labels on the Leads page"
```

---

## Task 9: Frontend — Call History page (rename, filters, inline status + labels, kind column)

**Files:**
- Modify: `frontend/src/pages/Recordings.tsx`
- Modify: `frontend/src/components/layout/Sidebar.tsx`

**Interfaces:**
- Consumes: `StatusPicker` (Task 6), `LabelChips` (Task 7), `api.labels`, `api.recordings` (now with filters), `api.setLeadStatus`, `api.setLeadLabels`.

- [ ] **Step 1: Rename in the sidebar**

In `Sidebar.tsx`, change the nav item's label text from "Recordings" to "Call History" (keep its `to="/recordings"` — the spec deliberately keeps the route stable).

- [ ] **Step 2: Update page copy and add filter state**

Change the `<h1>` to "Call History" and the description paragraph to something like "Every call and text, across every campaign." Add state for the new filters (`status`, `kind`, `date_from`, `date_to`) alongside the existing `campaignId`, and pass them all into `useLoad(() => api.recordings({...}), [campaignId, status, kind, date_from, date_to])` so any filter change reloads the list, same pattern the existing `campaignId` dependency already uses.

- [ ] **Step 3: Add filter controls to the toolbar row**

Next to the existing campaign `<select>`: a Status `<select>` (All / New / Qualified / Lost), a Kind `<select>` (All / Calls / Texts), and two `<input type="date">` fields (From / To) — same styling class as the existing campaign select.

- [ ] **Step 4: Add a Type column, make Status/Labels interactive, make Recording optional**

New `<Th>Type</Th>` / `<Td>{r.kind === "call" ? "Call" : "Text"}</Td>` (same wording `LeadDetail.tsx` already uses). Status column becomes `<StatusPicker value={r.lead_status} onChange={(s) => changeStatus(r)} />`; add a Labels column with `<LabelChips .../>`, same pattern as Task 8 but updating by `lead_id` — **critically, since several rows can share one `lead_id`, update every matching row, not just the clicked one:**

```typescript
async function changeStatus(leadId: string, status: LeadStatus) {
  try {
    await api.setLeadStatus(leadId, status);
    setData((prev) => prev?.map((r) => (r.lead_id === leadId ? { ...r, lead_status: status } : r)) ?? prev);
  } catch (e) {
    setMutationError(e instanceof Error ? e.message : "Could not update status");
  }
}
```

(Same `r.lead_id === leadId` broadcast for `changeLabels`.) The Recording column becomes `{r.audio_url ? <AudioPlayer url={r.audio_url} /> : <span className="text-t-muted">—</span>}`.

- [ ] **Step 5: Manual verification**

Build, then in the browser preview: confirm the sidebar now says "Call History", the page lists contacts with no recording (shown with "—"), each filter narrows the list and an unmatched combination shows the existing empty state (not an error), and changing status/labels from a row updates every row sharing that lead.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/pages/Recordings.tsx frontend/src/components/layout/Sidebar.tsx
git commit -m "feat: turn Recordings into a filterable Call History dashboard"
```

---

## Task 10: Frontend — Settings → Labels tab

**Files:**
- Modify: `frontend/src/pages/Settings.tsx`

**Interfaces:**
- Consumes: `api.labels`, `api.createLabel`, `api.deleteLabel`, `LABEL_COLORS` (`../api`), `useAuth` (for `user.role`).

- [ ] **Step 1: Add the tab**

Add `"labels"` to the `Tab` union. Add `["labels", "Labels"]` to the always-visible tabs array (not inside the `isOwner`-gated block — any signed-in user can see existing labels). Add `{tab === "labels" && <LabelsTab />}` alongside the other tab renders.

- [ ] **Step 2: Implement `LabelsTab()`**

Modeled on `CampaignsTab`'s shape: `useLoad(() => api.labels(), [])` for the list; `const isAdmin = user?.role === "owner" || user?.role === "admin";` (reuse the existing `useAuth()` import already in this file). Render the list as colored chips with a delete "×" next to each, visible only when `isAdmin`. Below the list, when `isAdmin`, a small inline form: a text input for the name and 8 clickable color swatches (from `LABEL_COLORS`) to pick one, a "Add a label" submit button. Plain-English copy throughout, e.g.:

> "Labels let you tag a lead with anything useful to your team — no answer, needs a callback, wrong number, whatever works for you."

- [ ] **Step 3: Wire create/delete**

```typescript
async function create(e: FormEvent) {
  e.preventDefault();
  setBusy(true); setError(null);
  try {
    await api.createLabel(name.trim(), color);
    setName(""); load();
  } catch (err) {
    setError(err instanceof Error ? err.message : "Could not create label");
  } finally { setBusy(false); }
}

async function remove(id: string) {
  if (!confirm("Delete this label? It's removed from every lead that has it. This cannot be undone.")) return;
  try { await api.deleteLabel(id); load(); }
  catch (err) { setError(err instanceof Error ? err.message : "Could not delete label"); }
}
```

- [ ] **Step 4: Manual verification**

Build, then in the browser preview: open Settings → Labels, create a label (confirm it appears immediately), try a duplicate name (confirm the server's "already exists" message shows), delete it (confirm the lead-detail/list chips for leads that had it are gone on next load).

- [ ] **Step 5: Commit**

```bash
git add frontend/src/pages/Settings.tsx
git commit -m "feat: add a Labels tab to Settings"
```

---

## Task 12: Backend — "needs attention" flag and filter on Leads

**Files:**
- Modify: `backend/app/routers/leads.py:14-47`
- Modify: `backend/tests/test_flow.py`

**Interfaces:**
- Produces: `GET /api/leads` rows gain `"needs_attention": bool`; the endpoint gains an optional `needs_attention: bool | None` query param that filters to only flagged (or only unflagged) leads, composing with the existing `campaign_id`/`status` filters.

- [ ] **Step 1: Write the failing test in `backend/tests/test_flow.py`**

```python
missed_lead_id = psql_value(
    "SELECT id FROM leads WHERE phone_e164 = '+15559990001'"
)  # adjust to whatever seed lead the test setup already uses for a missed call;
   # if none exists, insert one the same way the existing seed data does.

r = client.get("/api/leads?needs_attention=true", headers=hdr)
check("needs_attention filter returns only flagged leads",
      all(lead["needs_attention"] for lead in r.json()["data"]), r.json())

r = client.get("/api/leads", headers=hdr)
row = next(x for x in r.json()["data"] if x["id"] == missed_lead_id)
check("a lead whose last contact was a missed call is flagged",
      row["needs_attention"] is True, row)

r = client.get("/api/leads?campaign_id=" + CAMP_A + "&needs_attention=true", headers=hdr)
check("needs_attention composes with campaign_id",
      all(lead["campaign_id"] == CAMP_A for lead in r.json()["data"]), r.json())
```

(Use whatever missed-call fixture the existing seed section already set up for "clear error when Twilio is not connected" or similar sections — check `test_flow.py`'s earlier sections for a contact with `was_answered = false` before inventing new seed data; add one via the existing `post_twilio` voice-webhook helper, with no answer, only if none exists.)

- [ ] **Step 2: Run it to verify it fails**

Run: `.venv/bin/python tests/test_flow.py`
Expected: FAIL with a `KeyError` on `needs_attention` (the column doesn't exist yet).

- [ ] **Step 3: Implement in `backend/app/routers/leads.py`**

Add a module-level constant and use it in both the `SELECT` and an optional `WHERE`:

```python
NEEDS_ATTENTION_SQL = (
    "(l.status = 'new' AND l.last_contact_at < now() - interval '3 days') "
    "OR (lc.kind = 'call' AND lc.was_answered = false)"
)
```

In `list_leads`, add `needs_attention: bool | None = None` to the signature. Join in the lead's most recent contact and select the flag:

```python
    async with tenant_tx(user.tenant_id) as conn:
        rows = await conn.fetch(
            f"""
            SELECT l.id, l.campaign_id, c.name AS campaign_name, l.phone_e164,
                   l.first_contact_at, l.last_contact_at, l.status, l.status_note,
                   count(ct.id)                                        AS contact_count,
                   count(ct.id) FILTER (WHERE ct.kind = 'call')        AS call_count,
                   count(ct.id) FILTER (WHERE ct.kind = 'sms')         AS sms_count,
                   {NEEDS_ATTENTION_SQL} AS needs_attention
            FROM leads l
            JOIN campaigns c ON c.id = l.campaign_id
            LEFT JOIN contacts ct ON ct.lead_id = l.id
            LEFT JOIN LATERAL (
                SELECT kind, was_answered FROM contacts
                WHERE lead_id = l.id ORDER BY occurred_at DESC LIMIT 1
            ) lc ON true
            {clause}
            GROUP BY l.id, c.name, lc.kind, lc.was_answered
            ORDER BY l.last_contact_at DESC
            LIMIT ${{len(args) - 1}} OFFSET ${{len(args)}}
            """,
            *args,
        )
```

Add the filter before `clause` is built:

```python
    if needs_attention is not None:
        args.append(needs_attention)
        where.append(f"({NEEDS_ATTENTION_SQL}) = ${len(args)}")
```

(This `where.append` must run *before* `args.extend([limit, offset])`, same as the existing `campaign_id`/`status_filter` checks — insert it right after those, in the same position in the function.)

- [ ] **Step 4: Run the test to verify it passes**

Run: `.venv/bin/python tests/test_flow.py`
Expected: all new checks PASS, suite still ends "ALL CHECKS PASSED".

- [ ] **Step 5: Commit**

```bash
git add backend/app/routers/leads.py backend/tests/test_flow.py
git commit -m "feat: flag leads that need attention"
```

---

## Task 13: Backend — CSV export for Leads and Call History

**Files:**
- Modify: `backend/app/routers/leads.py`
- Modify: `backend/app/routers/recordings.py`
- Modify: `backend/tests/test_flow.py`

**Interfaces:**
- Produces: `GET /api/leads/export` and `GET /api/recordings/export`, each accepting that router's existing list filters (no `limit`/`offset` — capped internally at 5,000 rows), returning `text/csv` with a `Content-Disposition: attachment; filename="..."` header.

- [ ] **Step 1: Write the failing test in `backend/tests/test_flow.py`**

```python
import csv
import io

r = client.get("/api/leads/export", headers=hdr)
check("leads export responds with CSV", r.status_code == 200 and r.headers["content-type"].startswith("text/csv"), r.headers)
reader = csv.reader(io.StringIO(r.text))
export_rows = list(reader)
check("leads export has a header row and at least one data row", len(export_rows) >= 2, export_rows)

r = client.get("/api/recordings/export", headers=hdr)
check("call history export responds with CSV", r.status_code == 200 and r.headers["content-type"].startswith("text/csv"), r.headers)

r = client.post("/api/labels", headers=hdr, json={"name": "Needs, a comma", "color": "#7c3aed"})
comma_label_id = r.json()["data"]["id"]
lead_id = psql_value("SELECT id FROM leads LIMIT 1")
client.put(f"/api/leads/{lead_id}/labels", headers=hdr, json={"label_ids": [comma_label_id]})
r = client.get("/api/leads/export", headers=hdr)
reader = csv.reader(io.StringIO(r.text))
rows_by_id = {row[0]: row for row in list(reader)[1:]}
check("a label containing a comma doesn't break the CSV's column count",
      len(rows_by_id[lead_id]) == len(export_rows[0]), rows_by_id.get(lead_id))
client.delete(f"/api/labels/{comma_label_id}", headers=hdr)
```

(Reuses `export_rows[0]` from the first check above as the header row to compare column counts against; adjust if section ordering in the file puts them apart.)

- [ ] **Step 2: Run it to verify it fails**

Run: `.venv/bin/python tests/test_flow.py`
Expected: FAIL — 404, `/api/leads/export` doesn't exist yet.

- [ ] **Step 3: Implement in `backend/app/routers/leads.py`**

```python
import csv
import io

@router.get("/export")
async def export_leads(
    user: CurrentUser = Depends(current_user),
    campaign_id: UUID | None = None,
    status_filter: str | None = Query(default=None, alias="status"),
    needs_attention: bool | None = None,
):
    where, args = [], []
    if campaign_id:
        args.append(campaign_id); where.append(f"l.campaign_id = ${len(args)}")
    if status_filter:
        args.append(status_filter); where.append(f"l.status = ${len(args)}")
    if needs_attention is not None:
        args.append(needs_attention); where.append(f"({NEEDS_ATTENTION_SQL}) = ${len(args)}")
    clause = f"WHERE {' AND '.join(where)}" if where else ""

    async with tenant_tx(user.tenant_id) as conn:
        rows = await conn.fetch(
            f"""
            SELECT l.id, l.phone_e164, c.name AS campaign_name, l.status,
                   l.first_contact_at, l.last_contact_at,
                   count(ct.id) FILTER (WHERE ct.kind = 'call') AS call_count,
                   count(ct.id) FILTER (WHERE ct.kind = 'sms')  AS sms_count,
                   {NEEDS_ATTENTION_SQL} AS needs_attention
            FROM leads l
            JOIN campaigns c ON c.id = l.campaign_id
            LEFT JOIN contacts ct ON ct.lead_id = l.id
            LEFT JOIN LATERAL (
                SELECT kind, was_answered FROM contacts
                WHERE lead_id = l.id ORDER BY occurred_at DESC LIMIT 1
            ) lc ON true
            {clause}
            GROUP BY l.id, c.name, lc.kind, lc.was_answered
            ORDER BY l.last_contact_at DESC
            LIMIT 5000
            """,
            *args,
        )
        labels_by_lead = await fetch_labels_by_lead(conn, [r["id"] for r in rows])

    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Lead ID", "Phone", "Campaign", "Status", "Labels",
                "First Contact", "Last Contact", "Calls", "Texts", "Needs Attention"])
    for r in rows:
        labels = ", ".join(l["name"] for l in labels_by_lead.get(r["id"], []))
        w.writerow([str(r["id"]), r["phone_e164"], r["campaign_name"], r["status"], labels,
                    r["first_contact_at"], r["last_contact_at"],
                    r["call_count"], r["sms_count"], r["needs_attention"]])
    return Response(
        content=buf.getvalue(), media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="leads.csv"'},
    )
```

Add `Response` to this file's existing `from fastapi import ...` line.

- [ ] **Step 4: Implement in `backend/app/routers/recordings.py`**

Same shape, reusing `list_recordings`'s existing filter-building logic (campaign_id/status/kind/date_from/date_to) but with `LIMIT 5000` and no `offset`:

```python
@router.get("/export")
async def export_recordings(
    user: CurrentUser = Depends(current_user),
    campaign_id: UUID | None = None,
    status: str | None = None,
    kind: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
):
    # same where/args construction as list_recordings, limit hardcoded to 5000, no offset
    ...
    w.writerow(["When", "Homeowner", "Campaign", "Type", "Length (seconds)",
                "Answered", "Status", "Labels"])
    for r in rows:
        ...
    return Response(
        content=buf.getvalue(), media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="call-history.csv"'},
    )
```

(The implementer copies `list_recordings`'s filter-building block rather than refactoring it out — these two functions build similar but not identical `WHERE` clauses, `list_recordings` also needs `limit`/`offset` for pagination that `export_recordings` doesn't, so a shared helper would take more parameters than it saves lines. Revisit only if a third caller ever needs the same filters.)

- [ ] **Step 5: Run the test to verify it passes**

Run: `.venv/bin/python tests/test_flow.py`
Expected: all new checks PASS, suite still ends "ALL CHECKS PASSED".

- [ ] **Step 6: Commit**

```bash
git add backend/app/routers/leads.py backend/app/routers/recordings.py backend/tests/test_flow.py
git commit -m "feat: add CSV export for leads and call history"
```

---

## Task 14: Frontend — "needs attention" badge and filter on Leads

**Files:**
- Modify: `frontend/src/api.ts` (`Lead` gains `needs_attention: boolean`; `api.leads()` params gain `needs_attention?: boolean`)
- Modify: `frontend/src/pages/Leads.tsx`

**Interfaces:**
- Consumes: Task 12's `needs_attention` field and filter.

- [ ] **Step 1: Extend `api.ts`**

Add `needs_attention: boolean;` to the `Lead` interface. Widen `leads()`'s params type to add `needs_attention?: boolean` and pass it through `toQuery` the same way the existing params do (note `toQuery` expects string values — convert with `String(needs_attention)` when present, same as any other boolean query param in this codebase would need to be).

- [ ] **Step 2: Add the filter toggle and badge**

Add a small toggle/checkbox next to the existing status-filter tabs, labeled "Needs attention", wired into the same `useLoad` dependency array as the other Leads filters. On a flagged row (`r.needs_attention`), show a small warning indicator (a dot or short badge, e.g. amber, with an accessible label like "Needs attention") next to the homeowner's phone number — reuse the same visual weight as `StatusBadge` rather than inventing a new badge style from scratch.

- [ ] **Step 3: Manual verification**

Build, then confirm in the browser: the "Needs attention" toggle narrows the list, a flagged row shows its badge, and toggling the filter off alongside an existing status filter still respects both.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/api.ts frontend/src/pages/Leads.tsx
git commit -m "feat: flag and filter leads that need attention"
```

---

## Task 15: Frontend — Export CSV buttons

**Files:**
- Modify: `frontend/src/api.ts` (add a blob-download helper and two export calls)
- Modify: `frontend/src/pages/Leads.tsx`
- Modify: `frontend/src/pages/Recordings.tsx`

**Interfaces:**
- Produces: `api.exportLeadsCsv(params)` and `api.exportRecordingsCsv(params)`, each fetching the matching `/export` route with the Bearer token and triggering a browser download — not returning JSON, so these don't go through the existing `request<T>()` helper.

- [ ] **Step 1: Add a blob-download helper and the two export calls to `api.ts`**

```typescript
async function downloadCsv(path: string, filename: string) {
  const token = getToken();
  const res = await fetch(`/api${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new ApiError(`Export failed (${res.status})`, res.status);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
```

Add to `api`:

```typescript
  exportLeadsCsv: (params: { campaign_id?: string; status?: string; needs_attention?: boolean } = {}) =>
    downloadCsv(`/leads/export${toQuery(params as Record<string, string | undefined>)}`, "leads.csv"),
  exportRecordingsCsv: (params: {
    campaign_id?: string; status?: string; kind?: string; date_from?: string; date_to?: string;
  } = {}) => downloadCsv(`/recordings/export${toQuery(params)}`, "call-history.csv"),
```

- [ ] **Step 2: Add the button to Leads and Call History**

On each page, a small "Export CSV" button near the existing filter controls, calling the matching `api.export*Csv` with that page's *current* filter state (same values already passed into `useLoad`), so the download matches what's on screen. On failure, surface the error the same way the page's other mutation errors already are (`setMutationError` / the existing error state).

- [ ] **Step 3: Manual verification**

Build, then in the browser preview: click Export CSV on Leads with a filter applied, confirm the downloaded file's rows match the filter, open it to confirm commas/labels didn't shift columns; repeat on Call History.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/api.ts frontend/src/pages/Leads.tsx frontend/src/pages/Recordings.tsx
git commit -m "feat: add CSV export to Leads and Call History"
```

---

## Task 16: Polish pass + whole-feature verification

**Files:** `frontend/src/pages/Leads.tsx`, `frontend/src/pages/Recordings.tsx`, `frontend/src/pages/Settings.tsx`, `frontend/src/components/ui/StatusPicker.tsx`, `frontend/src/components/ui/LabelChips.tsx` (visual polish only — no behavior changes)

- [ ] **Step 1: Run `/unslop:unslop` over the new UI**

Run the `unslop` skill against the pages/components touched in Tasks 6-10 and 14-15 (the new StatusPicker, LabelChips, Call History filter bar, Settings Labels tab). Apply whatever spacing/color/detail fixes it recommends that don't conflict with the existing VOS design system (`tokens.css`, `@layer base`) — if a recommendation would require changing a vendored token, skip it and note why instead.

- [ ] **Step 2: Full backend suite**

Run: `cd backend && .venv/bin/python tests/test_flow.py` (background, long timeout)
Expected: "ALL CHECKS PASSED".

- [ ] **Step 3: Full frontend build**

Run: `cd frontend && npm run build`
Expected: succeeds with no type errors.

- [ ] **Step 4: Browser click-through**

Using the running `dashboard`/`api` preview servers: sign in, and walk through every Review Focus item above directly (duplicate label name, deleting an in-use label, the Call History filters, the multi-row same-lead update, a comma in a label breaking CSV, and the needs_attention filter composing with other filters) plus a general pass over Leads, Call History, and Settings → Labels to confirm nothing in the existing untangle-refactor work (useLoad error states, bulk-delete flows) regressed.

- [ ] **Step 5: Report**

Summarize what changed and flag anything found during verification that wasn't anticipated in the plan.
