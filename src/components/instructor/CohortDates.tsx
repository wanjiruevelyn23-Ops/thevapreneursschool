import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, Save } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fromLocalInput, toLocalInput } from "@/lib/cohorts";

type Cohort = { id: string; name: string; starts_on: string };

/**
 * Instructor-only: when this lesson opens for each cohort. Saved on its own,
 * separately from the lesson content, so changing a date never touches the
 * lesson text and one cohort's date never moves another's.
 */
export function CohortDates({
  courseSlug,
  moduleSlug,
  unitLabel,
}: {
  courseSlug: string;
  moduleSlug: string;
  unitLabel: string;
}) {
  const [cohorts, setCohorts] = useState<Cohort[]>([]);
  const [dates, setDates] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [newName, setNewName] = useState("");
  const [newStart, setNewStart] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const { data: cohortRows, error } = await supabase
      .from("course_cohorts")
      .select("id, name, starts_on")
      .eq("course_slug", courseSlug)
      .order("starts_on", { ascending: true });
    if (error) {
      toast.error("Could not load cohorts", { description: error.message });
      setLoading(false);
      return;
    }
    const list = cohortRows ?? [];
    const { data: releaseRows } = list.length
      ? await supabase
          .from("cohort_module_releases")
          .select("cohort_id, release_at")
          .eq("module_slug", moduleSlug)
          .in("cohort_id", list.map((c) => c.id))
      : { data: [] };
    const next: Record<string, string> = {};
    for (const c of list) next[c.id] = "";
    for (const r of releaseRows ?? []) next[r.cohort_id] = toLocalInput(r.release_at);
    setCohorts(list);
    setDates(next);
    setSaved(next);
    setLoading(false);
  }, [courseSlug, moduleSlug]);

  useEffect(() => {
    void load();
  }, [load]);

  const dirty = cohorts.some((c) => (dates[c.id] ?? "") !== (saved[c.id] ?? ""));

  async function save() {
    setSaving(true);
    const changed = cohorts.filter((c) => (dates[c.id] ?? "") !== (saved[c.id] ?? ""));
    const upserts = changed
      .filter((c) => dates[c.id])
      .map((c) => ({
        cohort_id: c.id,
        module_slug: moduleSlug,
        release_at: fromLocalInput(dates[c.id] ?? ""),
        updated_at: new Date().toISOString(),
      }));
    const cleared = changed.filter((c) => !dates[c.id]).map((c) => c.id);
    const results = await Promise.all([
      upserts.length
        ? supabase.from("cohort_module_releases").upsert(upserts, { onConflict: "cohort_id,module_slug" })
        : null,
      cleared.length
        ? supabase.from("cohort_module_releases").delete().eq("module_slug", moduleSlug).in("cohort_id", cleared)
        : null,
    ]);
    setSaving(false);
    const failed = results.find((r) => r?.error);
    if (failed?.error) {
      toast.error("Could not save the opening dates", { description: failed.error.message });
    } else {
      toast.success("Opening dates saved");
    }
    await load();
  }

  async function addCohort() {
    const name = newName.trim();
    if (!name || !newStart) return;
    const { error } = await supabase
      .from("course_cohorts")
      .insert({ course_slug: courseSlug, name, starts_on: newStart });
    if (error) {
      toast.error("Could not add the cohort", {
        description: error.code === "23505" ? "A cohort with that name already exists." : error.message,
      });
      return;
    }
    toast.success(`${name} added`, {
      description: `Every ${unitLabel.toLowerCase()} stays locked for it until you give it an opening date. New enrolments now join ${name}.`,
    });
    setNewName("");
    setNewStart("");
    await load();
  }

  return (
    <section className="rounded-xl border border-border bg-card p-5 sm:col-span-2">
      <h2 className="text-lg text-primary">When this {unitLabel.toLowerCase()} opens, per cohort</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Each cohort has its own date. Changing one cohort never affects another. A cohort with no
        date can't open this {unitLabel.toLowerCase()} yet.
      </p>
      {loading ? (
        <p className="mt-4 text-sm text-muted-foreground">Loading dates…</p>
      ) : (
        <div className="mt-4 space-y-3">
          {cohorts.map((c) => {
            const value = dates[c.id] ?? "";
            const open = value && new Date(value) <= new Date();
            return (
              <div key={c.id} className="grid items-center gap-2 sm:grid-cols-[9rem_minmax(0,16rem)_auto]">
                <span className="text-sm font-medium text-foreground">{c.name}</span>
                <Input
                  type="datetime-local"
                  aria-label={`Opening date for ${c.name}`}
                  value={value}
                  onChange={(e) => setDates({ ...dates, [c.id]: e.target.value })}
                />
                <span className="font-mono text-[0.7rem] uppercase tracking-[0.12em] text-muted-foreground">
                  {!value ? "Locked — no date" : open ? "Open" : "Upcoming"}
                </span>
              </div>
            );
          })}
          <Button variant="outline" size="sm" onClick={() => void save()} disabled={!dirty || saving}>
            {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
            Save opening dates
          </Button>
        </div>
      )}
      <div className="mt-5 border-t border-border pt-4">
        <p className="text-sm font-medium text-foreground">Start a new cohort</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Input
            className="max-w-[11rem]"
            placeholder="e.g. Cohort 3"
            aria-label="New cohort name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <Input
            className="max-w-[11rem]"
            type="date"
            aria-label="New cohort start date"
            value={newStart}
            onChange={(e) => setNewStart(e.target.value)}
          />
          <Button variant="outline" size="sm" onClick={() => void addCohort()} disabled={!newName.trim() || !newStart}>
            <Plus className="mr-1.5 h-4 w-4" /> Add cohort
          </Button>
        </div>
      </div>
    </section>
  );
}
