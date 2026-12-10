import { AudioLines, ListChecks, MessageCircle, MessageSquare, Server, Settings, type LucideIcon } from "lucide-react";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
}

export const NAV_ITEMS: NavItem[] = [
  { to: "/chat", label: "AI Chat", icon: MessageSquare },
  { to: "/voice", label: "Voice Agent", icon: AudioLines },
  { to: "/whatsapp", label: "WhatsApp Assistant", icon: MessageCircle },
  { to: "/os", label: "OS Manager", icon: Server },
  { to: "/tracker", label: "Progress Tracker", icon: ListChecks },
  { to: "/settings", label: "Settings", icon: Settings },
];

export function pageTitle(pathname: string): string {
  const item = NAV_ITEMS.find((n) => pathname === n.to || pathname.startsWith(`${n.to}/`));
  return item?.label ?? "AIOS";
}
