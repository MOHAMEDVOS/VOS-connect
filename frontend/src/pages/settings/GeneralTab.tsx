import { useState } from "react";
import { api, errorMessage } from "../../api";
import { useLoad } from "../../hooks/useLoad";
import { Card } from "../../components/ui/Card";
import { ErrorNote } from "../../components/ui/Notes";
import Select from "../../components/ui/Select";
import { ADMIN_ONLY } from "./shared";

export default function GeneralTab({ canEdit }: { canEdit: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const { data, error: loadError, setData } = useLoad(() => api.settings(), []);
  const message = loadError || error;
  // The server re-validates the zone name.
  const zones: string[] = (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf("timeZone");

  async function change(timezone: string) {
    setError(null);
    setSaved(false);
    try {
      setData(await api.updateTimezone(timezone));
      setSaved(true);
    } catch (e) {
      setError(errorMessage(e, "Could not save the time zone"));
    }
  }

  return (
    <>
      {message && <div className="mb-4"><ErrorNote message={message} /></div>}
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
