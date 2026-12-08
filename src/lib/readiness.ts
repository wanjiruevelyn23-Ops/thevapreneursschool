/**
 * Readiness summary for assessment-style courses: each stage's saved dilemma
 * score is turned into a level so students see where they are strong and where
 * they need more work.
 */
import type { Course, CourseModule } from "@/content/types";
import type { ProgressRow } from "@/lib/lms";

export const STRONG_FROM = 80;
export const BUILDING_FROM = 50;

export type ReadinessLevel = "strong" | "building" | "needs-work" | "not-taken";

export type StageReadiness = {
  module: CourseModule;
  /** Null until the student has a saved score for the stage. */
  percent: number | null;
  level: ReadinessLevel;
};

export const READINESS_LABEL: Record<ReadinessLevel, string> = {
  strong: "Strong",
  building: "Getting there",
  "needs-work": "Needs more work",
  "not-taken": "Not answered yet",
};

export function readinessLevel(percent: number | null): ReadinessLevel {
  if (percent == null) return "not-taken";
  if (percent >= STRONG_FROM) return "strong";
  if (percent >= BUILDING_FROM) return "building";
  return "needs-work";
}

export function readinessSummary(course: Course, rows: ProgressRow[]) {
  const stages: StageReadiness[] = course.modules.map((module) => {
    const row = rows.find((r) => r.course_slug === course.slug && r.module_slug === module.slug);
    const percent =
      row && row.score != null && row.total ? Math.round((row.score / row.total) * 100) : null;
    return { module, percent, level: readinessLevel(percent) };
  });
  const taken = stages.filter((s) => s.percent != null);
  const overall = taken.length
    ? Math.round(taken.reduce((sum, s) => sum + (s.percent ?? 0), 0) / taken.length)
    : null;
  return { stages, answered: taken.length, total: stages.length, overall };
}
