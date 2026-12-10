import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { CalendarRange, FolderKanban, ListChecks, Pencil, Plus, Trash2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ProgressBar } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/Feedback";
import { SearchInput, Select } from "@/components/ui/Form";
import { Menu } from "@/components/ui/Menu";
import { Page, Toolbar } from "@/components/ui/Page";
import { ProjectModal, ProjectStatusBadge, useTracker } from "@/modules/tracker/shared";
import { toast } from "@/stores/toastStore";
import type { Project } from "@/types/tracker";
import { PROJECT_STATUSES } from "@/utils/constants";
import { formatDateOnly } from "@/utils/format";

export default function Projects() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { projects, users, loaded, error, load, deleteProject } = useTracker();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [modal, setModal] = useState<{ open: boolean; project: Project | null }>({ open: params.get("new") === "1", project: null });
  const [removing, setRemoving] = useState<Project | null>(null);

  const visible = useMemo(() => {
    const s = q.trim().toLowerCase();
    return projects.filter((p) => (!status || p.status === status) && (!s || p.name.toLowerCase().includes(s) || p.description.toLowerCase().includes(s)));
  }, [projects, q, status]);

  const closeModal = () => {
    setModal({ open: false, project: null });
    if (params.get("new")) setParams({}, { replace: true });
  };

  if (!loaded) return error ? <ErrorState message={error} onRetry={() => void load(true)} /> : <PageLoader />;

  const userName = (id: number | null) => users.find((u) => u.id === id)?.name;

  return (
    <Page>
      <Toolbar
        actions={
          <Button variant="primary" icon={Plus} onClick={() => setModal({ open: true, project: null })}>
            New project
          </Button>
        }
      >
        {projects.length > 0 && (
          <>
            <SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search projects" className="sm:w-64" aria-label="Search projects" />
            <Select value={status} onChange={(e) => setStatus(e.target.value)} className="sm:w-44" aria-label="Status">
              <option value="">All statuses</option>
              {PROJECT_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          </>
        )}
      </Toolbar>

      {!projects.length ? (
        <EmptyState icon={FolderKanban} title="No projects" />
      ) : !visible.length ? (
        <EmptyState title="No matching projects" />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((p) => (
            <div key={p.id} className="flex flex-col rounded-lg border border-line bg-white">
              <div className="flex items-start gap-2 p-4 pb-2">
                <button type="button" onClick={() => navigate(`/tracker/tasks?project=${p.id}`)} className="min-w-0 flex-1 text-left">
                  <div className="truncate text-sm font-semibold hover:text-accent">{p.name}</div>
                  {p.description && <p className="mt-1 line-clamp-2 text-[13px] text-muted">{p.description}</p>}
                </button>
                <Menu
                  items={[
                    { label: "Edit", icon: Pencil, onClick: () => setModal({ open: true, project: p }) },
                    { label: "Delete", icon: Trash2, danger: true, onClick: () => setRemoving(p) },
                  ]}
                />
              </div>
              <div className="mt-auto flex flex-col gap-3 px-4 pb-4 pt-2">
                <div className="flex items-center gap-3">
                  <ProgressBar value={p.progress} className="flex-1" />
                  <span className="text-xs font-medium text-ink">{p.progress}%</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted">
                  <ProjectStatusBadge status={p.status} />
                  <span className="inline-flex items-center gap-1">
                    <ListChecks className="h-3.5 w-3.5" />
                    {p.completed_count}/{p.task_count} tasks
                  </span>
                  {(p.start_date || p.end_date) && (
                    <span className="inline-flex items-center gap-1">
                      <CalendarRange className="h-3.5 w-3.5" />
                      {p.start_date ? formatDateOnly(p.start_date) : "…"} – {p.end_date ? formatDateOnly(p.end_date) : "…"}
                    </span>
                  )}
                  {userName(p.owner_id) && (
                    <span className="inline-flex items-center gap-1">
                      <UserRound className="h-3.5 w-3.5" />
                      {userName(p.owner_id)}
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <ProjectModal open={modal.open} project={modal.project} onClose={closeModal} />
      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title="Delete project"
        message={
          <>
            “{removing?.name}” and its {removing?.task_count ?? 0} task{removing?.task_count === 1 ? "" : "s"} will be permanently deleted.
          </>
        }
        confirmLabel="Delete"
        requireText={removing && removing.task_count > 0 ? "DELETE" : undefined}
        onConfirm={async () => {
          if (!removing) return;
          await deleteProject(removing.id);
          toast.success("Project deleted");
        }}
      />
    </Page>
  );
}
