import {
  AudioLines,
  CircleUserRound,
  ListChecks,
  MessageCircle,
  MessageSquare,
  Server,
  Settings,
  type LucideIcon,
} from "lucide-react";
import type { User } from "@/types/auth";
import { hasAnyPermission } from "@/utils/permissions";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Shown when the user holds any of these permissions; omitted = everyone. */
  permissions?: string[];
}

export const NAV_ITEMS: NavItem[] = [
  { to: "/chat", label: "AI Chat", icon: MessageSquare, permissions: ["chat.use"] },
  { to: "/voice", label: "Voice Agent", icon: AudioLines, permissions: ["voice.manage"] },
  { to: "/new-voice", label: "New Voice Agent", icon: AudioLines, permissions: ["voice.manage"] },
  { to: "/whatsapp", label: "WhatsApp Assistant", icon: MessageCircle, permissions: ["whatsapp.manage"] },
  { to: "/os", label: "OS Manager", icon: Server, permissions: ["os.manage", "os.approve"] },
  { to: "/tracker", label: "Progress Tracker", icon: ListChecks, permissions: ["tracker.manage"] },
  { to: "/settings", label: "Settings", icon: Settings },
  { to: "/account", label: "Account", icon: CircleUserRound },
];

export function visibleNavItems(user: User | null): NavItem[] {
  return NAV_ITEMS.filter((n) => !n.permissions || hasAnyPermission(user, n.permissions));
}

export function pageTitle(pathname: string): string {
  const item = NAV_ITEMS.find((n) => pathname === n.to || pathname.startsWith(`${n.to}/`));
  return item?.label ?? "Ai Voice Vision";
}
