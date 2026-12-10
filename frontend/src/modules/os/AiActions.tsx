import { useEffect, useMemo, useState } from "react";
import { Check, Eye, Sparkles, X } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, Notice, PageLoader } from "@/components/ui/Feedback";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/Form";
import { IconAction } from "@/components/ui/IconAction";
import { Modal } from "@/components/ui/Modal";
import { Page } from "@/components/ui/Page";
import { Table, td, th } from "@/components/ui/Table";
import { useResource } from "@/hooks/useResource";
import { ActionStatusBadge, MethodBadge } from "@/modules/os/shared";
import { errorMessage } from "@/services/api";
import { chatApi } from "@/services/chat";
import { osApi } from "@/services/os";
import { settingsApi } from "@/services/settings";
import { toast } from "@/stores/toastStore";
import type { OsAction, OsActionType, OsMethod } from "@/types/os";
import { cn } from "@/utils/cn";
import { OS_ACTION_TYPES, osActionTypeLabel } from "@/utils/constants";
import { formatDateTime, relativeTime } from "@/utils/format";

const FILTERS = [
  { value: "pending", label: "Pending" },
  { value: "", label: "All" },
  { value: "executed", label: "Executed" },
  { value: "failed", label: "Failed" },
  { value: "rejected", label: "Rejected" },
];

function pretty(body: string | null) {
  if (!body) return "";
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
}

function ResultModal({ action, onClose }: { action: OsAction | null; onClose: () => void }) {
  return (
    <Modal open={!!action} onClose={onClose} title={action?.title ?? ""} size="lg" footer={<Button onClick={onClose}>Close</Button>}>
      {action && (
        <div className="flex flex-col gap-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <MethodBadge method={action.method} />
            <span className="break-all font-mono text-xs">{action.path}</span>
            <ActionStatusBadge status={action.status} />
          </div>
          <div className="text-xs text-muted">
            {action.connection_name} · {action.executed_at ? `Executed ${formatDateTime(action.executed_at)}` : `Requested ${formatDateTime(action.created_at)}`}
            {action.response_status != null && ` · HTTP ${action.response_status}`}
          </div>
          {action.error && <Notice tone={action.status === "failed" ? "danger" : "warning"}>{action.error}</Notice>}
          {action.response_body ? (
            <pre className="scroll-thin max-h-[50dvh] overflow-auto rounded-md border border-line bg-surface p-3 font-mono text-xs">{pretty(action.response_body)}</pre>
          ) : (
            <p className="text-muted">No response body.</p>
          )}
        </div>
      )}
    </Modal>
  );
}

