import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Phone, Megaphone, Tag, Users, Plug, Clock } from "lucide-react";
import { api, STATUS_COLORS, type CampaignStat, type TrackingNumber, type User } from "../api";
import { useAuth } from "../auth";
import AddNumberWizard from "../components/AddNumberWizard";
import { useBulkDelete } from "../hooks/useBulkDelete";
import { useConfirm } from "../hooks/useConfirm";
import { useLoad } from "../hooks/useLoad";
import { useSelection } from "../hooks/useSelection";
import { BulkActionBar } from "../components/ui/BulkActionBar";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import DatePicker from "../components/ui/DatePicker";
import Select from "../components/ui/Select";
import { Toggle } from "../components/ui/Toggle";
import {
  Card, Empty, ErrorNote, Spinner, Td, Th, fmtPhone,
} from "../components/ui";

type Tab = "numbers" | "campaigns" | "statuses" | "general" | "team" | "integrations";

const TABS: { key: Tab; label: string; icon: ReactNode; ownerOnly?: boolean }[] = [
  { key: "numbers", label: "Tracking numbers", icon: <Phone size={15} /> },
  { key: "campaigns", label: "Campaigns", icon: <Megaphone size={15} /> },
  { key: "statuses", label: "Statuses", icon: <Tag size={15} /> },
  { key: "general", label: "General", icon: <Clock size={15} /> },
  // Team and Integrations are not just hidden -- the server 404s both routes
  // for anyone but the owner account, so there is nothing to fetch even if
  // someone forces a tab open by hand.
  { key: "team", label: "Team", icon: <Users size={15} />, ownerOnly: true },
  { key: "integrations", label: "Integrations", icon: <Plug size={15} />, ownerOnly: true },
];

export default function Settings() {
  const { user } = useAuth();
  const isOwner = !!user?.is_owner;
  const [tab, setTab] = useState<Tab>("numbers");
  // The server enforces this too (403); hiding the controls just stops members
  // from clicking buttons that can only fail.
  const canEdit = user?.role !== "member";

  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-1.5">
        <h1 className="text-[42px] font-light tracking-[0.05em] text-t-primary leading-none">Settings</h1>
        <p className="text-[14px] text-t-secondary">
          Tracking numbers, campaigns, and who can see them.
        </p>
      </div>

      <div className="mt-7 flex flex-wrap gap-5 border-b border-b-subtle">
        {TABS.filter((t) => !t.ownerOnly || isOwner).map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`relative flex items-center gap-2 pb-3 text-[13px] font-medium transition-colors ${
              tab === t.key ? "text-t-primary" : "text-t-muted hover:text-t-secondary"
            }`}
          >
            <span>{t.icon}</span>
            {t.label}
            {tab === t.key && (
              <span className="absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-accent" />
            )}
          </button>
        ))}
      </div>

      <div className="mt-6">
        {tab === "numbers" && <NumbersTab canEdit={canEdit} />}
        {tab === "campaigns" && <CampaignsTab canEdit={canEdit} />}
        {tab === "statuses" && <StatusesTab canEdit={canEdit} />}
        {tab === "general" && <GeneralTab canEdit={canEdit} />}
        {tab === "team" && isOwner && <TeamTab />}
        {tab === "integrations" && isOwner && <IntegrationsTab />}
      </div>
    </div>
  );
}

const INPUT =
  "rounded-lg border border-b-subtle px-3 py-2 text-sm outline-none focus:shadow-[0_0_0_2px_var(--b-focus)]";
const ADMIN_ONLY = "Only admins can change this.";
const BTN =
  "bg-accent text-[var(--t-on-primary)] shadow-[var(--shadow-accent)] hover:bg-[var(--accent-hover)] rounded-md px-4 py-2 text-[13px] font-medium disabled:opacity-50";

/* ------------------------------------------------------------- numbers */

