import { describe, expect, it } from "vitest";
import { ACCELERATOR } from "./courses";

describe("Accelerator intake", () => {
  it("starts Cohort 2 on next week's Wednesday from December 8, 2026", () => {
    expect(ACCELERATOR.cohort).toBe("Cohort 2");
    expect(ACCELERATOR.startDateISO).toBe("2026-12-16");
    expect(new Date(`${ACCELERATOR.startDateISO}T00:00:00Z`).getUTCDay()).toBe(3);
  });

  it("records Cohort 1 as completed", () => {
    expect(ACCELERATOR.previousCohort).toEqual({ name: "Cohort 1", status: "completed" });
  });
});