export type PageId =
  | 'dashboard'
  | 'whatsapp'
  | 'contacts'
  | 'campaigns'
  | 'batches'
  | 'templates'
  | 'logs'
  | 'reports'
  | 'settings'
  | 'help';

export interface WhatsAppStatus {
  id: number;
  session_name: string;
  status:
    | 'disconnected'
    | 'launching'
    | 'awaiting_qr_or_confirmation'
    | 'connected_verified'
    | 'connected_user_confirmed'
    | 'session_expired'
    | 'error';
  is_connected: boolean;
  verification_mode: string;
  browser_profile_path: string;
  active_batch_id: number | null;
  last_connected_at: string | null;
  last_checked_at: string | null;
  last_error: string | null;
  notes: string | null;
  chrome_detected: boolean;
  chrome_path: string | null;
  playwright_available: boolean;
  browser_process_running: boolean;
  whatsapp_web_url: string;
}

export interface Contact {
  id: number;
  name: string;
  phone: string;
  raw_phone: string;
  country_code: string;
  company: string;
  email: string;
  city: string;
  consent_status: 'opted_in' | 'pending' | 'unknown' | 'opted_out';
  consent_date: string | null;
  consent_source: string;
  consent_verified: boolean;
  eligible: boolean;
  notes: string;
  tags: string;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface ContactGroup {
  id: number;
  name: string;
  description: string;
  color: string;
  total_members: number;
  eligible_members: number;
  created_at: string;
}

export interface MessageTemplate {
  id: number;
  name: string;
  category: string;
  body: string;
  include_opt_out: boolean;
  opt_out_text: string;
  variables_used: string[];
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface BatchSummary {
  id: number;
  batch_uid: string;
  campaign_id: number;
  campaign_name: string;
  campaign_daily_limit: number;
  day_number: number;
  planned_date: string;
  contact_range_start: number;
  contact_range_end: number;
  total_contacts: number;
  processed_contacts: number;
  confirmed_sent: number;
  failed: number;
  skipped: number;
  opted_out: number;
  needs_review: number;
  prepared: number;
  awaiting_confirmation: number;
  pending_contacts: number;
  progress_pct: number;
  status: string;
  is_locked_future: boolean;
  is_demo: boolean;
  started_at: string | null;
  completed_at: string | null;
}

export interface BatchContactItem {
  batch_contact_id: number;
  contact_id: number;
  sequence_order: number;
  name: string;
  phone: string;
  company: string;
  city: string;
  consent_status: string;
  consent_source: string;
  rendered_message: string;
  status: string;
  processed_at: string | null;
  confirmed_at: string | null;
  error_reason: string;
  notes: string;
}

export interface Campaign {
  id: number;
  name: string;
  client_name: string;
  description: string;
  campaign_type: string;
  start_date: string;
  estimated_completion_date: string;
  daily_limit: number;
  skip_weekends: boolean;
  status: string;
  total_contacts: number;
  eligible_contacts: number;
  excluded_contacts: number;
  total_batches: number;
  completed_batches: number;
  processed_contacts: number;
  confirmed_sent: number;
  failed: number;
  skipped: number;
  opted_out: number;
  needs_review: number;
  pending_contacts: number;
  progress_pct: number;
  is_demo: boolean;
  message_version: {
    id: number;
    template_id: number | null;
    template_name: string;
    body: string;
    include_opt_out: boolean;
    opt_out_text: string | null;
    media_filename: string | null;
  } | null;
  batches?: BatchSummary[];
  created_at: string;
  updated_at: string;
}

export interface DailyAllowance {
  date: string;
  timezone: string;
  overall_daily_limit: number;
  total_processed: number;
  confirmed_sent: number;
  failed: number;
  skipped: number;
  needs_review: number;
  opted_out: number;
  remaining: number;
}

export interface DashboardData {
  is_demo: boolean;
  today: string;
  timezone: string;
  cards: {
    total_contacts: number;
    eligible_contacts: number;
    total_campaigns: number;
    active_campaigns: number;
    today_daily_limit: number;
    today_processed: number;
    today_remaining: number;
    confirmed_sent: number;
    pending: number;
    failed: number;
    needs_review: number;
    opted_out: number;
  };
  charts: {
    daily_activity: { date: string; label: string; confirmed_sent: number; failed: number; processed: number }[];
    campaign_progress: { id: number; name: string; confirmed_sent: number; failed: number; pending: number; progress_pct: number }[];
    sent_vs_failed: { name: string; value: number; color: string }[];
    eligibility_distribution: { name: string; value: number; color: string }[];
  };
  todays_batch: BatchSummary | null;
  allowance: DailyAllowance;
  recent_activity: {
    id: number;
    category: string;
    action: string;
    severity: string;
    summary: string;
    created_at: string;
  }[];
}

export interface AppSettings {
  app_name: string;
  company_name: string;
  company_logo: string;
  default_country_code: string;
  default_daily_limit: number;
  overall_daily_limit: number;
  timezone: string;
  working_days: number[];
  theme: 'light' | 'dark';
  browser_profile_location: string;
  database_location: string;
  export_folder: string;
  backup_location: string;
  auto_local_backup: boolean;
  auto_send_enabled?: boolean;
  demo_mode: boolean;
}
