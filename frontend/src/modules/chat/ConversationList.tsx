import { useMemo, useState } from "react";
import { Check, Pencil, SquarePen, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Spinner } from "@/components/ui/Feedback";
import { SearchInput } from "@/components/ui/Form";
import type { Conversation } from "@/types/chat";
import { cn } from "@/utils/cn";
import { addDays, dateKeyOf, relativeTime, todayKey } from "@/utils/format";

interface Props {
  conversations: Conversation[];
  loading: boolean;
  activeId: number | null;
  search: string;
  onSearch: (v: string) => void;
  onSelect: (id: number) => void;
  onNew: () => void;
  onRename: (id: number, title: string) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
  onClose?: () => void;
}

function group(conversations: Conversation[]) {
  const today = todayKey();
  const yesterday = addDays(today, -1);
  const weekAgo = addDays(today, -7);
  const groups: { label: string; items: Conversation[] }[] = [
    { label: "Today", items: [] },
    { label: "Yesterday", items: [] },
    { label: "Previous 7 days", items: [] },
    { label: "Older", items: [] },
  ];
  for (const c of conversations) {
    const k = dateKeyOf(c.last_message_at);
    if (k === today) groups[0].items.push(c);
    else if (k === yesterday) groups[1].items.push(c);
    else if (k >= weekAgo) groups[2].items.push(c);
    else groups[3].items.push(c);
  }
  return groups.filter((g) => g.items.length);
}

export function ConversationList({
  conversations,
  loading,
  activeId,
  search,
  onSearch,
  onSelect,
  onNew,
  onRename,
  onDelete,
  onClose,
}: Props) {
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [deleting, setDeleting] = useState<Conversation | null>(null);
  const groups = useMemo(() => group(conversations), [conversations]);

  const commitRename = async (id: number) => {
    const title = draft.trim();
    setEditing(null);
    if (title) await onRename(id, title);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-col gap-2 p-3">
        <div className="flex items-center gap-2">
          <Button variant="secondary" icon={SquarePen} className="flex-1 justify-start" onClick={onNew}>
            New chat
          </Button>
          {onClose && (
            <Button variant="ghost" size="icon" aria-label="Close chat history" onClick={onClose}>
              <X className="h-4.5 w-4.5" />
            </Button>
          )}
        </div>
        <SearchInput placeholder="Search chats" value={search} onChange={(e) => onSearch(e.target.value)} aria-label="Search conversations" />
      </div>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {loading && !conversations.length ? (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        ) : !conversations.length ? (
          <p className="px-2 py-6 text-center text-sm text-muted">{search ? "No matching chats" : "No conversations yet"}</p>
        ) : (
          groups.map((g) => (
            <div key={g.label} className="mb-3">
              <div className="px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-subtle">{g.label}</div>
              <ul className="flex flex-col gap-0.5">
                {g.items.map((c) => {
                  const active = c.id === activeId;
                  return (
                    <li key={c.id} className={cn("group relative flex items-center rounded-[4px]", active ? "bg-active" : "hover:bg-hover")}>
                      {editing === c.id ? (
                        <form
                          className="flex w-full items-center gap-1 p-1"
                          onSubmit={(e) => {
                            e.preventDefault();
                            void commitRename(c.id);
                          }}
                        >
                          <input
                            autoFocus
                            value={draft}
                            maxLength={200}
                            onChange={(e) => setDraft(e.target.value)}
                            onKeyDown={(e) => e.key === "Escape" && setEditing(null)}
                            aria-label="Conversation title"
                            className="h-8 min-w-0 flex-1 rounded border border-accent bg-white px-2 text-base outline-none sm:text-sm"
                          />
                          <button type="submit" aria-label="Save title" className="flex h-8 w-8 items-center justify-center rounded text-success hover:bg-white">
                            <Check className="h-4 w-4" />
                          </button>
                        </form>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => onSelect(c.id)}
                            className="min-w-0 flex-1 px-3 py-2 text-left"
                            aria-current={active ? "page" : undefined}
                          >
                            <span className={cn("block truncate text-sm", active ? "font-medium text-ink" : "text-ink")}>{c.title}</span>
                            <span className="block text-[11px] text-subtle">{relativeTime(c.last_message_at)}</span>
                          </button>
                          <div
                            className={cn(
                              "flex shrink-0 items-center pr-1",
                              active ? "opacity-100" : "opacity-100 lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100",
                            )}
                          >
                            <button
                              type="button"
                              aria-label="Rename conversation"
                              title="Rename"
                              onClick={() => {
                                setDraft(c.title);
                                setEditing(c.id);
                              }}
                              className="flex h-8 w-8 items-center justify-center rounded text-muted hover:bg-white hover:text-ink"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Delete conversation"
                              title="Delete"
                              onClick={() => setDeleting(c)}
                              className="flex h-8 w-8 items-center justify-center rounded text-muted hover:bg-white hover:text-danger"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </div>

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete conversation"
        message={<>“{deleting?.title}” and all its messages will be permanently deleted.</>}
        confirmLabel="Delete"
        onConfirm={() => (deleting ? onDelete(deleting.id) : undefined)}
      />
    </div>
  );
}
