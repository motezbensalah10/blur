// Small validation/merge helpers shared by profile and guest storage.

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizeBestLaps(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {};

  const result: Record<string, number> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
      result[key] = raw;
    }
  }
  return result;
}

export function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

// Best lap = fastest time, so merging always keeps the minimum.
export function mergeBestLaps(
  a: Record<string, number>,
  b: Record<string, number>,
): Record<string, number> {
  const result = { ...a };
  for (const [key, seconds] of Object.entries(b)) {
    const existing = result[key];
    result[key] = existing === undefined ? seconds : Math.min(existing, seconds);
  }
  return result;
}

export function unionStrings(a: string[], b: string[]): string[] {
  return Array.from(new Set([...a, ...b]));
}
