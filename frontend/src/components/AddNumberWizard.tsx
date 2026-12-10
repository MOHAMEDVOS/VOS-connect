import { useState } from "react";
import { createPortal } from "react-dom";
import { api, type AvailableNumber, type CampaignStat } from "../api";
import { ErrorNote, fmtPhone } from "./ui";

/** Three steps: pick the campaign, pick the
 *  number, set where calls go and how they are handled.
 *
 *  Buying also configures the number's webhooks on Twilio, so there is nothing
 *  to paste into their console afterwards -- the number works on the next call.
 */
export default function AddNumberWizard({
  campaigns,
  onClose,
  onDone,
}: {
  campaigns: CampaignStat[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [step, setStep] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [campaignId, setCampaignId] = useState(campaigns[0]?.id ?? "");
  const [areaCode, setAreaCode] = useState("");
  const [results, setResults] = useState<AvailableNumber[] | null>(null);
  const [picked, setPicked] = useState<AvailableNumber | null>(null);
  const [manualEntry, setManualEntry] = useState(false);
  const [manualPhone, setManualPhone] = useState("");
  const [alreadyOwned, setAlreadyOwned] = useState(false);

  const [destination, setDestination] = useState("");
  const [name, setName] = useState("");
  const [whisper, setWhisper] = useState("");
  const [record, setRecord] = useState(true);
  const [forwardSms, setForwardSms] = useState(true);

  async function search() {
    setBusy(true);
    setError(null);
    setResults(null);
    try {
      setResults(await api.availableNumbers({ area_code: areaCode || undefined }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Search failed");
    } finally {
      setBusy(false);
    }
  }

  async function buy() {
    if (!picked || !campaignId || !destination.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.purchaseNumber({
        campaign_id: campaignId,
        phone_e164: picked.phone_e164,
        destination_e164: destination.trim(),
        name: name.trim() || null,
        whisper_message: whisper.trim() || null,
        record_calls: record,
        forward_sms: forwardSms,
      });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Purchase failed");
    } finally {
      setBusy(false);
    }
  }

  const input =
    "w-full rounded-lg border border-b-subtle px-3 py-2 text-sm outline-none focus:shadow-[0_0_0_2px_var(--b-focus)]";

  // Portal: the page wrapper animates `filter`, which turns it into the containing
  // block for fixed children and crops the overlay to the page height.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-surface-page/80 backdrop-blur-sm p-6">
      <div className="w-full max-w-lg rounded-xl bg-surface-card shadow-card">
        <div className="flex items-center justify-between border-b border-b-subtle px-6 py-4">
          <h2 className="font-bold">Add a tracking number</h2>
          <button onClick={onClose} className="text-t-muted hover:text-t-primary" aria-label="Close">
            ✕
          </button>
        </div>

        <ol className="flex gap-2 border-b border-b-subtle px-6 py-3 text-xs">
          {["Campaign", "Choose number", "Call settings"].map((label, i) => (
            <li
              key={label}
              className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium ${
                step === i + 1
                  ? "bg-accent text-[var(--t-on-primary)]"
                  : step > i + 1
                    ? "bg-accent-muted text-brand-700"
                    : "text-t-muted"
              }`}
            >
              <span>{step > i + 1 ? "✓" : i + 1}</span>
              {label}
            </li>
          ))}
        </ol>

        <div className="px-6 py-5">
          {error && <div className="mb-4"><ErrorNote message={error} /></div>}

          {step === 1 && (
            <>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">Which campaign is this number for?</span>
                <select
                  value={campaignId}
                  onChange={(e) => setCampaignId(e.target.value)}
                  className={input}
                >
                  {campaigns.length === 0 && <option value="">No campaigns yet</option>}
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>
              <p className="mt-2 text-xs text-t-muted">
                Every call to this number is attributed to that campaign. Create the
                campaign first if it is not listed.
              </p>
            </>
          )}

          {step === 2 && !manualEntry && (
            <>
              <div className="flex gap-2">
                <input
                  value={areaCode}
                  onChange={(e) => setAreaCode(e.target.value.replace(/\D/g, "").slice(0, 3))}
                  placeholder="Area code, e.g. 602"
                  inputMode="numeric"
                  className={input}
                />
                <button
                  onClick={search}
                  disabled={busy}
                  className="shrink-0 bg-accent text-[var(--t-on-primary)] shadow-[var(--shadow-accent)] hover:bg-[var(--accent-hover)] rounded-md px-4 py-2 text-[10px] font-medium disabled:opacity-60"
                >
                  {busy ? "Searching…" : "Search"}
                </button>
              </div>
              <p className="mt-2 text-xs text-t-muted">
                A local area code gets better response rates from homeowners than a
                toll-free number.
              </p>

              {results && (
                <ul className="mt-4 max-h-56 divide-y divide-line overflow-y-auto rounded-lg border border-b-subtle">
                  {results.length === 0 && (
                    <li className="p-3 text-sm text-t-muted">
                      No numbers available in that area code. Try another.
                    </li>
                  )}
                  {results.map((n) => (
                    <li key={n.phone_e164}>
                      <button
                        onClick={() => {
                          setPicked(n);
                          setAlreadyOwned(false);
                        }}
                        className={`flex w-full items-center justify-between px-3 py-2.5 text-left text-sm transition-colors hover:bg-[var(--hover-overlay)] ${
                          picked?.phone_e164 === n.phone_e164 ? "bg-accent-muted" : ""
                        }`}
                      >
                        <span className="tabular font-medium">{fmtPhone(n.phone_e164)}</span>
                        <span className="text-xs text-t-muted">
                          {[n.locality, n.region].filter(Boolean).join(", ")}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <button
                onClick={() => {
                  setManualEntry(true);
                  setPicked(null);
                }}
                className="mt-4 text-xs font-medium text-accent hover:underline"
              >
                Already own this number? Add it directly instead.
              </button>
            </>
          )}

          {step === 2 && manualEntry && (
            <>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">Phone number you already own</span>
                <input
                  value={manualPhone}
                  onChange={(e) => setManualPhone(e.target.value)}
                  placeholder="e.g. (762) 999-6535"
                  className={input}
                />
                <span className="text-xs text-t-muted">
                  For a number Twilio already gave you — a trial account's free number,
                  or one bought outside this app. We'll point its webhooks here instead
                  of buying it again.
                </span>
              </label>

              <button
                onClick={() => {
                  const trimmed = manualPhone.trim();
                  if (trimmed) {
                    setPicked({ phone_e164: trimmed, friendly: null, locality: null, region: null });
                    setAlreadyOwned(true);
                  }
                  setManualEntry(false);
                }}
                disabled={!manualPhone.trim()}
                className="mt-4 bg-accent text-[var(--t-on-primary)] shadow-[var(--shadow-accent)] hover:bg-[var(--accent-hover)] rounded-md px-4 py-2 text-[10px] font-medium disabled:opacity-40"
              >
                Use this number
              </button>
              <button
                onClick={() => setManualEntry(false)}
                className="ml-2 rounded-md px-4 py-2 text-[10px] font-medium text-t-secondary hover:bg-[var(--hover-overlay)]"
              >
                Back to search
              </button>
            </>
          )}

          {step === 3 && (
            <div className="flex flex-col gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">Where should calls go?</span>
                <input
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  placeholder="Client's real number, e.g. (602) 555-0199"
                  className={input}
                />
                <span className="text-xs text-t-muted">
                  The client sees the homeowner's real number on their phone, so they
                  can call back directly.
                </span>
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">Label (optional)</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Spring Mailer — Maricopa"
                  className={input}
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">Whisper message (optional)</span>
                <input
                  value={whisper}
                  onChange={(e) => setWhisper(e.target.value)}
                  placeholder="Call from the Spring Mailer campaign"
                  className={input}
                />
                <span className="text-xs text-t-muted">
                  Played to the client as they pick up. The homeowner never hears it.
                </span>
              </label>

              <label className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={record}
                  onChange={(e) => setRecord(e.target.checked)}
                  className="mt-0.5"
                />
                <span className="text-sm">
                  Record calls
                  <span className="block text-xs text-t-muted">
                    Both sides. Callers hear a consent announcement first — several
                    states require it.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={forwardSms}
                  onChange={(e) => setForwardSms(e.target.checked)}
                  className="mt-0.5"
                />
                <span className="text-sm">
                  Forward texts to the client
                  <span className="block text-xs text-t-muted">
                    Texts are always saved here either way.
                  </span>
                </span>
              </label>

              <p className="rounded-lg bg-[var(--semantic-warning-bg)] px-3 py-2 text-[11px] text-[var(--semantic-warning)]">
                {alreadyOwned
                  ? "This number is already in your Twilio account, so nothing new is purchased — we're just pointing its webhooks here."
                  : "Buying charges your Twilio account — about $1.15/month plus usage. Webhooks are configured automatically."}
              </p>
            </div>
          )}
        </div>

        <div className="flex justify-between border-t border-b-subtle px-6 py-4">
          <button
            onClick={() => (step === 1 ? onClose() : setStep(step - 1))}
            className="rounded-lg px-4 py-2 text-sm font-medium text-t-secondary hover:bg-[var(--hover-overlay)]"
          >
            {step === 1 ? "Cancel" : "Back"}
          </button>
          {step < 3 ? (
            <button
              onClick={() => setStep(step + 1)}
              disabled={(step === 1 && !campaignId) || (step === 2 && !picked)}
              className="bg-accent text-[var(--t-on-primary)] shadow-[var(--shadow-accent)] hover:bg-[var(--accent-hover)] rounded-md px-4 py-2 text-[10px] font-medium disabled:opacity-40"
            >
              Continue
            </button>
          ) : (
            <button
              onClick={buy}
              disabled={busy || !destination.trim()}
              className="bg-accent text-[var(--t-on-primary)] shadow-[var(--shadow-accent)] hover:bg-[var(--accent-hover)] rounded-md px-4 py-2 text-[10px] font-medium disabled:opacity-40"
            >
              {busy
                ? alreadyOwned ? "Adding…" : "Buying…"
                : `${alreadyOwned ? "Add" : "Buy"} ${picked ? fmtPhone(picked.phone_e164) : ""}`}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
