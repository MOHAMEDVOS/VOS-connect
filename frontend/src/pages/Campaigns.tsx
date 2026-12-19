import { useState } from "react";
import { Link } from "react-router-dom";
import { api, type CampaignStat, type CustomStatus } from "../api";
import { useLoad } from "../hooks/useLoad";
import { useStatuses } from "../hooks/useStatuses";
import { BUILTIN_STATUSES, INTERESTED, NOT_INTERESTED, statusColor, statusLabel } from "../lib/statusStyle";
import BusiestTimes from "../components/BusiestTimes";
import Select from "../components/ui/Select";
import DateRangePicker, { ALL_TIME, rangeParams, type Range } from "../components/DateRangePicker";
import { Card } from "../components/ui/Card";
import { Empty } from "../components/ui/Empty";
import { ErrorNote } from "../components/ui/Notes";
import { Spinner } from "../components/ui/Spinner";
import { StatTile } from "../components/ui/StatTile";
import { STAGE } from "../lib/funnel";
import { Td, Th } from "../components/ui/Table";
import { answeredSub, fmtDuration, fmtPct } from "../lib/format";
import { PAGE_TITLE } from "../components/ui/styles";

function Rate({ value }: { value: number | null }) {
  if (value == null)
    return (
      <span className="text-t-muted" title="No mail volume recorded for this campaign">
        —
      </span>
    );
  return <span className="tabular font-semibold">{fmtPct(value)}</span>;
}

/** Mailed is left out: it would flatten the other bars. Interested and Not interested always show, even at zero. */
function chartBars(stat: CampaignStat, custom: CustomStatus[]) {
  const order = [...BUILTIN_STATUSES, ...custom.map((c) => c.name), ...Object.keys(stat.by_status)];
  const names = [...new Set(order)].filter(
    (n) => (stat.by_status[n] ?? 0) > 0 || n === INTERESTED || n === NOT_INTERESTED
  );
  return [
    { label: "Contacted", value: stat.leads, color: "var(--chart-primary)" },
    ...names.map((n) => ({
      label: statusLabel(n, custom),
      value: stat.by_status[n] ?? 0,
      color: statusColor(n, custom),
    })),
  ];
}

