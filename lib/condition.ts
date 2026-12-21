// Matches Claude's condition grade to the options this eBay category allows, by meaning
// (eBay's labels differ by category: in clothing, "USED_EXCELLENT" is labelled "Pre-owned - Good").
const GRADE_OF_ENUM: Record<string, number> = {
  NEW: 1, NEW_OTHER: 2, NEW_WITH_DEFECTS: 3, LIKE_NEW: 4, PRE_OWNED_EXCELLENT: 5, USED_EXCELLENT: 5,
  USED_VERY_GOOD: 6, USED_GOOD: 7, USED_ACCEPTABLE: 8, PRE_OWNED_FAIR: 8, FOR_PARTS_OR_NOT_WORKING: 9,
};

export function gradeOfLabel(label: string): number {
  const l = label.toLowerCase();
  if (/parts|not working/.test(l)) return 9;
  if (/acceptable|fair/.test(l)) return 8;
  if (/very good/.test(l)) return 6;
  if (/good/.test(l)) return 7;
  if (/excellent/.test(l)) return 5;
  if (/like new/.test(l)) return 4;
  if (/defect/.test(l)) return 3;
  if (/without|other|open box/.test(l)) return 2;
  if (/new/.test(l)) return 1;
  return 7;
}

// Closest allowed option; when there's no exact match, rounds toward the worse condition (never oversells).
export function matchCondition<T extends { enum: string; label: string }>(wanted: string | undefined, allowed: T[]): T | undefined {
  if (!allowed.length) return undefined;
  const want = GRADE_OF_ENUM[wanted ?? ""] ?? 7;
  const graded = allowed.map((c) => ({ c, g: gradeOfLabel(c.label) }));
  const same = graded.find((x) => x.g === want);
  if (same) return same.c;
  const worse = graded.filter((x) => x.g > want).sort((a, b) => a.g - b.g)[0];
  if (worse) return worse.c;
  return graded.sort((a, b) => b.g - a.g)[0].c;
}
