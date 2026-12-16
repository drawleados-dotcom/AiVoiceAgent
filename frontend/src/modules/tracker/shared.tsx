import { useEffect, useState, type ReactNode } from "react";
import { CircleCheck, Circle, Plus, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox, DatePicker, Field, Input, Select, Textarea } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { errorMessage } from "@/services/api";
import { toast } from "@/stores/toastStore";
import { useTrackerStore } from "@/stores/trackerStore";
import type { Project, ProjectInput, Task, TaskInput } from "@/types/tracker";
import { cn } from "@/utils/cn";
import { PRIORITIES, PROJECT_STATUSES, TASK_STATUSES, priorityMeta, projectStatusMeta, taskStatusMeta } from "@/utils/constants";
import { formatDateOnly, formatDateTime, todayKey } from "@/utils/format";

/** Loads tracker data on mount; refreshes in the background when already loaded. */
export function useTracker() {
  const state = useTrackerStore();
  useEffect(() => {
    const s = useTrackerStore.getState();
    void s.load(s.loaded);
  }, []);
  return state;
}

export function TaskStatusBadge({ status }: { status: string }) {
  const m = taskStatusMeta(status);
  return <Badge tone={m.tone}>{m.label}</Badge>;
}

export function ProjectStatusBadge({ status }: { status: string }) {
  const m = projectStatusMeta(status);
  return <Badge tone={m.tone}>{m.label}</Badge>;
}

export function PriorityLabel({ priority, className }: { priority: string; className?: string }) {
  const m = priorityMeta(priority);
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-ink", className)}>
      <span className={cn("h-2 w-2 rounded-full", m.dot)} />
      {m.label}
    </span>
  );
}

export const isClosed = (t: Task) => t.status === "completed" || t.status === "cancelled";
export const isOverdue = (t: Task) => !!t.due_date && !isClosed(t) && t.due_date < todayKey();

const EMPTY_TASK: TaskInput = {
  title: "",
  description: "",
  project_id: null,
  assignee_id: null,
  priority: "medium",
  status: "todo",
  start_date: null,
  due_date: null,
  notes: "",
};

const toInput = (t: Task): TaskInput => ({
  title: t.title,
  description: t.description,
  project_id: t.project_id,
  assignee_id: t.assignee_id,
  priority: t.priority,
  status: t.status,
  start_date: t.start_date,
  due_date: t.due_date,
  notes: t.notes,
});

