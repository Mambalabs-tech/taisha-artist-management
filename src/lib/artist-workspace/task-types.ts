import type { TaskPriority, TaskStatus } from './work-item-validation';

export interface ArtistTask {
  id: string;
  account_id: string;
  project_id: string;
  parent_task_id: string | null;
  milestone_id: string | null;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  assignee_user_id: string | null;
  start_at: string | null;
  due_at: string | null;
  estimate_minutes: number | null;
  completed_at: string | null;
  archived_at: string | null;
  created_by_user_id: string | null;
  reminder_sent_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskCommentRow {
  id: string;
  task_id: string;
  author_user_id: string | null;
  body: string;
  created_at: string;
  updated_at: string;
}

export interface TaskAttachmentRow {
  id: string;
  task_id: string;
  original_name: string;
  content_type: string;
  file_size: number;
  uploaded_by_user_id: string | null;
  created_at: string;
}

export interface TaskActivityRow {
  id: string;
  task_id: string;
  actor_user_id: string | null;
  action: string;
  field: string | null;
  old_value: string | null;
  new_value: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export type TaskReviewStatus = 'pending' | 'approved' | 'revision_requested';

export interface TaskReviewRow {
  id: string;
  task_id: string;
  requested_by_user_id: string | null;
  reviewer_user_id: string | null;
  status: TaskReviewStatus;
  note: string | null;
  decision_note: string | null;
  decided_by_user_id: string | null;
  decided_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskMember {
  user_id: string;
  full_name: string | null;
  email: string | null;
  account_role?: string | null;
}

export interface TaskProjectOption {
  id: string;
  title: string;
  status?: string | null;
  target_date?: string | null;
  manager_user_id?: string | null;
  archived_at?: string | null;
}

export interface TaskListResponse {
  tasks: ArtistTask[];
  projects: TaskProjectOption[];
  members: TaskMember[];
  currentUserId: string;
}

export interface TaskDetailResponse {
  task: ArtistTask;
  project: TaskProjectOption | null;
  comments: TaskCommentRow[];
  attachments: TaskAttachmentRow[];
  activities: TaskActivityRow[];
  reviews: TaskReviewRow[];
  subtasks: ArtistTask[];
}
