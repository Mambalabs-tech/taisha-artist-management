import type { TaskPriority, TaskStatus } from '@/lib/artist-workspace/work-item-validation';

export interface OperationalStats {
  activeProjects: number;
  pendingTasks: number;
  completedTasks: number;
  overdueTasks: number;
  upcomingSessions: number;
  pendingCorrespondence: number;
  outreachOpportunities: number;
}

export type ScheduleKind =
  | 'meeting'
  | 'recording'
  | 'rehearsal'
  | 'interview'
  | 'deadline'
  | 'event';

export interface ScheduleItem {
  id: string;
  kind: ScheduleKind;
  eventType: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  location: string | null;
  projectName: string | null;
  source: 'calendar' | 'recording' | 'task';
  taskId?: string;
}

export interface TaskOverviewItem {
  id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  due_at: string | null;
  projectTitle: string | null;
  assigneeName: string | null;
  assignee_user_id: string | null;
}

export interface TaskOverview {
  myTasks: TaskOverviewItem[];
  teamTasks: TaskOverviewItem[];
  urgentTasks: TaskOverviewItem[];
  overdueTasks: TaskOverviewItem[];
}

export interface ActiveProjectItem {
  id: string;
  name: string;
  progress: number;
  status: string;
  managerName: string | null;
  deadline: string | null;
}

export type OperationalActivityType =
  | 'project'
  | 'task'
  | 'correspondence'
  | 'recording'
  | 'outreach';

export interface OperationalActivityItem {
  id: string;
  type: OperationalActivityType;
  title: string;
  detail: string;
  timestamp: string;
  actorName: string | null;
  taskId?: string;
  projectId?: string;
}

export interface UpcomingFollowUpItem {
  id: string;
  contactName: string;
  opportunity: string | null;
  lastCommunication: string | null;
  nextFollowUp: string;
  title: string;
  priority: string;
}

export interface OperationalDashboardData {
  generatedAt: string;
  stats: OperationalStats;
  todaySchedule: ScheduleItem[];
  taskOverview: TaskOverview;
  activeProjects: ActiveProjectItem[];
  recentActivity: OperationalActivityItem[];
  upcomingFollowUps: UpcomingFollowUpItem[];
}
