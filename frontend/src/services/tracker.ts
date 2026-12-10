import { api } from "@/services/api";
import type { ActivityItem } from "@/types/whatsapp";
import type { Project, ProjectInput, Subtask, Task, TaskInput } from "@/types/tracker";

export const trackerApi = {
  projects: () => api.get<Project[]>("/projects").then((r) => r.data),
  createProject: (input: ProjectInput) => api.post<Project>("/projects", input).then((r) => r.data),
  updateProject: (id: number, input: ProjectInput) => api.put<Project>(`/projects/${id}`, input).then((r) => r.data),
  deleteProject: (id: number) => api.delete(`/projects/${id}`),

  tasks: () => api.get<Task[]>("/tasks").then((r) => r.data),
  createTask: (input: TaskInput & { subtasks?: { title: string; is_done?: boolean }[] }) =>
    api.post<Task>("/tasks", input).then((r) => r.data),
  updateTask: (id: number, patch: Partial<TaskInput> & { position?: number }) =>
    api.put<Task>(`/tasks/${id}`, patch).then((r) => r.data),
  deleteTask: (id: number) => api.delete(`/tasks/${id}`),

  addSubtask: (taskId: number, title: string) =>
    api.post<Subtask>(`/tasks/${taskId}/subtasks`, { title }).then((r) => r.data),
  updateSubtask: (id: number, title: string, is_done: boolean) =>
    api.put<Subtask>(`/subtasks/${id}`, { title, is_done }).then((r) => r.data),
  deleteSubtask: (id: number) => api.delete(`/subtasks/${id}`),

  activity: () => api.get<ActivityItem[]>("/tracker/activity").then((r) => r.data),
};
