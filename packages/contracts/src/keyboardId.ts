// Never yields a leading underscore, although validateKeyboardId accepts one.
export function slugifyKeyboardId(displayName: string): string {
  if (displayName.length === 0) return "";
  return displayName
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^[^a-z]+|_$/g, "")
    .slice(0, 40);
}

export interface KeyboardIdValidation {
  valid: boolean;
  reason?: string;
}

export function validateKeyboardId(id: string): KeyboardIdValidation {
  const reason =
    id.length > 254
      ? "must be 254 characters or fewer"
      : !/^[a-z_]/.test(id)
        ? "must start with a lowercase letter or underscore"
        : !/^[a-z0-9_]*$/.test(id)
          ? "contains invalid characters (only a-z, 0-9, and _ are allowed)"
          : undefined;
  return reason === undefined ? { valid: true } : { valid: false, reason };
}
