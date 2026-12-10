import { create } from "zustand";
import { errorMessage } from "@/services/api";
import { authApi } from "@/services/auth";
import { trackerApi } from "@/services/tracker";
import type { UserBrief } from "@/types/auth";
import type { Project, ProjectInput, Subtask, Task, TaskInput } from "@/types/tracker";

interface TrackerState {
  projects: Project[];
  tasks: Task[];
  users: UserBrief[];
  loaded: boolean;
  loading: boolean;
  error: string | null;
  load: (force?: boolean) => Promise<void>;
  refreshProjects: () => Promise<void>;
  createProject: (input: ProjectInput) => Promise<Project>;
  updateProject: (id: number, input: ProjectInput) => Promise<Project>;
  deleteProject: (id: number) => Promise<void>;
  createTask: (input: TaskInput, subtasks?: string[]) => Promise<Task>;
  updateTask: (id: number, patch: Partial<TaskInput> & { position?: number }) => Promise<Task>;
  deleteTask: (id: number) => Promise<void>;
  addSubtask: (taskId: number, title: string) => Promise<void>;
  updateSubtask: (subtask: Subtask) => Promise<void>;
  deleteSubtask: (subtask: Subtask) => Promise<void>;
}

const replaceTask = (tasks: Task[], task: Task) => tasks.map((t) => (t.id === task.id ? task : t));

export const useTrackerStore = create<TrackerState>((set, get) => ({
  projects: [],
  tasks: [],
  users: [],
  loaded: false,
  loading: false,
  error: null,

  load: async (force = false) => {
    if (get().loading || (get().loaded && !force)) return;
    set({ loading: true, error: null });
    try {
      const [projects, tasks, users] = await Promise.all([
        trackerApi.projects(),
        trackerApi.tasks(),
        authApi.users().catch(() => [] as UserBrief[]),
      ]);
      set({ projects, tasks, users, loaded: true });
    } catch (e) {
      set({ error: errorMessage(e) });
    } finally {
      set({ loading: false });
    }
  },

  refreshProjects: async () => {
    set({ projects: await trackerApi.projects() });
  },

  createProject: async (input) => {
    const project = await trackerApi.createProject(input);
    set({ projects: [project, ...get().projects] });
    return project;
  },

  updateProject: async (id, input) => {
    const project = await trackerApi.updateProject(id, input);
    set({ projects: get().projects.map((p) => (p.id === id ? project : p)) });
    return project;
  },

  deleteProject: async (id) => {
    await trackerApi.deleteProject(id);
    set({ projects: get().projects.filter((p) => p.id !== id), tasks: get().tasks.filter((t) => t.project_id !== id) });
  },

  createTask: async (input, subtasks = []) => {
    const task = await trackerApi.createTask({ ...input, subtasks: subtasks.map((title) => ({ title })) });
    set({ tasks: [task, ...get().tasks] });
    void get().refreshProjects();
    return task;
  },

  updateTask: async (id, patch) => {
    const prev = get().tasks;
    // Optimistic for status/position moves (Kanban drag and drop).
    set({ tasks: prev.map((t) => (t.id === id ? { ...t, ...patch } : t)) });
    try {
      const task = await trackerApi.updateTask(id, patch);
      set({ tasks: replaceTask(get().tasks, task) });
      if ("status" in patch || "project_id" in patch) void get().refreshProjects();
      return task;
    } catch (e) {
      set({ tasks: prev });
      throw e;
    }
  },

  deleteTask: async (id) => {
    await trackerApi.deleteTask(id);
    set({ tasks: get().tasks.filter((t) => t.id !== id) });
    void get().refreshProjects();
  },

  addSubtask: async (taskId, title) => {
    const st = await trackerApi.addSubtask(taskId, title);
    set({ tasks: get().tasks.map((t) => (t.id === taskId ? { ...t, subtasks: [...t.subtasks, st] } : t)) });
  },

  updateSubtask: async (subtask) => {
    const st = await trackerApi.updateSubtask(subtask.id, subtask.title, subtask.is_done);
    set({
      tasks: get().tasks.map((t) =>
        t.id === st.task_id ? { ...t, subtasks: t.subtasks.map((s) => (s.id === st.id ? st : s)) } : t,
      ),
    });
  },

  deleteSubtask: async (subtask) => {
    await trackerApi.deleteSubtask(subtask.id);
    set({
      tasks: get().tasks.map((t) =>
        t.id === subtask.task_id ? { ...t, subtasks: t.subtasks.filter((s) => s.id !== subtask.id) } : t,
      ),
    });
  },
}));
