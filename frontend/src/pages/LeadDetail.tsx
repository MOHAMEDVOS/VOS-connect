import { type FormEvent, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { type LeadStatus, api, transcriptOf } from "../api";
import { useAuth } from "../auth";
import { useLoad } from "../hooks/useLoad";
import AudioPlayer from "../components/AudioPlayer";
import TranscriptPanel from "../components/TranscriptPanel";
import { useConfirm } from "../hooks/useConfirm";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { statusOptions } from "../components/ui/StatusPicker";
import {
  Card, ErrorNote, Spinner, StatusBadge, fmtDuration, fmtPhone, fmtWhen,
} from "../components/ui";

export default function LeadDetail() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const [saving, setSaving] = useState(false);
  const [mutationError, setMutationError] = useState<string | null>(null);

  const { data: lead, error: loadError, setData } = useLoad(() => api.lead(id!), [id]);
  const { data: customStatuses } = useLoad(() => api.leadStatuses(), []);
  const options = statusOptions(customStatuses ?? []);
  const { data: notes, setData: setNotes } = useLoad(() => api.leadNotes(id!), [id]);
  const [noteText, setNoteText] = useState("");
  const { confirm, dialogProps } = useConfirm();

  async function addNote(e: FormEvent) {
    e.preventDefault();
    if (!id || !noteText.trim()) return;
    setSaving(true);
    setMutationError(null);
    try {
      const note = await api.addNote(id, noteText);
      setNotes((prev) => [note, ...(prev ?? [])]);
      setNoteText("");
    } catch (err) {
      setMutationError(err instanceof Error ? err.message : "Could not save the note");
    } finally {
      setSaving(false);
    }
  }

  async function removeNote(noteId: string) {
    if (!id || !(await confirm("Delete this note? This cannot be undone."))) return;
    try {
      await api.deleteNote(id, noteId);
      setNotes((prev) => prev?.filter((n) => n.id !== noteId) ?? prev);
    } catch (err) {
      setMutationError(err instanceof Error ? err.message : "Could not delete the note");
    }
  }

  async function setStatus(status: LeadStatus) {
    if (!id || !lead || status === lead.status) return;
    setSaving(true);
    setMutationError(null);
    try {
      await api.setLeadStatus(id, status);
      setData(await api.lead(id)); // so the audit trail stays in step
    } catch (e) {
      setMutationError(e instanceof Error ? e.message : "Could not update status");
    } finally {
      setSaving(false);
    }
  }

  if (loadError && !lead) return <div><ErrorNote message={loadError} /></div>;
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
        <StatusBadge status={lead.status} color={customStatuses?.find((s) => s.name === lead.status)?.color} />
      </header>
      <p className="text-[14px] text-t-muted font-medium tracking-tight">
        {lead.campaign_name} · first contact {fmtWhen(lead.first_contact_at)}
      </p>

      {mutationError && <div className="mt-4"><ErrorNote message={mutationError} /></div>}

      <Card className="mt-6 p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-t-muted">
          Outcome
        </h2>
        <p className="text-[14px] text-t-muted font-medium tracking-tight">
          Set by your team — this is what drives the interested rate.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {options.map((s) => (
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
                {c.audio_url && (
                  <div className="mt-3">
                    <AudioPlayer url={c.audio_url} />
                  </div>
                )}
                {c.audio_url && (
                  <TranscriptPanel contactId={c.id} initial={transcriptOf(c)} canTranscribe={user?.role !== "member"} audioUrl={c.audio_url} />
                )}
              </li>
            ))}
          </ul>
        </Card>

        <div className="flex flex-col gap-6">
        <Card className="p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-t-muted">Notes</h2>
          <form onSubmit={addNote} className="mt-3 flex flex-col gap-2">
            <textarea
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              maxLength={2000}
              rows={3}
              placeholder="Add a note for your team"
              aria-label="New note"
              className="w-full resize-y rounded-lg border border-b-subtle bg-surface-card px-3 py-2 text-sm outline-none focus:shadow-[0_0_0_2px_var(--b-focus)]"
            />
            <button
              type="submit"
              disabled={saving || !noteText.trim()}
              className="self-end rounded-md bg-accent px-4 py-1.5 text-[13px] font-medium text-[var(--t-on-primary)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              Add note
            </button>
          </form>
          <ul className="mt-4 flex flex-col gap-3 text-sm">
            {notes?.length === 0 && <li className="text-t-muted">No notes yet.</li>}
            {notes?.map((n) => (
              <li key={n.id} className="border-l-2 border-b-subtle pl-3">
                <p className="whitespace-pre-wrap text-t-primary">{n.body}</p>
                <div className="mt-1 flex items-center gap-2 text-xs text-t-muted">
                  <span>{n.author ?? "Deleted user"} · {fmtWhen(n.created_at)}</span>
                  <button onClick={() => removeNote(n.id)} className="hover:text-t-primary hover:underline">
                    Delete
                  </button>
                </div>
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
      <ConfirmDialog {...dialogProps} />
    </div>
  );
}
