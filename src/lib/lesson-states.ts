/**
 * Which lessons a student can open. Every course follows the same rule: a lesson
 * opens once the instructor has published it (and its release time has passed)
 * and the student has finished the lesson before it.
 */
import type { Course, CourseModule } from "@/content/types";
import { courseState, type ProgressRow } from "@/lib/lms";

/** Lesson availability as decided by the database, keyed `course::module`. */
export type Availability = {
  released: Set<string>;
  upcoming: Map<string, string>;
};

export type LessonState = {
  module: CourseModule;
  isCompleted: boolean;
  isUnlocked: boolean;
  /** True when the lesson is published but the previous one isn't finished. */
  isWaitingOnPrevious: boolean;
  label: string;
};

export const lessonUnit = (course: Course) =>
  course.category === "cohort" ? "day" : course.format === "assessment" ? "stage" : "module";

export function lessonStates(
  course: Course,
  rows: ProgressRow[],
  availability: Availability,
): LessonState[] {
  const state = courseState(course, rows);
  const unit = lessonUnit(course);
  return state.modules.map(({ module, index, isCompleted }) => {
    const key = `${course.slug}::${module.slug}`;
    const released = availability.released.has(key);
    const prevDone = index === 0 || Boolean(state.modules[index - 1]?.isCompleted);
    const open = released && prevDone;
    const opensAt = availability.upcoming.get(key);
    return {
      module,
      isCompleted,
      isUnlocked: open,
      isWaitingOnPrevious: released && !prevDone,
      label: isCompleted
        ? "Completed"
        : open
          ? "Available"
          : released
            ? unit === "stage"
              ? "Locked — answer the previous stage's dilemmas"
              : `Locked — finish the previous ${unit}'s quiz and assignment`
            : opensAt
              ? `Upcoming · opens ${new Date(opensAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`
              : unit === "day"
                ? "Upcoming"
                : "Coming soon",
    };
  });
}
