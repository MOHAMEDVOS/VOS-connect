import { useState, type FormEvent } from "react";
import { api, errorMessage, type User } from "../../api";
import { useAuth } from "../../auth";
import { useConfirm } from "../../hooks/useConfirm";
import { useLoad } from "../../hooks/useLoad";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { Card } from "../../components/ui/Card";
import { Empty } from "../../components/ui/Empty";
import { ErrorNote } from "../../components/ui/Notes";
import { Spinner } from "../../components/ui/Spinner";
import { Td, Th } from "../../components/ui/Table";
import Select from "../../components/ui/Select";
import { BTN, INPUT } from "../../components/ui/styles";

export default function TeamTab() {
  const { user: me } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ email: "", full_name: "", role: "member" });
  const { confirm, dialogProps } = useConfirm();

  const { data: rows, error: loadError, reload: load } = useLoad(() => api.users(), []);
  const message = loadError || error;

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
      setError(errorMessage(err, "Could not add user"));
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
      setError(errorMessage(e, "Could not remove user"));
    }
  }

  return (
    <>
      {message && <div className="mb-4"><ErrorNote message={message} /></div>}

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
          // Own row hidden: this list is for managing other people.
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
