// Domain models — the typed shapes used across the app's data layer.
// These mirror the relational tables in the backend repo (victory-volcano-backend).

export type Role = "member" | "admin" | "super_admin";
export type Country = "PH" | "US";
export type VictoryStatus = "pending" | "approved" | "rejected" | "needs_revision";
export type HeadlineType = "win" | "milestone";
export type TargetType = "victory" | "headline";

export interface Employee {
  id: string;
  hubspot_contact_id: string | null;
  name: string;
  email: string | null;
  country: Country | null;
  position: string | null;
  department: string | null;
  group: string | null;
  role: Role;
  photo_url: string | null;
  active: boolean;
}

export interface Profile {
  id: string; // auth.users id
  employee_id: string | null;
  bio: string | null;
  emoji: string | null;
  pronouns: string | null;
  timezone: string | null;
  photo_url: string | null;
  theme_name: string;
}

export interface Attachment {
  id: string;
  name: string;
  type: string;
  size: number;
  dataUrl?: string;
  storagePath?: string;
  isImage: boolean;
}

export interface Comment {
  id: string;
  target_type: TargetType;
  target_id: string;
  author_id: string | null;
  author_name: string;
  text: string;
  attachments: Attachment[];
  created_at: string;
}

export interface Victory {
  id: string;
  legacy_id: string | null;
  honoree_id: string | null;
  honoree_name: string;
  nominator_id: string | null;
  nominator_name: string;
  country: string | null;
  department: string | null;
  position: string | null;
  value: string;
  story: string;
  status: VictoryStatus;
  eruptions: number;
  is_birthday: boolean;
  is_anniversary: boolean;
  anniversary_years: number | null;
  pubmat_config: unknown;
  attachments: Attachment[];
  approved_by_id: string | null;
  approved_by_name: string | null;
  approved_at: string | null;
  rejected_by_id: string | null;
  rejected_by_name: string | null;
  rejection_note: string | null;
  created_at: string;
}

export interface Headline {
  id: string;
  legacy_id: string | null;
  author_id: string | null;
  author_name: string;
  type: HeadlineType;
  title: string | null;
  text: string;
  mood: string | null;
  milestone_category: string | null;
  subject_id: string | null;
  subject_name: string | null;
  attachments: Attachment[];
  eruptions: number;
  created_at: string;
}

export interface Reaction {
  id: string;
  target_type: TargetType;
  target_id: string;
  emoji: string;
  user_id: string;
}

export interface ActivityEntry {
  id: string;
  action: string; // namespaced e.g. 'victory.approve'
  actor_id: string | null;
  actor_name: string | null;
  icon: string | null;
  label: string | null;
  detail: string | null;
  role: string | null;
  department: string | null;
  target_type: string | null;
  target_id: string | null;
  created_at: string;
}
