/** Thin wrapper over the FastAPI backend.
 *
 * The API always answers {success, data} or {success, error}, so unwrapping
 * happens here once rather than at every call site.
 */

const TOKEN_KEY = "resva_token";

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* private browsing -- session stays in memory only */
  }
}

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });

  let payload: any = null;
  try {
    payload = await res.json();
  } catch {
    throw new ApiError("Server returned an unreadable response", res.status);
  }

  if (!res.ok || payload?.success === false) {
    // An expired token should drop you at the login screen, not show an error
    // you can do nothing about.
    if (res.status === 401) setToken(null);
    throw new ApiError(payload?.error ?? `Request failed (${res.status})`, res.status);
  }
  return payload.data as T;
}

/** Drops unset/empty values -- URLSearchParams would stringify `undefined`
 *  itself as the literal "undefined" otherwise. */
function toQuery(params: Record<string, string | undefined>): string {
  const q = new URLSearchParams(
    Object.entries(params).filter(([, v]) => v) as [string, string][]
  ).toString();
  return q ? `?${q}` : "";
}


export const api = {
  publicConfig: () => request<PublicConfig>("/public/config"),
  loginWithGoogle: (credential: string) =>
    request<{ token: string; user: User }>("/auth/google", {
      method: "POST",
      body: JSON.stringify({ credential }),
    }),
  me: () => request<User>("/auth/me"),
  summary: (range: RangeParams = {}) => request<Summary>(`/stats/summary${toQuery(range)}`),
  campaignStats: (range: RangeParams = {}) =>
    request<CampaignStat[]>(`/stats/campaigns${toQuery(range)}`),
  oneCampaignStat: (id: string, range: RangeParams = {}) =>
    request<CampaignStat>(`/stats/campaigns/${id}${toQuery(range)}`),
  busiest: (params: RangeParams & { campaign_id?: string } = {}) =>
    request<Busiest>(`/stats/busiest${toQuery(params)}`),
  settings: () => request<{ timezone: string }>("/settings"),
  updateTimezone: (timezone: string) =>
    request<{ timezone: string }>("/settings", { method: "PUT", body: JSON.stringify({ timezone }) }),
  campaign: (id: string) => request<Campaign>(`/campaigns/${id}`),
  createCampaign: (body: NewCampaign) =>
    request<Campaign>("/campaigns", { method: "POST", body: JSON.stringify(body) }),
  updateCampaign: (id: string, body: Partial<NewCampaign>) =>
    request<Campaign>(`/campaigns/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  leads: (params: { campaign_id?: string; status?: string; q?: string } = {}) =>
    request<Lead[]>(`/leads${toQuery(params)}`),
  lead: (id: string) => request<LeadDetail>(`/leads/${id}`),
  transcribe: (contactId: string) =>
    request<TranscriptInfo>(`/recordings/${contactId}/transcribe`, { method: "POST" }),
  transcript: (contactId: string) => request<TranscriptInfo>(`/recordings/${contactId}/transcript`),
  leadNotes: (id: string) => request<LeadNote[]>(`/leads/${id}/notes`),
  addNote: (id: string, body: string) =>
    request<LeadNote>(`/leads/${id}/notes`, { method: "POST", body: JSON.stringify({ body }) }),
  deleteNote: (leadId: string, noteId: string) =>
    request<{ id: string }>(`/leads/${leadId}/notes/${noteId}`, { method: "DELETE" }),

  numbers: () => request<TrackingNumber[]>("/numbers"),
  availableNumbers: (params: { area_code?: string; contains?: string }) =>
    request<AvailableNumber[]>(`/numbers/available${toQuery(params)}`),
  purchaseNumber: (body: PurchaseNumber) =>
    request<TrackingNumber>("/numbers/purchase", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateNumber: (id: string, body: Partial<PurchaseNumber> & { is_active?: boolean }) =>
    request<TrackingNumber>(`/numbers/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  releaseNumber: (id: string) =>
    request<{ id: string }>(`/numbers/${id}`, { method: "DELETE" }),

  recordings: (params: {
    campaign_id?: string; status?: string; kind?: string;
    date_from?: string; date_to?: string; q?: string;
  } = {}) => request<Recording[]>(`/recordings${toQuery(params)}`),

  integrations: () => request<Integrations>("/integrations"),

  users: () => request<User[]>("/auth/users"),
  inviteUser: (body: { email: string; full_name?: string; role: string }) =>
    request<User>("/auth/users", { method: "POST", body: JSON.stringify(body) }),
  removeUser: (id: string) =>
    request<{ id: string }>(`/auth/users/${id}`, { method: "DELETE" }),
  bulkDeleteLeads: (ids: string[]) =>
    request<BulkDeleteResult>("/leads/bulk-delete", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
  bulkDeleteCampaigns: (ids: string[]) =>
    request<BulkDeleteCampaignsResult>("/campaigns/bulk-delete", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
  bulkDeleteRecordings: (ids: string[]) =>
    request<BulkDeleteResult>("/recordings/bulk-delete", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
  setLeadStatus: (id: string, status: string, note?: string) =>
    request<Lead>(`/leads/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status, note: note || null }),
    }),
  exportLeadsToSheet: (params: { campaign_id?: string; status?: string; q?: string } = {}) =>
    request<{ url: string }>(`/leads/export${toQuery(params)}`),
  exportRecordingsToSheet: (params: {
    campaign_id?: string; status?: string; kind?: string; date_from?: string; date_to?: string; q?: string;
  } = {}) => request<{ url: string }>(`/recordings/export${toQuery(params)}`),
  leadStatuses: () => request<CustomStatus[]>("/lead-statuses"),
  createLeadStatus: (name: string, color: string) =>
    request<CustomStatus>("/lead-statuses", { method: "POST", body: JSON.stringify({ name, color }) }),
  deleteLeadStatus: (id: string) =>
    request<{ id: string }>(`/lead-statuses/${id}`, { method: "DELETE" }),
};

/** The five built-in statuses. New, Interested and Not interested drive the KPI math
 *  in stats.ts. "needs follow-up" and "needs manual review" are set by the call
 *  transcript job or by a person, and are not KPI inputs. A tenant's custom statuses
 *  (CustomStatus below) are extra buckets on top, never a KPI input themselves. */
export const BUILTIN_STATUSES = ["new", "interested", "not interested", "needs follow-up", "needs manual review"] as const;

export type LeadStatus = string;

export type CustomStatus = { id: string; name: string; color: string };

/** One answer to "what colour is this status": fixed for built-ins, chosen in Settings for custom ones. */
export const statusColor = (name: string, custom?: CustomStatus[] | null): string | undefined =>
  BUILTIN_STATUS_COLORS[name] ?? custom?.find((c) => c.name === name)?.color;

/** The built-in statuses can't be edited, so their colours are fixed here -- one
 *  place for the filter chips and the badges. Each is distinct from the others and
 *  from the red "Needs attention" alert. */
export const BUILTIN_STATUS_COLORS: Record<string, string> = {
  new: "#2563eb",
  interested: "#0f9d58",
  "not interested": "#64748b",
  "needs follow-up": "#d97706",
  "needs manual review": "#7c3aed",
};

export const STATUS_COLORS = [
  "#2563eb", "#0f9d58", "#d97706", "#dc2626",
  "#7c3aed", "#0891b2", "#db2777", "#64748b",
] as const;

export interface User {
  id: string;
  tenant_id: string;
  email: string;
  full_name: string | null;
  role: string;
  is_owner?: boolean;
  is_active?: boolean;
  avatar_url?: string | null;
}

export interface PublicConfig {
  google_client_id: string;
}

/** Optional inclusive YYYY-MM-DD bounds; empty means no limit (toQuery drops empties). */
export type RangeParams = {
  date_from?: string;
  date_to?: string;
};

/** Contacts (calls + texts) per hour 0-23 and per weekday 1=Mon..7=Sun, in `timezone`. */
export interface Busiest {
  timezone: string;
  hours: { hour: number; contacts: number }[];
  weekdays: { dow: number; contacts: number }[];
}

export interface Summary {
  campaigns: number;
  mailed: number;
  leads: number;
  interested: number;
  calls: number;
  texts: number;
  answered: number;
  missed: number;
  response_rate: number | null;
  interested_rate: number | null;
  /** answered / (answered + missed); calls with an unknown outcome are left out */
  answer_rate: number | null;
  /** answered calls only */
  avg_call_seconds: number | null;
}

export interface CampaignStat {
  id: string;
  name: string;
  list_name: string | null;
  mailed_at: string | null;
  mailed_count: number;
  leads: number;
  interested: number;
  not_interested: number;
  /** Leads per status name, only statuses that have any. */
  by_status: Record<string, number>;
  calls: number;
  texts: number;
  answered: number;
  missed: number;
  response_rate: number | null;
  interested_rate: number | null;
  answer_rate: number | null;
  avg_call_seconds: number | null;
}

export interface TrackingNumber {
  id: string;
  name: string | null;
  phone_e164: string;
  destination_e164: string;
  provider: string;
  provider_number_id?: string | null;
  is_active: boolean;
  whisper_message: string | null;
  record_calls: boolean;
  forward_sms: boolean;
  campaign_id: string | null;
  campaign_name?: string | null;
  contact_count?: number;
}

export interface AvailableNumber {
  phone_e164: string;
  friendly: string | null;
  locality: string | null;
  region: string | null;
}

export interface PurchaseNumber {
  campaign_id: string;
  phone_e164: string;
  destination_e164: string;
  name?: string | null;
  whisper_message?: string | null;
  record_calls?: boolean;
  forward_sms?: boolean;
}

export interface Integrations {
  twilio: {
    configured: boolean;
    account_sid_masked: string | null;
    signature_verification: boolean;
  };
  public_base_url: string;
  webhooks: { twilio_voice: string; twilio_sms: string };
  recording_announcement: string;
}

export interface BulkDeleteResult {
  deleted: string[];
  skipped: string[];
}

export interface BulkDeleteCampaignsResult {
  deleted: string[];
  blocked: string[];
  blocked_reason: string | null;
}

export interface Recording extends TranscriptFields {
  id: string;
  kind: "call" | "sms";
  occurred_at: string;
  duration_seconds: number | null;
  was_answered: boolean | null;
  lead_id: string;
  phone_e164: string;
  lead_status: LeadStatus;
  campaign_id: string;
  campaign_name: string;
  tracking_number: string | null;
  audio_url?: string;
}

export interface Campaign {
  id: string;
  name: string;
  list_name: string | null;
  mailed_at: string | null;
  mailed_count: number;
  notes: string | null;
  tracking_numbers: TrackingNumber[];
}

export interface NewCampaign {
  name: string;
  list_name?: string | null;
  mailed_at?: string | null;
  mailed_count?: number;
}

export interface Lead {
  id: string;
  campaign_id: string;
  campaign_name?: string;
  phone_e164: string;
  first_contact_at: string;
  last_contact_at: string;
  status: LeadStatus;
  status_note: string | null;
  contact_count: number;
  call_count: number;
  sms_count: number;
  needs_attention: boolean;
}

export type Intent = "interested" | "not_interested" | "wrong_number" | "callback_requested" | "unclear";

/** One spoken word; start and end are seconds into the recording. */
export interface TranscriptWord {
  word: string;
  start: number;
  end: number;
  speaker: string | null;
}

/** `transcript` (the text) and `words` only come from the single-call endpoint, never from lists. */
export interface TranscriptInfo {
  status: "processing" | "completed" | "failed";
  summary: string | null;
  intent: Intent | null;
  error: string | null;
  transcript?: string | null;
  words?: TranscriptWord[] | null;
}

/** The transcript columns list endpoints add to a call. */
export interface TranscriptFields {
  transcript_status: TranscriptInfo["status"] | null;
  summary: string | null;
  intent: Intent | null;
}

/** null when the call has never been transcribed. */
export const transcriptOf = (c: TranscriptFields): TranscriptInfo | null =>
  c.transcript_status ? { status: c.transcript_status, summary: c.summary, intent: c.intent, error: null } : null;

export interface LeadNote {
  id: string;
  body: string;
  created_at: string;
  author_id: string | null;
  author: string | null;
}

export interface Contact extends TranscriptFields {
  id: string;
  kind: "call" | "sms";
  direction: string;
  occurred_at: string;
  duration_seconds: number | null;
  recording_url: string | null;
  audio_url?: string;
  was_answered: boolean | null;
  body: string | null;
}

export interface LeadDetail extends Lead {
  contacts: Contact[];
  status_history: {
    from_status: string | null;
    to_status: string;
    note: string | null;
    changed_at: string;
    changed_by: string | null;
  }[];
}
