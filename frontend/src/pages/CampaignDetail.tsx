import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type LeadStatus } from "../api";
import { useLoad } from "../hooks/useLoad";
import BusiestTimes from "../components/BusiestTimes";
import DailyChart from "../components/DailyChart";
import DateRangePicker, { ALL_TIME, rangeParams, type Range } from "../components/DateRangePicker";
import {
  Card, Empty, ErrorNote, Spinner, STAGE, StatTile, StatusBadge, Td, Th,
  answeredSub, fmtDuration, fmtPct, fmtPhone, fmtWhen,
} from "../components/ui";

export default function CampaignDetail() {
  const { id } = useParams<{ id: string }>();
  const [range, setRange] = useState<Range>(ALL_TIME);
  const { data, error } = useLoad(
    () => Promise.all([api.campaign(id!), api.leads({ campaign_id: id! })]),
    [id]
  );
  const { data: ranged, error: rangedError } = useLoad(() => {
    const p = rangeParams(range);
    return Promise.all([api.oneCampaignStat(id!, p), api.dailyStats({ ...p, campaign_id: id! }),
      api.busiest({ ...p, campaign_id: id! }),
    ]);
  }, [id, range.from, range.to]);
  const [campaign, leads] = data ?? [null, null];
  const [stat, daily, busiest] = ranged ?? [null, null, null];
  const inRange = range.from !== "" || range.to !== "";

  if (error) return <div><ErrorNote message={error} /></div>;
  if (!campaign || !leads) return <div className="flex justify-center py-20"><Spinner size="lg" /></div>;

  return (
    <div className="flex flex-col gap-8">
      <Link to="/campaigns" className="text-sm text-t-primary hover:underline">
        ← Campaigns
      </Link>
      <h1 className="text-[42px] font-light tracking-[0.05em] text-t-primary leading-none">{campaign.name}</h1>
      <p className="text-[14px] text-t-muted font-medium tracking-tight">
        {campaign.list_name ?? "No list name"}
        {campaign.mailed_at ? ` · mailed ${campaign.mailed_at}` : ""}
        {` · ${campaign.mailed_count.toLocaleString()} homeowners`}
      </p>

      <DateRangePicker value={range} onChange={setRange} />

      {rangedError && <ErrorNote message={rangedError} />}
      {!rangedError && (!stat || !daily || !busiest) && (
        <div className="flex justify-center py-10"><Spinner size="lg" /></div>
      )}
      {stat && daily && busiest && (
        <>
          <section className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            <StatTile label="Response rate" value={fmtPct(stat.response_rate)}
              sub={`${stat.leads} responded${inRange ? " in range" : ""}`} accent={STAGE.leads} />
            <StatTile label="Qualified rate" value={fmtPct(stat.qualified_rate)}
              sub={`${stat.qualified} qualified`} accent={STAGE.qualified} />
            <StatTile label="Answer rate" value={fmtPct(stat.answer_rate)} sub={answeredSub(stat)} />
            <StatTile label="Avg call length" value={fmtDuration(stat.avg_call_seconds)}
              sub="answered calls only" />
            <StatTile label="Contacts" value={(stat.calls + stat.texts).toLocaleString()}
              sub={`${stat.calls} calls · ${stat.texts} texts`} />
          </section>
          <DailyChart points={daily} title="Calls and texts per day" />
          <BusiestTimes data={busiest} />
        </>
      )}

      <Card className="mt-6 p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-t-muted">
          Tracking numbers
        </h2>
        {campaign.tracking_numbers.length === 0 ? (
          <p className="mt-2 text-sm text-t-muted">
            No tracking number attached — this campaign cannot collect leads yet.
          </p>
        ) : (
          <ul className="mt-3 flex flex-col gap-2">
            {campaign.tracking_numbers.map((n) => (
              <li key={n.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="tabular font-semibold">{fmtPhone(n.phone_e164)}</span>
                <span className="text-t-muted">forwards to</span>
                <span className="tabular">{fmtPhone(n.destination_e164)}</span>
                <span className="rounded-full bg-[var(--surface-soft)] px-2 py-0.5 text-xs text-t-secondary">
                  {n.provider}
                </span>
                {!n.is_active && (
                  <span className="rounded-full bg-[var(--semantic-error-bg)] px-2 py-0.5 text-xs text-[var(--semantic-error)]">
                    inactive
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="mt-6 overflow-hidden">
        {leads.length === 0 ? (
          <Empty title="No responses yet" hint="Leads appear as homeowners call or text." />
        ) : (
          <div className="max-h-[55vh] overflow-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <Th>Homeowner</Th>
                  <Th>Contacts</Th>
                  <Th>First contact</Th>
                  <Th>Last contact</Th>
                  <Th>Status</Th>
                </tr>
              </thead>
              <tbody>
                {leads.map((l) => (
                  <tr key={l.id} className="transition-colors hover:bg-[var(--hover-overlay)]">
                    <Td>
                      <Link to={`/leads/${l.id}`}
                        className="tabular font-medium text-t-primary hover:underline">
                        {fmtPhone(l.phone_e164)}
                      </Link>
                    </Td>
                    <Td className="tabular text-t-muted">
                      {l.call_count} call{l.call_count === 1 ? "" : "s"} · {l.sms_count} text
                      {l.sms_count === 1 ? "" : "s"}
                    </Td>
                    <Td className="text-t-muted">{fmtWhen(l.first_contact_at)}</Td>
                    <Td className="text-t-muted">{fmtWhen(l.last_contact_at)}</Td>
                    <Td><StatusBadge status={l.status as LeadStatus} /></Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
