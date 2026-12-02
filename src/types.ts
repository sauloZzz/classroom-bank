// Data shapes returned by the server (server.py).

export type Role = "student" | "teacher" | "admin";
export type ConceptCategory = "credit" | "bonus" | "debit";
export type TransactionCategory = ConceptCategory | "deposit" | "withdrawal" | "reversal" | "challenge";
export type LessonCategory = "saving" | "budget" | "consumption" | "security" | "tip" | "challenge";

export interface Course {
  grade: number | null;
  section: string | null;
}

export interface User extends Course {
  id: number;
  username: string;
  full_name: string;
  role: Role;
  card_uid: string | null;
  active: number;
  created_at: string;
  available: number;
  saved: number;
}

export interface AdminUser extends User {
  class_size: number;
  tx_count: number;
}

export interface SearchStudent extends User {
  in_my_class: number | boolean;
}

export interface Transaction {
  id: number;
  student_id?: number;
  account?: "available" | "goal";
  category: TransactionCategory;
  concept: string;
  note: string;
  amount: number;
  author_name: string;
  reverses_id: number | null;
  reversed: number;
  created_at: string;
}

/** Transaction including the student's data (teacher and admin views). */
export interface DetailedTransaction extends Transaction, Course {
  student: string;
  username: string;
}

export interface Goal {
  id: number;
  name: string;
  target: number;
  target_date: string | null;
  closed: number;
  created_at: string;
  balance: number;
}

export interface Concept {
  id: number;
  name: string;
  category: ConceptCategory;
  amount: number;
  description: string;
  active?: number;
}

export interface Lesson {
  id: number;
  title: string;
  category: LessonCategory;
  body: string;
  reward: number;
  active?: number;
  created_at: string;
  completed?: number | boolean;
  completions?: number;
}

export interface Notification {
  kind: TransactionCategory | "goal" | "lesson";
  text: string;
  amount: number;
  date: string;
  detail: string;
  isNew: boolean;
}

export interface StudentSummary {
  profile: User;
  goals: Goal[];
  transactions: Transaction[];
  breakdown: { credits: number; bonuses: number; debits: number; corrections: number; saved: number };
  notifications: Notification[];
  teachers: { full_name: string }[];
}

export interface AdminSummary {
  students: number;
  teachers: number;
  available: number;
  saved: number;
  today: number;
  month: { category: TransactionCategory; total: number; n: number }[];
  courses: { grade: number; section: string; students: number; available: number; saved: number }[];
  latest: DetailedTransaction[];
}

export interface ReportRow extends Course {
  key: string | number;
  label: string;
  students: number;
  transactions: number;
  credits: number;
  bonuses: number;
  debits: number;
  corrections: number;
  net: number;
}

export interface Report {
  groupBy: "course" | "student";
  rows: ReportRow[];
}

export interface AdminAccount {
  user: User;
  goals: Goal[];
  transactions: DetailedTransaction[];
}

export interface AuditEntry {
  id: number;
  user_id: number | null;
  user_name: string;
  action: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface Config {
  grades: number[];
  sections: string[];
  lessonCategories: LessonCategory[];
  /** Optional school name set in server.py (INSTITUTION_NAME). */
  institution?: string;
}

export type ReaderError = "missing_pyscard" | "plug_reader" | "reader_error" | "no_connection";

export interface ReaderState {
  connected: boolean;
  name?: string | null;
  error: ReaderError | null;
}

/** Live events sent by the server through /api/events. */
export type ServerEvent =
  | ({ type: "reader" } & ReaderState)
  | { type: "notice"; code: "card_read_failed" }
  | { type: "card"; uid: string; registered: false }
  | { type: "card"; uid: string; registered: true; active: boolean; userId: number; username: string | null }
  | { type: "change"; studentId?: number };

export type CardEvent = Extract<ServerEvent, { type: "card" }>;

export interface TransactionResponse {
  ok: true;
  available: number;
  category: TransactionCategory;
  amount: number;
}
