import { describe, expect, it } from "vitest";
import { lessonStates } from "./lesson-states";
import type { Course } from "@/content/types";
import type { ProgressRow } from "@/lib/lms";

const course: Course = {
  slug: "admin-virtual-assistance", title: "Admin", waypoint: 1, category: "skill", eyebrow: "",
  tagline: "", description: "", outcomes: [], price: "", availability: "available", coaching: true,
  modules: [1, 2, 3].map((n) => ({ slug: `module-${n}`, number: n, title: `M${n}`, summary: "", lesson: [], quiz: [] })),
};
const done = (slug: string): ProgressRow => ({
  id: slug, course_slug: course.slug, module_slug: slug, completed: true, score: null, total: null,
});
const released = (...slugs: string[]) => ({
  released: new Set(slugs.map((s) => `${course.slug}::${s}`)), upcoming: new Map<string, string>(),
});

describe("lessonStates", () => {
  it("keeps unpublished modules closed in every course", () => {
    const states = lessonStates(course, [], released());
    expect(states.map((s) => s.isUnlocked)).toEqual([false, false, false]);
    expect(states[0]?.label).toBe("Coming soon");
  });

  it("opens a published module only after the previous one is finished", () => {
    const before = lessonStates(course, [], released("module-1", "module-2"));
    expect(before.map((s) => s.isUnlocked)).toEqual([true, false, false]);
    expect(before[1]?.isWaitingOnPrevious).toBe(true);
    const after = lessonStates(course, [done("module-1")], released("module-1", "module-2"));
    expect(after.map((s) => s.isUnlocked)).toEqual([true, true, false]);
  });
});
