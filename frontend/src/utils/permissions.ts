import type { User } from "@/types/auth";

/** Mirrors the backend check: "*" grants everything, "<module>.*" a whole module. */
export function hasPermission(user: User | null | undefined, permission: string): boolean {
  if (!user) return false;
  const perms = user.role.permissions;
  const module = permission.split(".")[0];
  return perms.includes("*") || perms.includes(permission) || perms.includes(`${module}.*`);
}

export function hasAnyPermission(user: User | null | undefined, permissions: string[]): boolean {
  return permissions.some((p) => hasPermission(user, p));
}