function MiniFunnelChart({ stat, custom }: { stat: CampaignStat; custom: CustomStatus[] }) {
  const bars = chartBars(stat, custom);
  const max = Math.max(...bars.map((b) => b.value), 1);

  return (
    <div>
      <div className="mono-label">Response rate</div>
      <div className="tabular mt-1 text-[28px] font-semibold leading-none text-t-primary">
        {fmtPct(stat.response_rate)}
      </div>
      <div className="tabular mt-1 text-[12px] text-t-muted">
        {stat.leads.toLocaleString()} of {stat.mailed_count.toLocaleString()} mailed
      </div>

      <div className="mt-5 flex flex-col gap-2.5">
        {bars.map((b) => (
          <div key={b.label} className="flex items-center gap-3">
            <span className="w-24 shrink-0 text-[12px] leading-tight text-t-secondary">{b.label}</span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-soft">
              <div
                className="h-full rounded-full transition-[width] duration-300"
                style={{ width: `${(b.value / max) * 100}%`, background: b.color }}
              />
            </div>
            <span className="tabular w-8 shrink-0 text-right text-[12px] font-semibold text-t-primary">
              {b.value.toLocaleString()}
            </span>
          </div>
        ))}
      </div>

      <div className="mt-5 flex flex-col gap-2 border-t border-b-divider pt-4">
        {bars.slice(1).map((b) => (
          <div key={b.label} className="flex items-center justify-between text-[13px]">
            <span className="text-t-muted">{b.label} rate</span>
            <span className="tabular font-medium text-t-primary">
              {fmtPct(stat.leads > 0 ? b.value / stat.leads : null)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Campaigns() {
  const [selectedId, setSelectedId] = useState<string>("");
  const [range, setRange] = useState<Range>(ALL_TIME);
  const { data, error } = useLoad(
    () => {
      const p = rangeParams(range);
      return Promise.all([api.summary(p), api.campaignStats(p), api.busiest(p)]);
    },
    [range.from, range.to]
  );
  const [summary, rows, busiest] = data ?? [null, null, null];
  const { custom: customStatuses } = useStatuses();

  const activeId = rows?.some((c) => c.id === selectedId) ? selectedId : rows?.[0]?.id ?? "";
  const selected = rows?.find((c) => c.id === activeId);

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className={PAGE_TITLE}>Campaigns</h1>
        <p className="text-[14px] text-t-muted font-medium tracking-tight">
          How many homeowners responded to each mailing, and what came of them.
        </p>
      </header>

      <DateRangePicker value={range} onChange={setRange} />

      {error && <ErrorNote message={error} />}
      {!error && (!summary || !rows || !busiest) && (
        <div className="flex justify-center py-20"><Spinner size="lg" /></div>
      )}
      {summary && rows && busiest && <>
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Response rate" value={fmtPct(summary.response_rate)}
          sub={`${summary.leads.toLocaleString()} of ${summary.mailed.toLocaleString()} mailed`}
          accent={STAGE.leads} />
        <StatTile label="Interested rate" value={fmtPct(summary.interested_rate)}
          sub={`${summary.interested.toLocaleString()} of ${summary.leads.toLocaleString()} leads`}
          accent={STAGE.interested} />
        <StatTile label="Answer rate" value={fmtPct(summary.answer_rate)} sub={answeredSub(summary)} />
        <StatTile label="Avg call length" value={fmtDuration(summary.avg_call_seconds)}
          sub="answered calls only" />
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_280px] lg:items-start">
        <Card className="overflow-hidden">
          {rows.length === 0 ? (
            <Empty
              title="No campaigns yet"
              hint="Create a campaign and attach a tracking number to start collecting leads."
            />
          ) : (
            <div className="max-h-[60vh] overflow-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <Th>Campaign</Th>
                    <Th>Mailed</Th>
                    <Th>Contacted</Th>
                    <Th>Response</Th>
                    <Th>Interested</Th>
                    <Th>Answered</Th>
                    <Th>Avg call</Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((c) => (
                    <tr
                      key={c.id}
                      onClick={() => setSelectedId(c.id)}
                      className={`cursor-pointer transition-colors hover:bg-[var(--hover-overlay)] ${
                        c.id === activeId ? "bg-[var(--accent-muted)]" : ""
                      }`}
                    >
                      <Td>
                        <Link
                          to={`/campaigns/${c.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="font-medium text-t-primary hover:underline"
                        >
                          {c.name}
                        </Link>
                        {c.list_name && (
                          <div className="text-xs text-t-muted">{c.list_name}</div>
                        )}
                      </Td>
                      <Td className="tabular">{c.mailed_count.toLocaleString()}</Td>
                      <Td className="tabular font-semibold">{c.leads}</Td>
                      <Td><Rate value={c.response_rate} /></Td>
                      <Td><Rate value={c.interested_rate} /></Td>
                      <Td className="tabular">{fmtPct(c.answer_rate)}</Td>
                      <Td className="tabular">{fmtDuration(c.avg_call_seconds)}</Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {rows.length > 0 && (
          <Card className="p-5">
            <label className="flex flex-col gap-1.5">
              <span className="mono-label">Viewing</span>
              <Select
                value={activeId}
                onChange={setSelectedId}
                ariaLabel="Campaign to view"
                options={rows.map((c) => ({ value: c.id, label: c.name }))}
              />
            </label>

            <div className="mt-5">
              {selected && <MiniFunnelChart stat={selected} custom={customStatuses} />}
            </div>
          </Card>
        )}
      </div>

      <BusiestTimes data={busiest} />
      </>}
    </div>
  );
}
