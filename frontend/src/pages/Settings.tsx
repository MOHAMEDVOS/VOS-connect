import { useState, type ReactNode } from "react";
import { Phone, Megaphone, Tag, Users, Plug, Clock } from "lucide-react";
import { useAuth } from "../auth";
import CampaignsTab from "./settings/CampaignsTab";
import GeneralTab from "./settings/GeneralTab";
import IntegrationsTab from "./settings/IntegrationsTab";
import NumbersTab from "./settings/NumbersTab";
import StatusesTab from "./settings/StatusesTab";
import TeamTab from "./settings/TeamTab";

type Tab = "numbers" | "campaigns" | "statuses" | "general" | "team" | "integrations";

const TABS: { key: Tab; label: string; icon: ReactNode; ownerOnly?: boolean }[] = [
  { key: "numbers", label: "Tracking numbers", icon: <Phone size={15} /> },
  { key: "campaigns", label: "Campaigns", icon: <Megaphone size={15} /> },
  { key: "statuses", label: "Statuses", icon: <Tag size={15} /> },
  { key: "general", label: "General", icon: <Clock size={15} /> },
  // Owner-only: the server 404s these routes for everyone else.
  { key: "team", label: "Team", icon: <Users size={15} />, ownerOnly: true },
  { key: "integrations", label: "Integrations", icon: <Plug size={15} />, ownerOnly: true },
];

export default function Settings() {
  const { user } = useAuth();
  const isOwner = !!user?.is_owner;
  const [tab, setTab] = useState<Tab>("numbers");
  // The server enforces this too (403); this only hides buttons that would fail.
  const canEdit = user?.role !== "member";

  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-1.5">
        <h1 className="text-[42px] font-light tracking-[0.05em] text-t-primary leading-none">Settings</h1>
        <p className="text-[14px] text-t-secondary">
          Tracking numbers, campaigns, and who can see them.
        </p>
      </div>

      <div className="mt-7 flex flex-wrap gap-5 border-b border-b-subtle">
        {TABS.filter((t) => !t.ownerOnly || isOwner).map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`relative flex items-center gap-2 pb-3 text-[13px] font-medium transition-colors ${
              tab === t.key ? "text-t-primary" : "text-t-muted hover:text-t-secondary"
            }`}
          >
            <span>{t.icon}</span>
            {t.label}
            {tab === t.key && (
              <span className="absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-accent" />
            )}
          </button>
        ))}
      </div>

      <div className="mt-6">
        {tab === "numbers" && <NumbersTab canEdit={canEdit} />}
        {tab === "campaigns" && <CampaignsTab canEdit={canEdit} />}
        {tab === "statuses" && <StatusesTab canEdit={canEdit} />}
        {tab === "general" && <GeneralTab canEdit={canEdit} />}
        {tab === "team" && isOwner && <TeamTab />}
        {tab === "integrations" && isOwner && <IntegrationsTab />}
      </div>
    </div>
  );
}
