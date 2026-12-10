export type TaskStatus = "backlog" | "todo" | "in_progress" | "on_hold" | "completed" | "cancelled";
export type Priority = "low" | "medium" | "high" | "critical";
export type ProjectStatus = "planning" | "active" | "on_hold" | "completed" | "cancelled";

export interface ProjectInput {
  name: string;
  description: string;
  status: ProjectStatus;
  start_date: string | null;
  end_date: string | null;
  owner_id: number | null;
}

export interface Project extends ProjectInput {
  id: number;
  created_at: string;
  updated_at: string;
  task_count: number;
  completed_count: number;
  progress: number;
}

export interface Subtask {
  id: number;
  task_id: number;
  title: string;
  is_done: boolean;
  position: number;
}

export interface TaskInput {
  title: string;
  description: string;
  project_id: number | null;
  assignee_id: number | null;
  priority: Priority;
  status: TaskStatus;
  start_date: string | null;
  due_date: string | null;
  notes: string;
}

export interface Task extends TaskInput {
  id: number;
  code: string;
  completed_at: string | null;
  position: number;
  created_at: string;
  updated_at: string;
  subtasks: Subtask[];
}