function NumbersTab({ canEdit }: { canEdit: boolean }) {
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [wizard, setWizard] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [toggling, setToggling] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { confirm, dialogProps } = useConfirm();

  const { data, error: loadError, reload: load } = useLoad(
    () => Promise.all([api.numbers(), api.campaignStats()]),
    []
  );
  const [rows, campaigns] = data ?? [null, []];
  const error = loadError || mutationError;

  async function saveDestination(e: FormEvent, id: string) {
    e.preventDefault();
    setSaving(true);
    setMutationError(null);
    try {
      await api.updateNumber(id, { destination_e164: draft });
      setEditing(null);
      load();
    } catch (err) {
      setMutationError(err instanceof Error ? err.message : "Could not update");
    } finally {
      setSaving(false);
    }
  }

  async function toggleField(n: TrackingNumber, field: "record_calls" | "forward_sms") {
    const key = `${n.id}:${field}`;
    setToggling(key);
    try {
      await api.updateNumber(n.id, { [field]: !n[field] });
      load();
    } catch (e) {
      setMutationError(e instanceof Error ? e.message : "Could not update");
    } finally {
      setToggling(null);
    }
  }

  async function release(n: TrackingNumber) {
    if (
      !(await confirm(
        `Release ${fmtPhone(n.phone_e164)}?\n\nTwilio stops billing for it and it ` +
          `stops collecting leads. Past leads keep their history.`
      ))
    )
      return;
    try {
      await api.releaseNumber(n.id);
      load();
    } catch (e) {
      setMutationError(e instanceof Error ? e.message : "Could not release number");
    }
  }

  if (loadError) return <div><ErrorNote message={loadError} /></div>;
  if (!rows) return <div className="flex justify-center py-20"><Spinner size="lg" /></div>;

  return (
    <>
      {error && <div className="mb-4"><ErrorNote message={error} /></div>}

      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-t-muted">
          Numbers printed on your mail. Each one belongs to a campaign.
          {!canEdit && ` ${ADMIN_ONLY}`}
        </p>
        {canEdit && (
          <button onClick={() => setWizard(true)} className={BTN}>
            Add a number
          </button>
        )}
      </div>

      <Card className="overflow-hidden">
        {rows.length === 0 ? (
          <Empty
            title="No tracking numbers yet"
            hint="Add one and attach it to a campaign — leads start collecting immediately."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <Th>Number</Th>
                  <Th>Forwards to</Th>
                  <Th>Campaign</Th>
                  <Th>Options</Th>
                  <Th>Calls / texts</Th>
                  <Th></Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((n) => (
                  <tr key={n.id} className={n.is_active ? "" : "opacity-50"}>
                    <Td>
                      <div className="tabular font-semibold">{fmtPhone(n.phone_e164)}</div>
                      <div className="text-xs text-t-muted">{n.name ?? "—"}</div>
                      {!n.is_active && (
                        <span className="text-xs text-[var(--semantic-error)]">released</span>
                      )}
                    </Td>
                    <Td>
                      {editing === n.id ? (
                        <form onSubmit={(e) => saveDestination(e, n.id)} className="flex items-center gap-2">
                          <input
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            onKeyDown={(e) => e.key === "Escape" && setEditing(null)}
                            aria-label={`Forwarding number for ${fmtPhone(n.phone_e164)}`}
                            className={`${INPUT} w-40`}
                            autoFocus
                          />
                          <button
                            type="submit"
                            disabled={saving}
                            className="text-sm font-medium text-t-primary disabled:opacity-50"
                          >
                            {saving ? "Saving…" : "Save"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditing(null)}
                            className="text-sm text-t-muted hover:text-t-primary"
                          >
                            Cancel
                          </button>
                        </form>
                      ) : !canEdit || !n.is_active ? (
                        <span className="tabular">{fmtPhone(n.destination_e164)}</span>
                      ) : (
                        <button
                          onClick={() => {
                            setEditing(n.id);
                            setDraft(n.destination_e164);
                          }}
                          className="tabular text-left hover:underline"
                          title="Click to change"
                        >
                          {fmtPhone(n.destination_e164)}
                        </button>
                      )}
                    </Td>
                    <Td className="text-t-muted">{n.campaign_name ?? "— unassigned —"}</Td>
                    <Td>
                      <div className="flex flex-col gap-1.5">
                        <label className="flex items-center gap-2 text-xs text-t-secondary">
                          <Toggle
                            checked={n.record_calls}
                            onChange={() => toggleField(n, "record_calls")}
                            disabled={!canEdit || !n.is_active || toggling === `${n.id}:record_calls`}
                            label={`Recording for ${fmtPhone(n.phone_e164)}`}
                          />
                          Recording
                        </label>
                        <label className="flex items-center gap-2 text-xs text-t-secondary">
                          <Toggle
                            checked={n.forward_sms}
                            onChange={() => toggleField(n, "forward_sms")}
                            disabled={!canEdit || !n.is_active || toggling === `${n.id}:forward_sms`}
                            label={`SMS relay for ${fmtPhone(n.phone_e164)}`}
                          />
                          SMS relay
                        </label>
                        {n.whisper_message && <Pill>whisper</Pill>}
                      </div>
                    </Td>
                    <Td className="tabular text-t-muted">{n.contact_count ?? 0}</Td>
                    <Td>
                      {canEdit && n.is_active && (
                        <button
                          onClick={() => release(n)}
                          className="text-sm text-[var(--semantic-error)] hover:underline"
                        >
                          Release
                        </button>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {wizard && (
        <AddNumberWizard
          campaigns={campaigns}
          onClose={() => setWizard(false)}
          onDone={() => {
            setWizard(false);
            load();
          }}
        />
      )}
      <ConfirmDialog {...dialogProps} />
    </>
  );
}

function Pill({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-full bg-[var(--surface-soft)] px-2 py-0.5 text-xs text-t-secondary">
      {children}
    </span>
  );
}

/* ----------------------------------------------------------- campaigns */

function CampaignsTab({ canEdit }: { canEdit: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: "", list_name: "", mailed_at: "", mailed_count: "" });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState({ name: "", list_name: "", mailed_at: "", mailed_count: "" });
  const [saving, setSaving] = useState(false);

  const { data: rows, error: loadError, reload: load } = useLoad(() => api.campaignStats(), []);

  const ids = useMemo(() => (rows ?? []).map((c) => c.id), [rows]);
  const { selected, toggle, toggleAll, clear, allSelected } = useSelection(ids);
  const { confirm, dialogProps } = useConfirm();

  const { deleting, execute: deleteSelected } = useBulkDelete(
    api.bulkDeleteCampaigns,
    (n) =>
      `Delete ${n} campaign${n === 1 ? "" : "s"}? This permanently removes its leads and ` +
      `call/text history. This cannot be undone. A campaign with an active tracking number ` +
      `is skipped -- release the number first.`,
    setError,
    (res) => {
      if (res.blocked.length > 0) {
        setError(
          `${res.blocked.length} campaign${res.blocked.length === 1 ? "" : "s"} ` +
            `${res.blocked_reason ?? "could not be deleted."}`
        );
      }
      clear();
      setEditingId(null);
      load();
    },
    confirm
  );

  function startEdit(c: CampaignStat) {
    setEditingId(c.id);
    setEditDraft({
      name: c.name,
      list_name: c.list_name ?? "",
      mailed_at: c.mailed_at ?? "",
      mailed_count: String(c.mailed_count),
    });
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingId) return;
    setSaving(true);
    setError(null);
    try {
      await api.updateCampaign(editingId, {
        name: editDraft.name.trim(),
        list_name: editDraft.list_name.trim() || null,
        mailed_at: editDraft.mailed_at || null,
        mailed_count: Number(editDraft.mailed_count) || 0,
      });
      setEditingId(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update campaign");
    } finally {
      setSaving(false);
    }
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.createCampaign({
        name: form.name.trim(),
        list_name: form.list_name.trim() || null,
        mailed_at: form.mailed_at || null,
        mailed_count: Number(form.mailed_count) || 0,
      });
      setForm({ name: "", list_name: "", mailed_at: "", mailed_count: "" });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create campaign");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {(loadError || error) && <div className="mb-4"><ErrorNote message={loadError || error!} /></div>}

      {!canEdit && <p className="mb-4 text-sm text-t-muted">{ADMIN_ONLY}</p>}
      {canEdit && <Card className="p-5">
        <h2 className="text-[15px] font-semibold text-t-primary">
          New campaign
        </h2>
        <form onSubmit={create} className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Name</span>
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Spring Mailer — Maricopa County"
              className={INPUT}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">List name</span>
            <input
              value={form.list_name}
              onChange={(e) => setForm({ ...form, list_name: e.target.value })}
              placeholder="AZ absentee owners"
              className={INPUT}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Date mailed</span>
            <DatePicker
              value={form.mailed_at}
              onChange={(v) => setForm({ ...form, mailed_at: v })}
              placeholder="Pick the day it went out"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">How many homeowners mailed</span>
            <input
              type="number"
              min="0"
              value={form.mailed_count}
              onChange={(e) => setForm({ ...form, mailed_count: e.target.value })}
              placeholder="4200"
              className={INPUT}
            />
            <span className="text-xs text-t-muted">
              Response rate is leads ÷ this number. Without it there is no rate.
            </span>
          </label>
          <div className="sm:col-span-2">
            <button type="submit" disabled={busy} className={BTN}>
              {busy ? "Creating…" : "Create campaign"}
            </button>
          </div>
        </form>
      </Card>}

      {canEdit && <div className="mt-4 flex items-center justify-end gap-3">
        {rows && rows.length > 0 && (
          <button
            onClick={toggleAll}
            className="text-[13px] font-medium text-t-secondary hover:text-t-primary transition-colors"
          >
            {allSelected ? "Clear all" : "Select all"}
          </button>
        )}
        <BulkActionBar
          count={selected.size}
          onClear={clear}
          onDelete={() => deleteSelected([...selected])}
          deleting={deleting}
          noun="campaign"
        />
      </div>}

      <Card className="mt-2 overflow-hidden">
        {!rows ? (
          <Spinner />
        ) : rows.length === 0 ? (
          <Empty title="No campaigns yet" />
        ) : (
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <Th>Campaign</Th>
                <Th>List</Th>
                <Th>Mailed</Th>
                <Th>Volume</Th>
                <Th>Leads</Th>
                <Th></Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) =>
                editingId === c.id ? (
                  <tr key={c.id} className="bg-[var(--accent-muted)]">
                    <Td colSpan={5}>
                      <form
                        onSubmit={saveEdit}
                        className="flex flex-wrap items-end gap-2.5 py-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <label className="flex flex-col gap-1">
                          <span className="text-[11px] text-t-muted">Name</span>
                          <input
                            required
                            autoFocus
                            value={editDraft.name}
                            onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
                            className={`${INPUT} w-48`}
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="text-[11px] text-t-muted">List</span>
                          <input
                            value={editDraft.list_name}
                            onChange={(e) => setEditDraft({ ...editDraft, list_name: e.target.value })}
                            className={`${INPUT} w-40`}
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="text-[11px] text-t-muted">Date mailed</span>
                          <DatePicker
                            value={editDraft.mailed_at}
                            onChange={(v) => setEditDraft({ ...editDraft, mailed_at: v })}
                            className="w-36"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="text-[11px] text-t-muted">Volume</span>
                          <input
                            type="number"
                            min="0"
                            value={editDraft.mailed_count}
                            onChange={(e) => setEditDraft({ ...editDraft, mailed_count: e.target.value })}
                            className={`${INPUT} w-24`}
                          />
                        </label>
                        <div className="flex items-center gap-2.5 pb-0.5">
                          <button type="submit" disabled={saving} className={BTN}>
                            {saving ? "Saving…" : "Save"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded-md border border-b-subtle px-3 py-1.5 text-[13px] font-medium text-t-secondary hover:bg-[var(--hover-overlay)]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={deleting}
                            onClick={() => deleteSelected([c.id])}
                            className="ml-1 text-[13px] font-medium text-[var(--semantic-error)] hover:underline disabled:opacity-50"
                          >
                            {deleting ? "Deleting…" : "Delete"}
                          </button>
                        </div>
                      </form>
                    </Td>
                  </tr>
                ) : (
                  <tr
                    key={c.id}
                    onClick={canEdit ? () => toggle(c.id) : undefined}
                    className={`transition-colors ${
                      canEdit ? "cursor-pointer hover:bg-[var(--hover-overlay)]" : ""
                    } ${selected.has(c.id) ? "bg-[var(--accent-muted)]" : ""}`}
                  >
                    <Td className="font-medium">{c.name}</Td>
                    <Td className="text-t-muted">{c.list_name ?? "—"}</Td>
                    <Td className="text-t-muted">{c.mailed_at ?? "—"}</Td>
                    <Td className="tabular">{c.mailed_count.toLocaleString()}</Td>
                    <Td className="tabular font-semibold">{c.leads}</Td>
                    <Td>
                      {canEdit && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            startEdit(c);
                          }}
                          className="text-[13px] font-medium text-t-primary hover:underline"
                        >
                          Edit
                        </button>
                      )}
                    </Td>
                  </tr>
                )
              )}
            </tbody>
          </table>
        )}
      </Card>
      <ConfirmDialog {...dialogProps} />
    </>
  );
}

