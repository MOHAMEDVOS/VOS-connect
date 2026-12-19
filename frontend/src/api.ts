/** Thin wrapper over the FastAPI backend: unwraps {success, data} once, here. */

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

let sessionExpiredHandler: (() => void) | null = null;

/** Called when the server refuses the token (401); AuthProvider shows the login page. */
export function onSessionExpired(fn: (() => void) | null) {
  sessionExpiredHandler = fn;
}

function expireSession() {
  setToken(null);
  sessionExpiredHandler?.();
}

export const errorMessage = (e: unknown, fallback: string): string => (e instanceof Error ? e.message : fallback);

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

  // A 401 body may not be JSON, so check the status first.
  if (res.status === 401) expireSession();

  let payload: any = null;
  try {
    payload = await res.json();
  } catch {
    if (!res.ok) throw new Error(`Request failed (${res.status})`);
    throw new Error("Server returned an unreadable response");
  }

  if (!res.ok || payload?.success === false) {
    throw new Error(payload?.error ?? `Request failed (${res.status})`);
  }
  return payload.data as T;
}

/** Plain links cannot send the auth header, so recordings are fetched with the token. */
export async function fetchBlob(url: string): Promise<Blob> {
  const token = getToken();
  const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (res.status === 401) expireSession();
  if (!res.ok) throw new Error(`Could not load recording (${res.status})`);
  return res.blob();
}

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
  leads: (params: { campaign_id?: string } = {}) => request<Lead[]>(`/leads${toQuery(params)}`),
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
  availableNumbers: (params: { area_code?: string }) =>
    request<AvailableNumber[]>(`/numbers/available${toQuery(params)}`),
  purchaseNumber: (body: PurchaseNumber) =>
    request<TrackingNumber>("/numbers/purchase", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateNumber: (id: string, body: Partial<PurchaseNumber>) =>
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
  saveIntegration: (setting: IntegrationSetting, body: object) =>
    request<Integrations>(`/integrations/${setting}`, { method: "PUT", body: JSON.stringify(body) }),
  resetIntegration: (setting: IntegrationSetting) =>
    request<Integrations>(`/integrations/${setting}`, { method: "DELETE" }),

  users: () => request<User[]>("/auth/users"),
  inviteUser: (body: { email: string; full_name?: string; role: string }) =>
    request<User>("/auth/users", { method: "POST", body: JSON.stringify(body) }),
  removeUser: (id: string) =>
    request<{ id: string }>(`/auth/users/${id}`, { method: "DELETE" }),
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
  setLeadStatus: (id: string, status: string) =>
    request<Lead>(`/leads/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status, note: null }),
    }),
  exportLeadsToSheet: (params: { campaign_id?: string; status?: string; q?: string } = {}) =>
    request<SheetExport>(`/leads/export${toQuery(params)}`),
  leadStatuses: () => request<CustomStatus[]>("/lead-statuses"),
  createLeadStatus: (name: string, color: string, description?: string) =>
    request<CustomStatus>("/lead-statuses", {
      method: "POST",
      body: JSON.stringify({ name, color, description: description || null }),
    }),
  updateLeadStatus: (id: string, description: string) =>
    request<CustomStatus>(`/lead-statuses/${id}`, { method: "PATCH", body: JSON.stringify({ description }) }),
  builtinStatuses: () => request<BuiltinStatus[]>("/lead-statuses/builtin"),
  updateBuiltinStatus: (key: string, body: { label: string; color: string; description: string | null }) =>
    request<{ key: string }>(`/lead-statuses/builtin/${encodeURIComponent(key)}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteLeadStatus: (id: string) =>
    request<{ id: string }>(`/lead-statuses/${id}`, { method: "DELETE" }),
};

export type LeadStatus = string;

/** `description` tells the AI when to pick this status. */
export type CustomStatus = { id: string; name: string; color: string; description: string | null; label?: string };

/** A built-in status as this tenant sees it: `key` is fixed, label/color/description are editable. */
export type BuiltinStatus = { key: string; label: string; color: string; description: string | null };

export type Role = "owner" | "admin" | "member";

export interface User {
  id: string;
  email: string;
  full_name: string | null;
  role: Role;
  is_owner?: boolean;
  is_active?: boolean;
  avatar_url?: string | null;
}

export interface PublicConfig {
  google_client_id: string;
}

/** Inclusive YYYY-MM-DD bounds; empty means no limit. */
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
  mailed: number;
  leads: number;
  interested: number;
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

/** `truncated`: the sheet holds only the first rows; the filters matched more. */
export interface SheetExport {
  url: string;
  truncated: boolean;
}

export type SettingSource = "owner" | "server" | null;

export interface Integrations {
  assemblyai: { configured: boolean; source: SettingSource; masked: string | null };
  twilio: {
    configured: boolean;
    source: SettingSource;
    account_sid_masked: string | null;
    signature_verification: boolean;
  };
  public_base_url: string;
  public_base_url_source: SettingSource;
  webhooks: { twilio_voice: string; twilio_sms: string };
  recording_announcement: string;
  recording_announcement_source: SettingSource;
}

export type IntegrationSetting = "assemblyai" | "twilio" | "public-url" | "recording-announcement";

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
  audio_url?: string;
}

export interface Campaign {
  id: string;
  name: string;
  list_name: string | null;
  mailed_at: string | null;
  mailed_count: number;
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
  contact_count: number;
  call_count: number;
  sms_count: number;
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

/** Transcript fields that list endpoints add to a call. */
export interface TranscriptFields {
  transcript_status: TranscriptInfo["status"] | null;
  summary: string | null;
  intent: Intent | null;
  /** The homeowner's name as the AI heard it on the call; shown instead of the phone number. */
  caller_name?: string | null;
}

export interface LeadNote {
  id: string;
  body: string;
  created_at: string;
  author: string | null;
}

export interface Contact extends TranscriptFields {
  id: string;
  kind: "call" | "sms";
  direction: "inbound" | "outbound";
  occurred_at: string;
  duration_seconds: number | null;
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
