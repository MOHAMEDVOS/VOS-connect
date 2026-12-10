import { useState } from "react";
import { api } from "../../api";
import { useLoad } from "../../hooks/useLoad";
import { Card, ErrorNote, Spinner } from "../../components/ui";

export default function IntegrationsTab() {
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
