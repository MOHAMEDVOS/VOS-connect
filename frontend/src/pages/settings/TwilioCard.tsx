import { useState } from "react";
import { api, type Integrations } from "../../api";
import { Card } from "../../components/ui/Card";
import { ErrorNote } from "../../components/ui/Notes";
import { SMALL_LABEL } from "../../components/ui/styles";
import { FIELD, SaveRow, useOwnerSave } from "./OwnerEditor";

function StatusDot({ on, warn = false }: { on: boolean; warn?: boolean }) {
  return (
    <span
      className="h-2.5 w-2.5 shrink-0 rounded-full"
      style={{ background: on ? "var(--semantic-success)" : warn ? "var(--semantic-error)" : "var(--t-muted)" }}
      aria-label={on ? "connected" : "not connected"}
    />
  );
}

/** The carrier account every client's numbers run on: status, and the owner's editor for its credentials. */
export default function TwilioCard({ data, onChange }: { data: Integrations; onChange: (d: Integrations) => void }) {
  const [sid, setSid] = useState("");
  const [token, setToken] = useState("");
  const { busy, saved, error, run } = useOwnerSave(onChange);
  const { twilio } = data;

  return (
    <Card className="p-5">
      <h2 className="text-[15px] font-semibold text-t-primary">Carrier connection</h2>
      <p className="mt-1 text-[13px] text-t-secondary">
        Your Twilio account, shared across every client. Credentials saved here replace the ones in the server environment.
      </p>

      <ul className="mt-4 flex flex-col gap-3">
        <li className="flex flex-wrap items-center gap-3">
          <StatusDot on={twilio.configured} />
          <span className="text-sm font-medium">Twilio</span>
          <span className="text-sm text-t-muted">
            {twilio.configured
              ? `connected · ${twilio.account_sid_masked} (${twilio.source === "owner" ? "set here" : "from the server"})`
              : "not connected: enter the account SID and auth token below"}
          </span>
        </li>
        <li className="flex flex-wrap items-center gap-3">
          <StatusDot on={twilio.signature_verification} warn />
          <span className="text-sm font-medium">Webhook signature checks</span>
          <span className="text-sm text-t-muted">
            {twilio.signature_verification
              ? "on"
              : "OFF — anyone can post fake leads. Never leave this off in production."}
          </span>
        </li>
      </ul>

      <form
        className="mt-5 flex flex-col gap-4 border-t border-b-subtle pt-5"
        onSubmit={(e) => {
          e.preventDefault();
          run(
            () => api.saveIntegration("twilio", { account_sid: sid.trim(), auth_token: token.trim() }),
            () => { setSid(""); setToken(""); },
          );
        }}
      >
        <div className="flex flex-wrap gap-4">
          <div className="flex flex-col gap-2">
            <label htmlFor="tw-sid" className={SMALL_LABEL}>Account SID</label>
            <input id="tw-sid" autoComplete="off" value={sid} onChange={(e) => setSid(e.target.value)} placeholder="AC…" className={`${FIELD} w-80 max-w-full`} />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="tw-token" className={SMALL_LABEL}>Auth token</label>
            <input id="tw-token" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Auth token" className={`${FIELD} w-80 max-w-full`} />
          </div>
        </div>
        <p className="text-xs text-t-muted">
          Both are checked with Twilio before saving and stored encrypted. Changing the account does not move numbers you already own.
        </p>
        {error && <ErrorNote message={error} />}
        <SaveRow
          saved={saved}
          busy={busy}
          canSave={sid.trim().length > 0 && token.trim().length > 0}
          canClear={twilio.source === "owner"}
          onClear={() => run(() => api.resetIntegration("twilio"))}
        />
      </form>
    </Card>
  );
}
