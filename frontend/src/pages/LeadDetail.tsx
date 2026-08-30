import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type LeadDetail as LeadDetailT, type LeadStatus } from "../api";
import AudioPlayer from "../components/AudioPlayer";
import {
  Card, ErrorNote, Spinner, StatusBadge, fmtDuration, fmtPhone, fmtWhen,
} from "../components/ui";

const STATUSES: LeadStatus[] = ["new", "qualified", "lost"];

export default function LeadDetail() {
  const { id } = useParams<{ id: string }>();
  const [lead, setLead] = useState<LeadDetailT | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!id) return;
    api.lead(id).then(setLead).catch((e) => setError(e.message));
  }, [id]);

  async function setStatus(status: LeadStatus) {
    if (!id || !lead || status === lead.status) return;
    setSaving(true);
    setError(null);
    try {
      await api.setLeadStatus(id, status);
      setLead(await api.lead(id)); // refetch so the audit trail stays in step
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update status");
    } finally {
      setSaving(false);
    }
  }

  if (error && !lead) return <div><ErrorNote message={error} /></div>;
  if (!lead) return <div className="flex justify-center py-20"><Spinner size="lg" /></div>;

  return (
    <div className="flex flex-col gap-8">
      <Link to="/leads" className="text-sm text-t-primary hover:underline">
        ← All leads
      </Link>

      <header className="mt-3 flex flex-wrap items-center gap-3">
        <h1 className="tabular text-[42px] font-light tracking-[0.05em] text-t-primary leading-none">
          {fmtPhone(lead.phone_e164)}
        </h1>
        <StatusBadge status={lead.status} />
      </header>
      <p className="text-[14px] text-t-muted font-medium tracking-tight">
        {lead.campaign_name} · first contact {fmtWhen(lead.first_contact_at)}
      </p>

      {error && <div className="mt-4"><ErrorNote message={error} /></div>}

      <Card className="mt-6 p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-t-muted">
          Outcome
        </h2>
        <p className="text-[14px] text-t-muted font-medium tracking-tight">
          Set by your team — this is what drives the qualified rate.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {STATUSES.map((s) => (
            <button
              key={s}
              disabled={saving}
              onClick={() => setStatus(s)}
              className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors disabled:opacity-50 ${
                lead.status === s
                  ? "bg-accent text-[var(--t-on-primary)]"
                  : "border border-b-subtle bg-surface-card text-t-secondary transition-colors hover:bg-[var(--hover-overlay)]"
              }`}
            >
              {s[0].toUpperCase() + s.slice(1)}
            </button>
          ))}
        </div>
      </Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-t-muted">
            Conversation
          </h2>
          <ul className="mt-4 flex flex-col gap-3">
            {lead.contacts.length === 0 && (
              <li className="text-sm text-t-muted">Nothing recorded yet.</li>
            )}
            {lead.contacts.map((c) => (
              <li key={c.id} className="rounded-lg border border-b-subtle p-4">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-semibold">
                    {c.kind === "call" ? "Call" : "Text"}
                  </span>
                  <span className="text-t-muted">{fmtWhen(c.occurred_at)}</span>
                  {c.kind === "call" && (
                    <>
                      <span className="text-t-muted">· {fmtDuration(c.duration_seconds)}</span>
                      <span className="text-t-muted">
                        · {c.was_answered === null ? "unknown" : c.was_answered ? "answered" : "missed"}
                      </span>
                    </>
                  )}
                </div>
                {c.body && (
                  <p className="mt-2 whitespace-pre-wrap text-sm text-t-secondary">{c.body}</p>
                )}
                {c.recording_url && (
                  <div className="mt-3">
                    <AudioPlayer url={`/api/recordings/${c.id}/audio`} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Card>

        <Card className="p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-t-muted">
            Status history
          </h2>
          <ul className="mt-4 flex flex-col gap-3 text-sm">
            {lead.status_history.length === 0 && (
              <li className="text-t-muted">No changes yet.</li>
            )}
            {lead.status_history.map((h, i) => (
              <li key={i} className="border-l-2 border-b-subtle pl-3">
                <div>
                  <span className="text-t-muted">{h.from_status ?? "—"}</span>
                  {" → "}
                  <span className="font-medium">{h.to_status}</span>
                </div>
                <div className="text-xs text-t-muted">
                  {fmtWhen(h.changed_at)}
                  {h.changed_by ? ` · ${h.changed_by}` : ""}
                </div>
                {h.note && <div className="mt-1 text-xs text-t-secondary">{h.note}</div>}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
