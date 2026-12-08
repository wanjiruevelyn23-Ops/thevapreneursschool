import { describe, expect, it } from "vitest";
import { readinessSummary } from "./readiness";
import type { Course } from "@/content/types";
import type { ProgressRow } from "@/lib/lms";

const course: Course = {
  slug: "dilemma-assessment", title: "D", waypoint: 3, category: "toolkit", format: "assessment",
  eyebrow: "", tagline: "", description: "", outcomes: [], price: "", availability: "available",
  coaching: false,
  modules: [1, 2, 3, 4].map((n) => ({ slug: `module-${n}`, number: n, title: `S${n}`, summary: "", lesson: [], quiz: [] })),
};
const row = (n: number, score: number | null, total: number | null, slug = course.slug): ProgressRow => ({
  id: `${slug}-${n}`, course_slug: slug, module_slug: `module-${n}`, completed: true, score, total,
});

describe("readinessSummary", () => {
  it("sorts stages into strong, getting there and needs more work by score", () => {
    const { stages } = readinessSummary(course, [row(1, 8, 10), row(2, 5, 10), row(3, 4, 10)]);
    expect(stages.map((s) => s.level)).toEqual(["strong", "building", "needs-work", "not-taken"]);
    expect(stages.map((s) => s.percent)).toEqual([80, 50, 40, null]);
  });

  it("averages only answered stages and ignores other courses", () => {
    const summary = readinessSummary(course, [row(1, 9, 10), row(2, 5, 10), row(3, 10, 10, "accelerator")]);
    expect(summary.answered).toBe(2);
    expect(summary.overall).toBe(70);
  });

  it("has no overall result before any stage is answered", () => {
    expect(readinessSummary(course, [row(1, null, null)]).overall).toBeNull();
  });
});
