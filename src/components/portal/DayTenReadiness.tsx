import { Check } from "lucide-react";
import learningPath from "@/assets/learning-path.webp.asset.json";
import { assetUrl } from "@/lib/asset-url";

export function DayTenReadiness() {
  return (
    <section className="border-y border-border py-6">
      <div className="grid items-center gap-6 md:grid-cols-2">
        <img src={assetUrl(learningPath)} alt="An illustrated virtual assistant learning journey" className="mx-auto aspect-[4/3] w-full max-w-sm object-contain" />
        <div className="min-w-0">
          <p className="eyebrow text-accent-deep">Your final Accelerator day</p>
          <h2 className="mt-2 text-2xl text-primary">Congratulations on making it to Day 10!</h2>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">There are no lesson videos this week. Today is your application-readiness workshop: work through the slides, notes, checklist and final assignment. Optional YouTube learning links are in your notes.</p>
        </div>
      </div>
      <h3 className="mt-5 font-display text-lg text-primary">Your ready-to-apply kit</h3>
      <ul className="mt-3 grid gap-3 text-sm text-foreground sm:grid-cols-2">
        {[
          "Clear services, target roles and ideal-client focus",
          "An accurate, tailored CV and short cover letter",
          "Three relevant, safely shareable portfolio samples",
          "Consistent LinkedIn and freelance profiles",
          "Rates, scope boundaries and availability",
          "Discovery-call preparation and references with consent",
          "Proposal, agreement and onboarding templates",
          "Verified opportunities and an application tracker",
        ].map((item) => (
          <li key={item} className="flex items-start gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-accent-deep" /><span>{item}</span></li>
        ))}
      </ul>
      <p className="mt-5 border-l-4 border-accent pl-4 text-sm leading-relaxed text-primary">Certification will be issued after all your work has been completed, marked and approved by the instructor. Reaching the final day is a milestone, not automatic certification approval.</p>
    </section>
  );
}