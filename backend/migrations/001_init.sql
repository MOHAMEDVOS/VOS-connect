-- RESVA Lead Tracking — initial schema
-- Every tenant-scoped table carries tenant_id and is protected by row-level
-- security. The app sets `app.tenant_id` per transaction; policies do the rest,
-- so a forgotten WHERE clause in application code cannot leak across clients.

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

-- ---------------------------------------------------------------- tenants

CREATE TABLE tenants (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name        text NOT NULL,
    slug        citext NOT NULL UNIQUE,
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- Users log in globally by email, then inherit their tenant.
CREATE TABLE users (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    email          citext NOT NULL UNIQUE,
    password_hash  text NOT NULL,
    full_name      text,
    role           text NOT NULL DEFAULT 'member'
                   CHECK (role IN ('owner', 'admin', 'member')),
    is_active      boolean NOT NULL DEFAULT true,
    created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX users_tenant_idx ON users (tenant_id);

-- -------------------------------------------------------------- campaigns

CREATE TABLE campaigns (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name          text NOT NULL,
    list_name     text,
    mailed_at     date,
    -- Denominator for response rate: how many homeowners received the mail.
    mailed_count  integer NOT NULL DEFAULT 0 CHECK (mailed_count >= 0),
    notes         text,
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX campaigns_tenant_idx ON campaigns (tenant_id, created_at DESC);

-- A RESVA-owned number printed on the mail. Forwards to the client's real line.
CREATE TABLE tracking_numbers (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    campaign_id         uuid REFERENCES campaigns(id) ON DELETE SET NULL,
    phone_e164          text NOT NULL UNIQUE,
    destination_e164    text NOT NULL,
    provider            text NOT NULL DEFAULT 'twilio'
                        CHECK (provider IN ('twilio', 'callrail', 'telnyx')),
    provider_number_id  text,
    is_active           boolean NOT NULL DEFAULT true,
    created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tracking_numbers_tenant_idx ON tracking_numbers (tenant_id);
CREATE INDEX tracking_numbers_campaign_idx ON tracking_numbers (campaign_id);

-- ------------------------------------------------------------------ leads

-- One homeowner within one campaign. Re-contacting the same number on the same
-- campaign updates this row rather than creating a duplicate lead.
CREATE TABLE leads (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id          uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    campaign_id        uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    phone_e164         text NOT NULL,
    first_contact_at   timestamptz NOT NULL,
    last_contact_at    timestamptz NOT NULL,
    status             text NOT NULL DEFAULT 'new'
                       CHECK (status IN ('new', 'qualified', 'converted', 'lost')),
    status_note        text,
    status_updated_at  timestamptz,
    status_updated_by  uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at         timestamptz NOT NULL DEFAULT now(),
    UNIQUE (campaign_id, phone_e164)
);
CREATE INDEX leads_tenant_idx ON leads (tenant_id);
CREATE INDEX leads_campaign_status_idx ON leads (campaign_id, status);

-- Audit trail of who moved a lead between statuses and when.
CREATE TABLE lead_status_events (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    lead_id     uuid NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    from_status text,
    to_status   text NOT NULL,
    note        text,
    changed_by  uuid REFERENCES users(id) ON DELETE SET NULL,
    changed_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX lead_status_events_lead_idx ON lead_status_events (lead_id, changed_at DESC);

-- --------------------------------------------------------------- contacts

-- Every individual call or text. (provider, provider_event_id) is the dedupe
-- key -- carriers retry webhooks and will resend the same event.
CREATE TABLE contacts (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    lead_id             uuid NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    campaign_id         uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    tracking_number_id  uuid REFERENCES tracking_numbers(id) ON DELETE SET NULL,
    kind                text NOT NULL CHECK (kind IN ('call', 'sms')),
    direction           text NOT NULL CHECK (direction IN ('inbound', 'outbound')),
    occurred_at         timestamptz NOT NULL,
    -- call only
    duration_seconds    integer,
    recording_url       text,
    was_answered        boolean,
    -- sms only
    body                text,
    -- provenance
    provider            text NOT NULL,
    provider_event_id   text NOT NULL,
    raw                 jsonb,
    created_at          timestamptz NOT NULL DEFAULT now(),
    UNIQUE (provider, provider_event_id)
);
CREATE INDEX contacts_tenant_idx ON contacts (tenant_id);
CREATE INDEX contacts_lead_idx ON contacts (lead_id, occurred_at DESC);
CREATE INDEX contacts_campaign_idx ON contacts (campaign_id, occurred_at DESC);

-- ------------------------------------------------------- row-level security

-- Policies read app.tenant_id, which the app sets with SET LOCAL inside each
-- request transaction. Webhook ingestion runs as the owner role and bypasses
-- these, because a carrier callback has no logged-in user to scope it.
DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'campaigns', 'tracking_numbers', 'leads',
        'lead_status_events', 'contacts', 'users'
    ] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format(
            'CREATE POLICY tenant_isolation ON %I USING '
            '(tenant_id = current_setting(''app.tenant_id'', true)::uuid)', t);
    END LOOP;
END $$;