/* ---------------------------------------------------------------- team */

/* ------------------------------------------------------------- general */

function GeneralTab({ canEdit }: { canEdit: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const { data, error: loadError, setData } = useLoad(() => api.settings(), []);
  // supportedValuesOf is in every current browser; the server re-checks the name anyway.
  const zones: string[] = (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf("timeZone");

  async function change(timezone: string) {
    setError(null);
    setSaved(false);
    try {
      setData(await api.updateTimezone(timezone));
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the time zone");
    }
  }

  return (
    <>
      {(loadError || error) && <div className="mb-4"><ErrorNote message={loadError || error!} /></div>}
      <Card className="max-w-xl p-5">
        <h2 className="text-[15px] font-semibold text-t-primary">Time zone</h2>
        <p className="mt-1 text-[13px] text-t-secondary">
          Charts and date ranges use this clock, so a call at 8pm counts as evening, not as tomorrow.
        </p>
        {data && (
          <div className="mt-3">
            <Select
              value={data.timezone}
              disabled={!canEdit}
              onChange={change}
              ariaLabel="Time zone"
              options={(zones.includes(data.timezone) ? zones : [data.timezone, ...zones]).map((z) => ({
                value: z,
                label: z.replace(/_/g, " "),
              }))}
            />
          </div>
        )}
        {!canEdit && <p className="mt-2 text-[12px] text-t-muted">{ADMIN_ONLY}</p>}
        {saved && <p className="mt-2 text-[12px] text-t-muted">Saved.</p>}
      </Card>
    </>
  );
}

/* ------------------------------------------------------------ statuses */

function StatusesTab({ canEdit }: { canEdit: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [color, setColor] = useState<string>(STATUS_COLORS[0]);
  const { confirm, dialogProps } = useConfirm();

  const { data: rows, error: loadError, reload: load } = useLoad(() => api.leadStatuses(), []);

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.createLeadStatus(name.trim(), color);
      setName("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add status");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string, label: string) {
    if (!(await confirm(`Delete the "${label}" status? Leads using it must be moved first.`))) return;
    try {
      await api.deleteLeadStatus(id);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete status");
    }
  }

  return (
    <>
      {(loadError || error) && <div className="mb-4"><ErrorNote message={loadError || error!} /></div>}

      {!canEdit && <p className="mb-4 text-sm text-t-muted">{ADMIN_ONLY}</p>}
      {canEdit && <Card className="p-5">
        <h2 className="text-[15px] font-semibold text-t-primary">
          Add a status
        </h2>
        <p className="mt-1 text-[13px] text-t-secondary">
          New / Interested / Not interested always exist and drive your interested rate.
          Anything you add here is just an extra outcome to choose from, like
          "Not interested" or "Maybe later" -- it never affects that rate.
        </p>
        <form onSubmit={add} className="mt-4 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Name</span>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Not interested"
              className={INPUT}
            />
          </label>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Color</span>
            <div className="flex items-center gap-1.5 py-2">
              {STATUS_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Use color ${c}`}
                  onClick={() => setColor(c)}
                  className="h-6 w-6 rounded-full"
                  style={{
                    background: c,
                    outline: color === c ? "2px solid var(--b-focus)" : "none",
                    outlineOffset: "2px",
                  }}
                />
              ))}
            </div>
          </div>
          <button type="submit" disabled={busy} className={BTN}>
            {busy ? "Adding…" : "Add status"}
          </button>
        </form>
      </Card>}

      <Card className="mt-4 overflow-hidden">
        {!rows ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : rows.length === 0 ? (
          <Empty title="No custom statuses yet" hint={canEdit ? "Add one above." : undefined} />
        ) : (
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <Th>Name</Th>
                <Th></Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id}>
                  <Td className="font-medium">
                    <span
                      className="mr-2 inline-block h-2.5 w-2.5 rounded-full"
                      style={{ background: s.color }}
                    />
                    {s.name}
                  </Td>
                  <Td>
                    {canEdit && (
                      <button
                        onClick={() => remove(s.id, s.name)}
                        className="text-sm text-[var(--semantic-error)] hover:underline"
                      >
                        Delete
                      </button>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <ConfirmDialog {...dialogProps} />
    </>
  );
}

function TeamTab() {
  const { user: me } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ email: "", full_name: "", role: "member" });
  const { confirm, dialogProps } = useConfirm();

  const { data: rows, error: loadError, reload: load } = useLoad(() => api.users(), []);

  async function invite(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.inviteUser({
        email: form.email.trim(),
        full_name: form.full_name.trim() || undefined,
        role: form.role,
      });
      setForm({ email: "", full_name: "", role: "member" });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add user");
    } finally {
      setBusy(false);
    }
  }

  async function remove(u: User) {
    if (!(await confirm(`Remove ${u.email}? They will no longer be able to sign in.`))) return;
    try {
      await api.removeUser(u.id);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove user");
    }
  }

  return (
    <>
      {(loadError || error) && <div className="mb-4"><ErrorNote message={loadError || error!} /></div>}

      <Card className="p-5">
        <h2 className="text-[15px] font-semibold text-t-primary">
          Add someone
        </h2>
        <p className="mt-1 text-[13px] text-t-secondary">
          They sign in with Google using this exact email address — there is no
          password. They join your account only and can never see another
          client's leads, and only you see this tab.
        </p>
        <form onSubmit={invite} className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Google email</span>
            <input
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="name@gmail.com"
              className={INPUT}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Name</span>
            <input
              value={form.full_name}
              onChange={(e) => setForm({ ...form, full_name: e.target.value })}
              className={INPUT}
            />
          </label>
          <label className="flex flex-col gap-1.5 sm:col-span-2">
            <span className="text-sm font-medium">Role</span>
            <Select
              value={form.role}
              onChange={(v) => setForm({ ...form, role: v })}
              options={[
                { value: "member", label: "Member — can view and set lead outcomes" },
                { value: "admin", label: "Admin — can also buy numbers and edit campaigns" },
              ]}
            />
          </label>
          <div className="sm:col-span-2">
            <button type="submit" disabled={busy} className={BTN}>
              {busy ? "Adding…" : "Add user"}
            </button>
          </div>
        </form>
      </Card>

      <Card className="mt-4 overflow-hidden">
        {(() => {
          // Your own row never shows here -- this list is for managing other
          // people's access, not for looking at your own account.
          const others = rows?.filter((u) => u.id !== me?.id) ?? null;

          if (!others) return <Spinner />;
          if (others.length === 0)
            return <Empty title="No one else has access yet" hint="Add someone above." />;

          return (
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <Th>Email</Th>
                  <Th>Name</Th>
                  <Th>Role</Th>
                  <Th></Th>
                </tr>
              </thead>
              <tbody>
                {others.map((u) => (
                  <tr key={u.id}>
                    <Td className="font-medium">{u.email}</Td>
                    <Td className="text-t-muted">{u.full_name ?? "—"}</Td>
                    <Td className="text-t-muted">{u.role}</Td>
                    <Td>
                      <button
                        onClick={() => remove(u)}
                        className="text-sm text-[var(--semantic-error)] hover:underline"
                      >
                        Remove
                      </button>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          );
        })()}
      </Card>
      <ConfirmDialog {...dialogProps} />
    </>
  );
}

/* -------------------------------------------------------- integrations */

function IntegrationsTab() {
  const { data, error } = useLoad(() => api.integrations(), []);
  const [copied, setCopied] = useState<string | null>(null);

  async function copy(label: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      /* clipboard blocked -- the URL is visible on screen anyway */
    }
  }

  if (error) return <ErrorNote message={error} />;
  if (!data) return <Spinner />;

  return (
    <>
      <Card className="p-5">
        <h2 className="text-[15px] font-semibold text-t-primary">
          Carrier connection
        </h2>
        <p className="mt-1 text-[13px] text-t-secondary">
          Credentials are set in the server environment, not here — they are your
          carrier account, shared across every client.
        </p>

        <ul className="mt-4 flex flex-col gap-3">
          <li className="flex flex-wrap items-center gap-3">
            <StatusDot on={data.twilio.configured} />
            <span className="text-sm font-medium">Twilio</span>
            <span className="text-sm text-t-muted">
              {data.twilio.configured
                ? `connected · ${data.twilio.account_sid_masked}`
                : "not connected — set TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN"}
            </span>
          </li>
          <li className="flex flex-wrap items-center gap-3">
            <StatusDot on={data.twilio.signature_verification} warn />
            <span className="text-sm font-medium">Webhook signature checks</span>
            <span className="text-sm text-t-muted">
              {data.twilio.signature_verification
                ? "on"
                : "OFF — anyone can post fake leads. Never leave this off in production."}
            </span>
          </li>
        </ul>
      </Card>

      <Card className="mt-4 p-5">
        <h2 className="text-[15px] font-semibold text-t-primary">
          Webhook URLs
        </h2>
        <p className="mt-1 text-[13px] text-t-secondary">
          Numbers bought through this app are configured automatically. These are
          for numbers you set up by hand.
        </p>
        <ul className="mt-4 flex flex-col gap-2">
          {[
            ["Twilio — a call comes in", data.webhooks.twilio_voice],
            ["Twilio — a message comes in", data.webhooks.twilio_sms],
          ].map(([label, url]) => (
            <li key={label} className="flex flex-wrap items-center gap-2">
              <span className="w-56 shrink-0 text-sm">{label}</span>
              <code className="flex-1 overflow-x-auto rounded bg-[var(--surface-soft)] px-2 py-1 text-xs">
                {url}
              </code>
              <button
                onClick={() => copy(label, url)}
                className="rounded border border-b-subtle px-2 py-1 text-xs hover:bg-[var(--hover-overlay)]"
              >
                {copied === label ? "Copied" : "Copy"}
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-t-muted">
          Your public URL is <code className="rounded bg-[var(--surface-soft)] px-1">{data.public_base_url}</code>.
          Twilio signs the full URL, so this must match exactly what they call or
          every webhook fails its signature check.
        </p>
      </Card>

      <Card className="mt-4 p-5">
        <h2 className="text-[15px] font-semibold text-t-primary">
          Recording announcement
        </h2>
        <p className="mt-2 text-sm">
          {data.recording_announcement || (
            <span className="text-[var(--semantic-error)]">
              None set — recording without notice is illegal in all-party consent states.
            </span>
          )}
        </p>
      </Card>
    </>
  );
}

function StatusDot({ on, warn = false }: { on: boolean; warn?: boolean }) {
  return (
    <span
      className="h-2.5 w-2.5 shrink-0 rounded-full"
      style={{ background: on ? "#0ca30c" : warn ? "#d03b3b" : "#94a3b8" }}
      aria-label={on ? "connected" : "not connected"}
    />
  );
}