function ApproveModal({ action, onClose, onDone }: { action: OsAction | null; onClose: () => void; onDone: (a: OsAction) => void }) {
  const [confirmed, setConfirmed] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);

  useEffect(() => {
    setConfirmed(false);
    setTyped("");
  }, [action?.id]);

  if (!action) return null;
  const isDelete = action.method === "DELETE";
  const isWrite = action.method !== "GET";
  const ready = confirmed && (!isDelete || typed.trim().toUpperCase() === "DELETE");

  const review = async (approve: boolean) => {
    setBusy(approve ? "approve" : "reject");
    try {
      const result = approve ? await osApi.approve(action.id, true, isDelete ? typed : undefined) : await osApi.reject(action.id);
      onDone(result);
      if (!approve) toast.info("Request rejected");
      else if (result.status === "executed") toast.success("Action executed");
      else toast.error(result.error ?? "Action failed");
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Review request"
      size="lg"
      footer={
        <>
          <Button variant="danger-ghost" loading={busy === "reject"} disabled={!!busy} onClick={() => review(false)}>
            Reject
          </Button>
          <Button variant={isDelete ? "danger" : "primary"} loading={busy === "approve"} disabled={!ready || !!busy} onClick={() => review(true)}>
            Approve and run
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 text-sm">
        <div>
          <div className="font-medium">{action.title}</div>
          <div className="mt-0.5 text-xs text-muted">
            {action.connection_name} · {osActionTypeLabel(action.action_type)} · {action.source === "ai" ? "Proposed by AI" : "Manual request"}
          </div>
        </div>
        {action.instruction && (
          <div className="rounded-md bg-surface px-3 py-2">
            <div className="text-xs text-muted">Instruction</div>
            <div className="mt-0.5">{action.instruction}</div>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <MethodBadge method={action.method} />
          <span className="break-all font-mono text-xs">{action.path}</span>
        </div>
        {action.payload != null && (
          <pre className="scroll-thin max-h-56 overflow-auto rounded-md border border-line bg-surface p-3 font-mono text-xs">{JSON.stringify(action.payload, null, 2)}</pre>
        )}
        <Checkbox
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
          label={
            isDelete
              ? `I confirm this permanently deletes data in ${action.connection_name}.`
              : isWrite
                ? `I confirm this modifies data in ${action.connection_name}.`
                : "I confirm this request should run."
          }
        />
        {isDelete && (
          <Field label="Type DELETE to confirm">{(id) => <Input id={id} value={typed} onChange={(e) => setTyped(e.target.value)} />}</Field>
        )}
      </div>
    </Modal>
  );
}

export default function AiActions() {
  const [filter, setFilter] = useState("pending");
  const connections = useResource(osApi.connections);
  const aiStatus = useResource(chatApi.status);
  const settings = useResource(settingsApi.all);
  const actions = useResource(() => osApi.actions(filter || undefined), [filter]);

  const [reviewing, setReviewing] = useState<OsAction | null>(null);
  const [viewing, setViewing] = useState<OsAction | null>(null);

  // AI request
  const [aiConn, setAiConn] = useState("");
  const [instruction, setInstruction] = useState("");
  const [planning, setPlanning] = useState(false);

  // Manual request
  const [conn, setConn] = useState("");
  const [type, setType] = useState<OsActionType>("view_records");
  const [method, setMethod] = useState<OsMethod>("GET");
  const [path, setPath] = useState("");
  const [title, setTitle] = useState("");
  const [payload, setPayload] = useState("");
  const [payloadError, setPayloadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const active = useMemo(() => connections.data?.filter((c) => c.is_active) ?? [], [connections.data]);

  useEffect(() => {
    if (active.length && !aiConn) setAiConn(String(active[0].id));
    if (active.length && !conn) setConn(String(active[0].id));
  }, [active, aiConn, conn]);

  const onType = (t: OsActionType) => {
    setType(t);
    const def = OS_ACTION_TYPES.find((x) => x.value === t);
    if (def && t !== "api_call") setMethod(def.method);
  };

  const added = (a: OsAction) => {
    if (!filter || filter === a.status) actions.setData((l) => [a, ...(l ?? [])]);
  };

  const plan = async () => {
    if (!aiConn || !instruction.trim()) return;
    setPlanning(true);
    try {
      const a = await osApi.aiPlan(Number(aiConn), instruction.trim());
      setInstruction("");
      added(a);
      toast.success("Plan created. Review it before it runs.");
      setReviewing(a);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setPlanning(false);
    }
  };

  const submit = async () => {
    if (!conn || !path.trim()) return;
    let body: unknown = null;
    if (method !== "GET" && payload.trim()) {
      try {
        body = JSON.parse(payload);
        setPayloadError(null);
      } catch {
        setPayloadError("Payload must be valid JSON.");
        return;
      }
    }
    setSubmitting(true);
    try {
      const a = await osApi.createAction({
        connection_id: Number(conn),
        title: title.trim() || osActionTypeLabel(type),
        action_type: type,
        method,
        path: path.trim(),
        payload: body,
      });
      added(a);
      if (a.status === "pending") toast.info("Sent for approval");
      else setViewing(a);
      setPath("");
      setTitle("");
      setPayload("");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  const replace = (a: OsAction) => actions.setData((l) => (filter && filter !== a.status ? l?.filter((x) => x.id !== a.id) : l?.map((x) => (x.id === a.id ? a : x))));

  const aiReady = !!aiStatus.data?.configured && settings.data?.os.ai_planning_enabled !== false;

  if (connections.loading && !connections.data) return <PageLoader />;

  return (
    <Page className="flex flex-col gap-4">
      {!active.length ? (
        <Notice>Add and enable a connection under Connected Systems to request actions.</Notice>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader title="Request with AI" />
            <CardBody className="flex flex-col gap-3">
              {!aiReady && (
                <Notice tone="warning">
                  {aiStatus.data?.configured ? "AI planning is disabled in OS Manager settings." : "AI provider not configured."}
                </Notice>
              )}
              <Field label="System">
                {(id) => (
                  <Select id={id} value={aiConn} onChange={(e) => setAiConn(e.target.value)} disabled={!aiReady}>
                    {active.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="What should happen?">
                {(id) => (
                  <Textarea
                    id={id}
                    rows={3}
                    value={instruction}
                    onChange={(e) => setInstruction(e.target.value)}
                    disabled={!aiReady}
                    placeholder="e.g. Get this month's sales report"
                    maxLength={4000}
                  />
                )}
              </Field>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-muted">AI proposals always need approval.</span>
                <Button variant="primary" icon={Sparkles} loading={planning} disabled={!aiReady || !instruction.trim()} onClick={plan}>
                  Create plan
                </Button>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Manual request" />
            <CardBody className="grid gap-3 sm:grid-cols-2">
              <Field label="System">
                {(id) => (
                  <Select id={id} value={conn} onChange={(e) => setConn(e.target.value)}>
                    {active.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Action">
                {(id) => (
                  <Select id={id} value={type} onChange={(e) => onType(e.target.value as OsActionType)}>
                    {OS_ACTION_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <div className="grid grid-cols-[7rem_1fr] gap-2 sm:col-span-2">
                <Select value={method} onChange={(e) => setMethod(e.target.value as OsMethod)} disabled={type !== "api_call"} aria-label="Method">
                  {(["GET", "POST", "PUT", "PATCH", "DELETE"] as const).map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </Select>
                <Input value={path} onChange={(e) => setPath(e.target.value)} placeholder="/v1/reports/sales?month=12" aria-label="Path" className="font-mono" />
              </div>
              <Field label="Title" className="sm:col-span-2">
                {(id) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={osActionTypeLabel(type)} maxLength={200} />}
              </Field>
              {method !== "GET" && (
                <Field label="JSON payload" error={payloadError} className="sm:col-span-2">
                  {(id) => <Textarea id={id} rows={4} value={payload} onChange={(e) => setPayload(e.target.value)} className="font-mono text-xs sm:text-xs" placeholder="{}" />}
                </Field>
              )}
              <div className="flex items-center justify-between gap-3 sm:col-span-2">
                <span className="text-xs text-muted">{method === "GET" ? "Runs immediately." : "Requires approval before it runs."}</span>
                <Button variant="primary" loading={submitting} disabled={!path.trim()} onClick={submit}>
                  {method === "GET" ? "Run" : "Submit"}
                </Button>
              </div>
            </CardBody>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader title="Requests" />
        <div className="no-scrollbar flex gap-1 overflow-x-auto border-b border-line px-3 py-2">
          {FILTERS.map((f) => (
            <button
              key={f.label}
              type="button"
              onClick={() => setFilter(f.value)}
              className={cn("h-8 shrink-0 rounded-[4px] px-2.5 text-[13px]", filter === f.value ? "bg-active font-medium text-ink" : "text-muted hover:bg-hover hover:text-ink")}
            >
              {f.label}
            </button>
          ))}
        </div>
        {actions.loading && !actions.data ? (
          <PageLoader className="min-h-32" />
        ) : actions.error && !actions.data ? (
          <ErrorState message={actions.error} onRetry={actions.reload} />
        ) : !actions.data?.length ? (
          <EmptyState title={filter === "pending" ? "Nothing waiting for approval" : "No requests"} />
        ) : (
          <div className="p-3">
            <Table minWidth={860} className="border-0">
              <thead>
                <tr>
                  <th className={th}>Requested</th>
                  <th className={th}>Title</th>
                  <th className={th}>System</th>
                  <th className={th}>Request</th>
                  <th className={th}>Status</th>
                  <th className={`${th} w-28`} />
                </tr>
              </thead>
              <tbody>
                {actions.data.map((a) => (
                  <tr key={a.id} className="hover:bg-surface/50">
                    <td className={`${td} whitespace-nowrap text-muted`} title={formatDateTime(a.created_at)}>
                      {relativeTime(a.created_at)}
                    </td>
                    <td className={td}>
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{a.title}</span>
                        {a.source === "ai" && <Badge tone="accent">AI</Badge>}
                      </div>
                    </td>
                    <td className={td}>{a.connection_name}</td>
                    <td className={td}>
                      <div className="flex items-center gap-2">
                        <MethodBadge method={a.method} />
                        <span className="max-w-56 truncate font-mono text-xs" title={a.path}>
                          {a.path}
                        </span>
                      </div>
                    </td>
                    <td className={td}>
                      <ActionStatusBadge status={a.status} />
                    </td>
                    <td className={td}>
                      <div className="flex justify-end gap-1">
                        {a.status === "pending" ? (
                          <>
                            <IconAction icon={Check} label="Review and approve" onClick={() => setReviewing(a)} />
                            <IconAction
                              icon={X}
                              label="Reject"
                              danger
                              onClick={async () => {
                                try {
                                  replace(await osApi.reject(a.id));
                                } catch (e) {
                                  toast.error(errorMessage(e));
                                }
                              }}
                            />
                          </>
                        ) : (
                          (a.status === "executed" || a.status === "failed") && <IconAction icon={Eye} label="View result" onClick={() => setViewing(a)} />
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}
      </Card>

      <ApproveModal
        action={reviewing}
        onClose={() => setReviewing(null)}
        onDone={(a) => {
          replace(a);
          if (a.status === "executed" || a.status === "failed") setViewing(a);
        }}
      />
      <ResultModal action={viewing} onClose={() => setViewing(null)} />
    </Page>
  );
}
