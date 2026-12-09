import { useState } from "react";
import { Link } from "react-router-dom";
import { api, type CampaignStat } from "../api";
import { useLoad } from "../hooks/useLoad";
import DailyChart from "../components/DailyChart";
import DateRangePicker, { ALL_TIME, rangeParams, type Range } from "../components/DateRangePicker";
import {
  Card, Empty, ErrorNote, Rate, Spinner, StatTile, STAGE, Td, Th, answeredSub, fmtDuration, fmtPct,
} from "../components/ui";

/** Mailed is excluded from the chart -- at 10-100x the other values it would
 *  flatten them on a shared scale. Lost uses the reserved status red, not the
 *  funnel ramp, since it's a triage outcome, not a funnel step. */
function MiniFunnelChart({ stat }: { stat: CampaignStat }) {
  const lostRate = stat.leads > 0 ? stat.lost / stat.leads : null;
  const bars = [
    { label: "Contacted", value: stat.leads, color: "var(--chart-primary)" },
    { label: "Qualified", value: stat.qualified, color: STAGE.qualified },
    { label: "Lost", value: stat.lost, color: "var(--chart-negative)" },
  ];
  const max = Math.max(...bars.map((b) => b.value), 1);
  const CHART_H = 120;

  return (
    <div>
      <div className="mono-label">Response rate</div>
      <div className="tabular mt-1 text-[28px] font-semibold leading-none text-t-primary">
        {fmtPct(stat.response_rate)}
      </div>
      <div className="tabular mt-1 text-[12px] text-t-muted">
        {stat.leads.toLocaleString()} of {stat.mailed_count.toLocaleString()} mailed
      </div>

      <div className="mt-5 flex items-end justify-between gap-3" style={{ height: CHART_H }}>
        {bars.map((b) => (
          <div key={b.label} className="flex flex-1 flex-col items-center gap-1.5">
            <span className="tabular text-[12px] font-semibold text-t-primary">
              {b.value.toLocaleString()}
            </span>
            <div
              className="w-full max-w-6 rounded-t-[4px] transition-[height] duration-300"
              style={{
                height: Math.max((b.value / max) * (CHART_H - 28), b.value > 0 ? 4 : 2),
                background: b.value > 0 ? b.color : "var(--surface-soft)",
              }}
            />
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between gap-3">
        {bars.map((b) => (
          <span key={b.label} className="flex-1 text-center text-[11px] text-t-muted">
            {b.label}
          </span>
        ))}
      </div>

      <div className="mt-5 flex flex-col gap-2 border-t border-b-divider pt-4">
        <div className="flex items-center justify-between text-[13px]">
          <span className="text-t-muted">Qualified rate</span>
          <span className="tabular font-medium text-t-primary">{fmtPct(stat.qualified_rate)}</span>
        </div>
        <div className="flex items-center justify-between text-[13px]">
          <span className="text-t-muted">Lost rate</span>
          <span className="tabular font-medium text-[var(--chart-negative)]">{fmtPct(lostRate)}</span>
        </div>
        <div className="flex items-center justify-between text-[13px]">
          <span className="text-t-muted">Answer rate</span>
          <span className="tabular font-medium text-t-primary">{fmtPct(stat.answer_rate)}</span>
        </div>
        <div className="flex items-center justify-between text-[13px]">
          <span className="text-t-muted">Avg call length</span>
          <span className="tabular font-medium text-t-primary">{fmtDuration(stat.avg_call_seconds)}</span>
        </div>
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
      return Promise.all([api.summary(p), api.campaignStats(p), api.dailyStats(p)]);
    },
    [range.from, range.to]
  );
  const [summary, rows, daily] = data ?? [null, null, null];

  const activeId = selectedId || rows?.[0]?.id || "";
  const selected = rows?.find((c) => c.id === activeId) ?? rows?.[0];

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="text-[42px] font-light tracking-[0.05em] text-t-primary leading-none">Campaigns</h1>
        <p className="text-[14px] text-t-muted font-medium tracking-tight">
          How many homeowners responded to each mailing, and what came of them.
        </p>
      </header>

      <DateRangePicker value={range} onChange={setRange} />

      {error && <ErrorNote message={error} />}
      {!error && (!summary || !rows || !daily) && (
        <div className="flex justify-center py-20"><Spinner size="lg" /></div>
      )}
      {summary && rows && daily && <>
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Response rate" value={fmtPct(summary.response_rate)}
          sub={`${summary.leads.toLocaleString()} of ${summary.mailed.toLocaleString()} mailed`}
          accent={STAGE.leads} />
        <StatTile label="Qualified rate" value={fmtPct(summary.qualified_rate)}
          sub={`${summary.qualified.toLocaleString()} of ${summary.leads.toLocaleString()} leads`}
          accent={STAGE.qualified} />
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
                    <Th>Qualified</Th>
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
                      <Td><Rate value={c.qualified_rate} /></Td>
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
              <select
                value={activeId}
                onChange={(e) => setSelectedId(e.target.value)}
                className="rounded-md border border-b-subtle bg-surface-input px-2.5 py-2 text-[13px] font-medium text-t-primary outline-none focus:shadow-[0_0_0_2px_var(--b-focus)]"
              >
                {rows.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>

            <div className="mt-5">
              {selected && <MiniFunnelChart stat={selected} />}
            </div>
          </Card>
        )}
      </div>

      <DailyChart points={daily} title="Calls and texts per day" />
      </>}
    </div>
  );
}
