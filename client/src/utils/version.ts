/** Compares dotted versions ("1.2" vs "1.10.0"). Returns -1, 0 or 1. Non-numeric parts count as 0. */
export function compareVersions(a: string, b: string): number {
  const pa = a.trim().split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.trim().split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

/** True when the installed version is older than the required minimum. No minimum or no version → false. */
export function isUpdateRequired(installed: string | null | undefined, minVersion: string | null | undefined): boolean {
  if (!installed || !minVersion) return false;
  return compareVersions(installed, minVersion) < 0;
}
