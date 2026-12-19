import { useState } from "react";
import { Key } from "lucide-react";
import { api, type Integrations } from "../../api";
import { Card } from "../../components/ui/Card";
import { ErrorNote } from "../../components/ui/Notes";
import { SMALL_LABEL } from "../../components/ui/styles";
import { FIELD, SaveRow, useOwnerSave } from "./OwnerEditor";

/** The key call transcripts are billed to. A saved key overrides the server's. */
export default function AssemblyaiKeyCard({ data, onChange }: { data: Integrations; onChange: (d: Integrations) => void }) {
  const [draft, setDraft] = useState("");
  const { busy, saved, error, run } = useOwnerSave(onChange);
  const key = data.assemblyai;

  return (
    <Card className="mt-4 overflow-hidden">
      <div className="flex items-center justify-between border-b border-b-subtle px-5 py-3">
        <div className="flex items-center gap-2">
          <Key size={14} className="text-t-primary" />
          <h2 className="text-[11px] font-bold uppercase tracking-[0.15em] text-t-primary">AssemblyAI Configuration</h2>
        </div>
        <div className="flex items-center gap-2">
          <span className={SMALL_LABEL}>Status:</span>
          <span className={`text-[11px] font-bold uppercase tracking-widest ${key.configured ? "text-[var(--semantic-success)]" : "text-t-muted"}`}>
            {key.configured ? "Active" : "Missing"}
          </span>
        </div>
      </div>
      <form
        className="flex flex-col gap-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => api.saveIntegration("assemblyai", { api_key: draft.trim() }), () => setDraft(""));
        }}
      >
        <p className="max-w-xl text-[13px] leading-relaxed text-t-secondary">
          This key transcribes call recordings, and every client&apos;s transcripts are billed to it. It is checked with AssemblyAI
          before saving and stored encrypted.
          {key.configured && ` In use: ${key.masked ?? "key"} (${key.source === "owner" ? "set here" : "from the server"}).`}
        </p>
        <div className="flex flex-col gap-2">
          <label htmlFor="aai-key" className={SMALL_LABEL}>API Key</label>
          <input
            id="aai-key"
            type="password"
            autoComplete="off"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Enter new key (e.g. 78a5...)"
            className={`${FIELD} max-w-lg`}
          />
        </div>
        {error && <ErrorNote message={error} />}
        <SaveRow
          saved={saved}
          busy={busy}
          canSave={draft.trim().length >= 8}
          canClear={key.source === "owner"}
          onClear={() => run(() => api.resetIntegration("assemblyai"))}
        />
      </form>
    </Card>
  );
}
