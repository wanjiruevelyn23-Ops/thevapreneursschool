import type { Course } from "@/content/types";
import type { ProgressRow } from "@/lib/lms";
import { READINESS_LABEL, readinessSummary, type ReadinessLevel } from "@/lib/readiness";
import { cn } from "@/lib/utils";

const BAR: Record<ReadinessLevel, string> = {
  strong: "bg-accent",
  building: "bg-primary/60",
  "needs-work": "bg-destructive/70",
  "not-taken": "bg-muted",
};

/** Where the student is strong and where they need more work, stage by stage. */
export function ReadinessSummary({ course, rows }: { course: Course; rows: ProgressRow[] }) {
  const summary = readinessSummary(course, rows);
  const finished = summary.answered === summary.total;
  const weakest = summary.stages
    .filter((s) => s.level === "needs-work" || s.level === "building")
    .sort((a, b) => (a.percent ?? 0) - (b.percent ?? 0))[0];

  return (
    <section className="mt-5 surface-card p-5" aria-label="Readiness summary">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="eyebrow text-accent-deep">Your readiness summary</p>
        <span className="font-mono text-[0.6875rem] text-muted-foreground">
          {summary.answered} of {summary.total} stages answered
          {summary.overall != null ? ` · ${summary.overall}% overall` : ""}
        </span>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        {summary.answered === 0
          ? "Answer a stage's dilemmas and your result appears here, so you can see where you're ready and where to practise more."
          : weakest
            ? `${finished ? "You've answered every stage. " : ""}Revisit "${weakest.module.title}" next — it's your lowest score so far.`
            : finished
              ? "You've answered every stage and you're strong across the whole journey."
              : "Strong so far. Keep going through the remaining stages."}
      </p>
      <ul className="mt-4 space-y-3">
        {summary.stages.map(({ module, percent, level }) => (
          <li key={module.slug}>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 text-sm">
              <span className="min-w-0 truncate text-primary">
                {module.number}. {module.title}
              </span>
              <span className="shrink-0 font-mono text-[0.625rem] uppercase tracking-widest text-muted-foreground">
                {READINESS_LABEL[level]}
                {percent != null ? ` · ${percent}%` : ""}
              </span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className={cn("h-full rounded-full", BAR[level])}
                style={{ width: `${percent ?? 0}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
