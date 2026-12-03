import { describe, expect, it } from "vitest";
import { noteLinkParts } from "./note-links";

describe("note links", () => {
  it("makes job links clickable while retaining surrounding text", () => {
    expect(noteLinkParts("LinkedIn: https://www.linkedin.com/jobs/ — check eligibility")).toEqual([
      { text: "LinkedIn: " },
      { text: "https://www.linkedin.com/jobs/", href: "https://www.linkedin.com/jobs/" },
      { text: " — check eligibility" },
    ]);
  });
  it("does not turn scripts or credential-bearing URLs into links", () => {
    expect(noteLinkParts("javascript:alert(1) https://user:password@example.com").every((part) => !part.href)).toBe(true);
  });
});