function SubtaskList({ task, pending, setPending }: { task: Task | null; pending: string[]; setPending: (v: string[]) => void }) {
  const { addSubtask, updateSubtask, deleteSubtask } = useTrackerStore();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  const add = async () => {
    const title = draft.trim();
    if (!title) return;
    if (!task) {
      setPending([...pending, title]);
      setDraft("");
      return;
    }
    setBusy(true);
    try {
      await addSubtask(task.id, title);
      setDraft("");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const guard = (p: Promise<void>) => p.catch((e) => toast.error(errorMessage(e)));
  const items = task?.subtasks ?? [];
  const done = items.filter((s) => s.is_done).length;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-medium text-ink">Subtasks</span>
        {task && items.length > 0 && (
          <span className="text-xs text-muted">
            {done}/{items.length}
          </span>
        )}
      </div>
      {(task ? items.length : pending.length) > 0 && (
        <ul className="flex flex-col divide-y divide-line rounded-md border border-line">
          {task
            ? items.map((s) => (
                <li key={s.id} className="flex min-h-10 items-center gap-2 px-3">
                  <Checkbox
                    checked={s.is_done}
                    onChange={(e) => void guard(updateSubtask({ ...s, is_done: e.target.checked }))}
                    label={<span className={cn(s.is_done && "text-muted line-through")}>{s.title}</span>}
                    className="min-w-0 flex-1"
                  />
                  <button
                    type="button"
                    aria-label="Remove subtask"
                    onClick={() => void guard(deleteSubtask(s))}
                    className="flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-danger-soft hover:text-danger"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))
            : pending.map((title, i) => (
                <li key={i} className="flex min-h-10 items-center gap-2 px-3 text-sm">
                  <span className="min-w-0 flex-1 truncate">{title}</span>
                  <button
                    type="button"
                    aria-label="Remove subtask"
                    onClick={() => setPending(pending.filter((_, j) => j !== i))}
                    className="flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-ink"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void add();
            }
          }}
          placeholder="Add a subtask"
          maxLength={240}
          aria-label="New subtask"
        />
        <Button size="icon" icon={Plus} loading={busy} disabled={!draft.trim()} onClick={add} aria-label="Add subtask" />
      </div>
    </div>
  );
}

export function TaskModal({
  open,
  taskId,
  defaults,
  onClose,
}: {
  open: boolean;
  taskId: number | null;
  defaults?: Partial<TaskInput>;
  onClose: () => void;
}) {
  const { projects, users, tasks, createTask, updateTask } = useTrackerStore();
  const task = taskId ? (tasks.find((t) => t.id === taskId) ?? null) : null;
  const [form, setForm] = useState<TaskInput>(EMPTY_TASK);
  const [pending, setPending] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setPending([]);
    setForm(task ? toInput(task) : { ...EMPTY_TASK, ...defaults });
    // Only reset when the dialog opens or switches task.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, taskId]);

  const set = <K extends keyof TaskInput>(k: K, v: TaskInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    const errs: Record<string, string> = {};
    if (!form.title.trim()) errs.title = "Title is required.";
    if (form.start_date && form.due_date && form.due_date < form.start_date) errs.due_date = "Must be on or after the start date.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const payload = { ...form, title: form.title.trim() };
      if (task) await updateTask(task.id, payload);
      else await createTask(payload, pending);
      toast.success(task ? "Task updated" : "Task created");
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={task ? `${task.code} · Edit task` : "New task"}
      size="lg"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={save}>
            {task ? "Save" : "Create task"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Title" required error={errors.title} className="sm:col-span-2">
          {(id) => <Input id={id} value={form.title} onChange={(e) => set("title", e.target.value)} maxLength={240} autoFocus />}
        </Field>
        <Field label="Description" className="sm:col-span-2">
          {(id) => <Textarea id={id} rows={3} value={form.description} onChange={(e) => set("description", e.target.value)} />}
        </Field>
        <Field label="Project">
          {(id) => (
            <Select id={id} value={form.project_id ?? ""} onChange={(e) => set("project_id", e.target.value ? Number(e.target.value) : null)}>
              <option value="">No project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Assignee">
          {(id) => (
            <Select id={id} value={form.assignee_id ?? ""} onChange={(e) => set("assignee_id", e.target.value ? Number(e.target.value) : null)}>
              <option value="">Unassigned</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Status">
          {(id) => (
            <Select id={id} value={form.status} onChange={(e) => set("status", e.target.value as TaskInput["status"])}>
              {TASK_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Priority">
          {(id) => (
            <Select id={id} value={form.priority} onChange={(e) => set("priority", e.target.value as TaskInput["priority"])}>
              {PRIORITIES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Start date">
          {(id) => <DatePicker id={id} value={form.start_date ?? ""} onChange={(e) => set("start_date", e.target.value || null)} />}
        </Field>
        <Field label="Due date" error={errors.due_date}>
          {(id) => <DatePicker id={id} value={form.due_date ?? ""} onChange={(e) => set("due_date", e.target.value || null)} />}
        </Field>
        <div className="sm:col-span-2">
          <SubtaskList task={task} pending={pending} setPending={setPending} />
        </div>
        <Field label="Notes" className="sm:col-span-2">
          {(id) => <Textarea id={id} rows={3} value={form.notes} onChange={(e) => set("notes", e.target.value)} />}
        </Field>
      </div>
    </Modal>
  );
}

function Detail({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-1 whitespace-pre-wrap break-words text-sm text-ink">{children}</dd>
    </div>
  );
}

/** Everything about a task, read-only. */
export function TaskViewModal({ taskId, onClose }: { taskId: number | null; onClose: () => void }) {
  const { projects, users, tasks } = useTrackerStore();
  const task = tasks.find((t) => t.id === taskId);
  if (!task) return null;
  const done = task.subtasks.filter((s) => s.is_done).length;

  return (
    <Modal open onClose={onClose} title={`${task.code} · View task`} size="lg" footer={<Button onClick={onClose}>Close</Button>}>
      <h3 className="break-words text-base font-semibold text-ink">{task.title}</h3>
      <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Detail label="Status">
          <TaskStatusBadge status={task.status} />
        </Detail>
        <Detail label="Priority">
          <PriorityLabel priority={task.priority} className="h-6 text-sm" />
        </Detail>
        <Detail label="Project">{projects.find((p) => p.id === task.project_id)?.name ?? "—"}</Detail>
        <Detail label="Assignee">{users.find((u) => u.id === task.assignee_id)?.name ?? "—"}</Detail>
        <Detail label="Start date">{formatDateOnly(task.start_date)}</Detail>
        <Detail label="Due date">
          <span className={cn(isOverdue(task) && "font-medium text-danger")}>{formatDateOnly(task.due_date)}</span>
        </Detail>
        <Detail label="Created">{formatDateTime(task.created_at)}</Detail>
        <Detail label="Last updated">{formatDateTime(task.updated_at)}</Detail>
        {task.completed_at && <Detail label="Completed">{formatDateTime(task.completed_at)}</Detail>}
        <Detail label="Description" className="col-span-full">
          {task.description || "—"}
        </Detail>
        {task.subtasks.length > 0 && (
          <Detail label={`Subtasks (${done}/${task.subtasks.length})`} className="col-span-full">
            <ul className="flex flex-col gap-1.5">
              {task.subtasks.map((s) => (
                <li key={s.id} className="flex items-start gap-2">
                  {s.is_done ? (
                    <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-label="Done" />
                  ) : (
                    <Circle className="mt-0.5 h-4 w-4 shrink-0 text-subtle" aria-label="Not done" />
                  )}
                  <span className={cn("min-w-0 break-words", s.is_done && "text-muted line-through")}>{s.title}</span>
                </li>
              ))}
            </ul>
          </Detail>
        )}
        <Detail label="Notes" className="col-span-full">
          {task.notes || "—"}
        </Detail>
      </dl>
    </Modal>
  );
}

const EMPTY_PROJECT: ProjectInput = { name: "", description: "", status: "planning", start_date: null, end_date: null, owner_id: null };

export function ProjectModal({ open, project, onClose }: { open: boolean; project: Project | null; onClose: () => void }) {
  const { users, createProject, updateProject } = useTrackerStore();
  const [form, setForm] = useState<ProjectInput>(EMPTY_PROJECT);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setForm(
      project
        ? {
            name: project.name,
            description: project.description,
            status: project.status,
            start_date: project.start_date,
            end_date: project.end_date,
            owner_id: project.owner_id,
          }
        : EMPTY_PROJECT,
    );
  }, [open, project]);

  const set = <K extends keyof ProjectInput>(k: K, v: ProjectInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = "Name is required.";
    if (form.start_date && form.end_date && form.end_date < form.start_date) errs.end_date = "Must be on or after the start date.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const payload = { ...form, name: form.name.trim() };
      if (project) await updateProject(project.id, payload);
      else await createProject(payload);
      toast.success(project ? "Project updated" : "Project created");
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={project ? "Edit project" : "New project"}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={save}>
            {project ? "Save" : "Create project"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" required error={errors.name} className="sm:col-span-2">
          {(id) => <Input id={id} value={form.name} onChange={(e) => set("name", e.target.value)} maxLength={160} autoFocus />}
        </Field>
        <Field label="Description" className="sm:col-span-2">
          {(id) => <Textarea id={id} rows={3} value={form.description} onChange={(e) => set("description", e.target.value)} />}
        </Field>
        <Field label="Status">
          {(id) => (
            <Select id={id} value={form.status} onChange={(e) => set("status", e.target.value as ProjectInput["status"])}>
              {PROJECT_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Owner">
          {(id) => (
            <Select id={id} value={form.owner_id ?? ""} onChange={(e) => set("owner_id", e.target.value ? Number(e.target.value) : null)}>
              <option value="">No owner</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Start date">
          {(id) => <DatePicker id={id} value={form.start_date ?? ""} onChange={(e) => set("start_date", e.target.value || null)} />}
        </Field>
        <Field label="End date" error={errors.end_date}>
          {(id) => <DatePicker id={id} value={form.end_date ?? ""} onChange={(e) => set("end_date", e.target.value || null)} />}
        </Field>
      </div>
    </Modal>
  );
}
