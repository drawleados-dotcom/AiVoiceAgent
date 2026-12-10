import type { BadgeTone } from "@/components/ui/Badge";
import type { OsActionType, OsAuthType } from "@/types/os";
import type { Priority, ProjectStatus, TaskStatus } from "@/types/tracker";

export const TASK_STATUSES: { value: TaskStatus; label: string; tone: BadgeTone }[] = [
  { value: "backlog", label: "Backlog", tone: "neutral" },
  { value: "todo", label: "To Do", tone: "neutral" },
  { value: "in_progress", label: "In Progress", tone: "accent" },
  { value: "on_hold", label: "On Hold", tone: "warning" },
  { value: "completed", label: "Completed", tone: "success" },
  { value: "cancelled", label: "Cancelled", tone: "danger" },
];

export const PRIORITIES: { value: Priority; label: string; tone: BadgeTone; dot: string; rank: number }[] = [
  { value: "low", label: "Low", tone: "neutral", dot: "bg-gray-400", rank: 0 },
  { value: "medium", label: "Medium", tone: "accent", dot: "bg-accent", rank: 1 },
  { value: "high", label: "High", tone: "warning", dot: "bg-amber-500", rank: 2 },
  { value: "critical", label: "Critical", tone: "danger", dot: "bg-danger", rank: 3 },
];

export const PROJECT_STATUSES: { value: ProjectStatus; label: string; tone: BadgeTone }[] = [
  { value: "planning", label: "Planning", tone: "neutral" },
  { value: "active", label: "Active", tone: "accent" },
  { value: "on_hold", label: "On Hold", tone: "warning" },
  { value: "completed", label: "Completed", tone: "success" },
  { value: "cancelled", label: "Cancelled", tone: "danger" },
];

export const taskStatusMeta = (s: string) => TASK_STATUSES.find((x) => x.value === s) ?? TASK_STATUSES[0];
export const priorityMeta = (p: string) => PRIORITIES.find((x) => x.value === p) ?? PRIORITIES[1];
export const projectStatusMeta = (s: string) => PROJECT_STATUSES.find((x) => x.value === s) ?? PROJECT_STATUSES[0];

export const LANGUAGES = [
  { value: "en", label: "English", locale: "en-IN" },
  { value: "ta", label: "Tamil", locale: "ta-IN" },
] as const;

export const VOICES = [
  { value: "female", label: "Female" },
  { value: "male", label: "Male" },
  { value: "neutral", label: "Neutral" },
];

export const CALL_STATUSES = ["queued", "ringing", "in_progress", "completed", "failed", "no_answer", "busy"];

export const OS_CATEGORIES = [
  { value: "erp", label: "ERP" },
  { value: "crm", label: "CRM" },
  { value: "hrms", label: "HRMS" },
  { value: "inventory", label: "Inventory" },
  { value: "accounting", label: "Accounting" },
  { value: "operations", label: "Operations" },
  { value: "custom", label: "Custom" },
];

export const OS_AUTH_TYPES: { value: OsAuthType; label: string }[] = [
  { value: "none", label: "None" },
  { value: "api_key", label: "API key header" },
  { value: "bearer", label: "Bearer token" },
  { value: "basic", label: "Basic auth" },
];

export const OS_ACTION_TYPES: { value: OsActionType; label: string; method: "GET" | "POST" }[] = [
  { value: "read_dashboard", label: "Read dashboard data", method: "GET" },
  { value: "get_report", label: "Retrieve report", method: "GET" },
  { value: "check_status", label: "Check system status", method: "GET" },
  { value: "view_records", label: "View records", method: "GET" },
  { value: "create_task", label: "Create task", method: "POST" },
  { value: "trigger_automation", label: "Trigger automation", method: "POST" },
  { value: "api_call", label: "Custom API call", method: "GET" },
];

export const osActionTypeLabel = (t: string) => OS_ACTION_TYPES.find((x) => x.value === t)?.label ?? t;
