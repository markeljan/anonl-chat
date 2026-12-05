export type ClassValue = string | false | null | undefined;

/** Joins truthy class names. Dependency-free on purpose: the shell lane imports nothing but React, lucide and contracts. */
export function cx(...parts: ClassValue[]): string {
  let out = "";
  for (const part of parts) {
    if (part) out += out ? ` ${part}` : part;
  }
  return out;
}
