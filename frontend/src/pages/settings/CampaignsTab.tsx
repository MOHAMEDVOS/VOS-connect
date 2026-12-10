import { useMemo, useState, type FormEvent } from "react";
import { api, errorMessage, type CampaignStat } from "../../api";
import { useBulkDelete } from "../../hooks/useBulkDelete";
import { useConfirm } from "../../hooks/useConfirm";
import { useLoad } from "../../hooks/useLoad";
import { useSelection } from "../../hooks/useSelection";
import { BulkActionBar } from "../../components/ui/BulkActionBar";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { Card, Empty, ErrorNote, Spinner, Td, Th } from "../../components/ui";
import DatePicker from "../../components/ui/DatePicker";
import { INPUT, ADMIN_ONLY, BTN } from "./shared";

export default function CampaignsTab({ canEdit }: { canEdit: boolean }) {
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
      setError(errorMessage(err, "Could not update campaign"));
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
      setError(errorMessage(err, "Could not create campaign"));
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
