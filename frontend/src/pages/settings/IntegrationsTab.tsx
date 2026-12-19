import { useEffect, useState } from "react";
import { api } from "../../api";
import { useLoad } from "../../hooks/useLoad";
import { Card } from "../../components/ui/Card";
import { ErrorNote } from "../../components/ui/Notes";
import { Spinner } from "../../components/ui/Spinner";
import AssemblyaiKeyCard from "./AssemblyaiKeyCard";
import TextSettingEditor from "./TextSettingEditor";
import TwilioCard from "./TwilioCard";

export default function IntegrationsTab() {
  const { data, error, setData } = useLoad(() => api.integrations(), []);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(null), 1500);
    return () => clearTimeout(t);
  }, [copied]);

  async function copy(label: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
    } catch {
      /* Clipboard blocked; the URL is still on screen. */
    }
  }

  if (error) return <ErrorNote message={error} />;
  if (!data) return <Spinner />;

  return (
    <>
      <TwilioCard data={data} onChange={setData} />
      <AssemblyaiKeyCard data={data} onChange={setData} />

      <Card className="mt-4 p-5">
        <h2 className="text-[15px] font-semibold text-t-primary">Webhook URLs</h2>
        <p className="mt-1 text-[13px] text-t-secondary">
          Numbers bought through this app are configured automatically. These are for numbers you set up by hand.
        </p>
        <ul className="mt-4 flex flex-col gap-2">
          {[
            ["Twilio — a call comes in", data.webhooks.twilio_voice],
            ["Twilio — a message comes in", data.webhooks.twilio_sms],
          ].map(([label, url]) => (
            <li key={label} className="flex flex-wrap items-center gap-2">
              <span className="w-56 shrink-0 text-sm">{label}</span>
              <code className="flex-1 overflow-x-auto rounded bg-[var(--surface-soft)] px-2 py-1 text-xs">{url}</code>
              <button
                onClick={() => copy(label, url)}
                className="rounded border border-b-subtle px-2 py-1 text-xs hover:bg-[var(--hover-overlay)]"
              >
                {copied === label ? "Copied" : "Copy"}
              </button>
            </li>
          ))}
        </ul>
        <h3 className="mt-6 text-sm font-medium text-t-primary">Public URL</h3>
        <TextSettingEditor
          setting="public-url"
          field="url"
          data={data}
          valueOf={(d) => d.public_base_url}
          sourceOf={(d) => d.public_base_url_source}
          label="Public URL"
          onChange={setData}
          note={
            <>
              The addresses above are built from this. Twilio signs the full URL, so it must match exactly what Twilio calls or every
              webhook fails its signature check. Numbers you already own keep the old address at Twilio until you change it there, so
              change this only when the site&apos;s address really changes.
            </>
          }
        />
      </Card>

      <Card className="mt-4 p-5">
        <h2 className="text-[15px] font-semibold text-t-primary">Recording announcement</h2>
        <p className="mt-1 text-[13px] text-t-secondary">Read to the caller before a recorded call connects.</p>
        {!data.recording_announcement && (
          <p className="mt-2 text-sm text-[var(--semantic-error)]">
            None set — recording without notice is illegal in all-party consent states.
          </p>
        )}
        <TextSettingEditor
          setting="recording-announcement"
          field="text"
          data={data}
          valueOf={(d) => d.recording_announcement}
          sourceOf={(d) => d.recording_announcement_source}
          label="Recording announcement"
          multiline
          onChange={setData}
        />
      </Card>
    </>
  );
}
