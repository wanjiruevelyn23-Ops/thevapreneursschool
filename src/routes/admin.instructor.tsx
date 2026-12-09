import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, Eye, FileDown, Loader2, Plus, RefreshCw, Save, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { LMS_COURSES as COURSES } from "@/content/courses";
import type {
  CourseModule,
  LessonBlock,
  ModuleAssignment,
  ModuleNotes,
  ModuleResource,
  QuizFeedback,
  QuizQuestion,
} from "@/content/types";
import { videoEmbedUrl } from "@/lib/video";
import {
  formatFileSize,
  getModuleFileUrl,
  useModuleOverrides,
  overrideKey,
} from "@/lib/content-overrides";
import { BlockEditor } from "@/components/instructor/BlockEditor";
import { CohortDates } from "@/components/instructor/CohortDates";
import { toLocalInput } from "@/lib/cohorts";
import { NotesView } from "@/components/portal/NotesView";
import { AssignmentView } from "@/components/portal/AssignmentView";
import { ModuleDownloads } from "@/components/portal/ModuleDownloads";
import { DayTenReadiness } from "@/components/portal/DayTenReadiness";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Logo } from "@/components/brand/Logo";
import { Eyebrow } from "@/components/brand/Section";
import { cn } from "@/lib/utils";


const TITLE = "Instructor Studio | The VApreneurs School";
const DESCRIPTION =
  "Write and publish module notes, lessons, quizzes and assignments for VApreneurs School students.";

export const Route = createFileRoute("/admin/instructor")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: InstructorPage,
});

type Draft = {
  title: string;
  summary: string;
  duration: string;
  lesson: LessonBlock[];
  notes: ModuleNotes;
  quiz: QuizQuestion[];
  assignment: ModuleAssignment;
  resources: ModuleResource[];
  slides: ModuleResource[];
  videoUrls: string[];
  /** datetime-local value in the instructor's timezone, "" = open on publish. */
  releaseAt: string;
  quizFeedback: QuizFeedback;
};



const emptyNotes = (title: string): ModuleNotes => ({
  title: `${title} — notes`,
  fileName: "module-notes.docx",
  intro: "",
  blocks: [],
});

const emptyAssignment = (): ModuleAssignment => ({
  title: "",
  intro: "",
  tasks: [],
  deliverable: "",
  criteria: [],
});

function InstructorPage() {
  const { user, loading } = useAuth();
  const isAdmin = useIsAdmin(user?.id);
  const { rows, map, loading: loadingContent, reload } = useModuleOverrides(user?.id);

  const [courseSlug, setCourseSlug] = useState(COURSES[0]?.slug ?? "");
  const [moduleSlug, setModuleSlug] = useState(COURSES[0]?.modules[0]?.slug ?? "");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  const course = useMemo(() => COURSES.find((c) => c.slug === courseSlug), [courseSlug]);
  const builtIn = useMemo(
    () => course?.modules.find((m) => m.slug === moduleSlug),
    [course, moduleSlug],
  );
  const stored = map.get(overrideKey(courseSlug, moduleSlug));
  /** Cohort courses open each lesson on the cohort's own date, not one shared date. */
  const byCohort = course?.category === "cohort";

  // Load the selected module into the editor: stored version first, built-in as fallback.
  useEffect(() => {
    if (!builtIn) return;
    setDraft(fromSources(builtIn, stored));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseSlug, moduleSlug, stored?.id, stored?.updated_at, builtIn?.slug]);

  if (loading) {
    return <Shell><p className="text-sm text-muted-foreground">Loading…</p></Shell>;
  }

  if (!user) {
    return (
      <Shell>
        <h1 className="text-2xl text-primary">Instructor sign-in required</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Sign in with your instructor account to write and publish course material.
        </p>
        <Button asChild variant="brand" className="mt-4">
          <Link to="/auth">Sign in</Link>
        </Button>
      </Shell>
    );
  }

  if (!isAdmin) {
    return (
      <Shell email={user.email ?? undefined}>
        <h1 className="text-2xl text-primary">Instructors only</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This account doesn't have instructor access. Ask the school owner to grant it.
        </p>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/portal">Back to portal</Link>
        </Button>
      </Shell>
    );
  }

  /** publish: true = go live, false = take offline, undefined = keep current state. */
  async function save(publish?: boolean) {
    if (!draft || !builtIn || !user || loadingContent) return;
    setSaving(true);
    const cleanVideoUrls = draft.videoUrls.map((u) => u.trim()).filter(Boolean);
    const payload = {
      course_slug: courseSlug,
      module_slug: moduleSlug,
      title: draft.title.trim() || null,
      summary: draft.summary.trim() || null,
      duration: draft.duration.trim() || null,
      lesson: draft.lesson,
      quiz: draft.quiz,
      notes: draft.notes.blocks.length ? draft.notes : null,
      assignment: draft.assignment.tasks.length || draft.assignment.title.trim()
        ? draft.assignment
        : null,
      resources: draft.resources,
      slides: draft.slides,
      video_url: cleanVideoUrls[0] ?? null,
      video_urls: cleanVideoUrls,
      release_at: draft.releaseAt ? new Date(draft.releaseAt).toISOString() : null,
      quiz_feedback: draft.quizFeedback,
      published: publish ?? stored?.published ?? false,

      updated_by: user.id,
    };
    // Compare-and-save atomically: an older open editor must never erase
    // content imported or saved elsewhere after it loaded.
    const { data, error } = stored
      ? await supabase
          .from("module_content")
          .update(payload as never)
          .eq("id", stored.id)
          .eq("updated_at", stored.updated_at)
          .select("id")
      : await supabase.from("module_content").insert(payload as never).select("id");
    setSaving(false);
    if (error) {
      toast.error("Could not save", { description: error.message });
      return;
    }
    if (!data?.length) {
      toast.error("Newer saved content found", {
        description: "Your older version was not saved. The latest saved content has been loaded; review it before saving again.",
      });
      await reload();
      return;
    }
    toast.success(
      publish === true
        ? !byCohort && draft.releaseAt && new Date(draft.releaseAt) > new Date()
          ? `Scheduled — opens ${new Date(draft.releaseAt).toLocaleString()}`
          : "Published to students"
        : publish === false
          ? "Unpublished — hidden from students"
          : "Changes saved",
    );
    await reload();
  }

  async function removeOverride() {
    if (!stored || loadingContent || saving) return;
    const { data, error } = await supabase.from("module_content").delete().eq("id", stored.id).eq("updated_at", stored.updated_at).select("id");
    if (error) {
      toast.error("Could not reset", { description: error.message });
      return;
    }
    if (!data?.length) {
      toast.error("Newer saved content found", { description: "The module was not reset. Review the latest saved content first." });
      await reload();
      return;
    }
    toast.success("Reset to the built-in version");
    await reload();
  }

  const publishedCount = rows.filter((r) => r.published).length;

  return (
    <div className="min-h-screen bg-background lg:flex">
      <aside className="bg-sidebar text-sidebar-foreground lg:min-h-screen lg:w-72 lg:shrink-0">
        <div className="px-5 py-5">
          <Link to="/">
            <Logo tone="light" />
          </Link>
        </div>
        <div className="px-5 pb-3">
          <p className="font-mono text-[11px] tracking-[0.12em] text-sidebar-foreground/60 uppercase">
            Instructor studio
          </p>
          <p className="mt-1 text-xs text-sidebar-foreground/70">
            {publishedCount} module{publishedCount === 1 ? "" : "s"} published
          </p>
        </div>
        <div className="max-h-[60vh] overflow-y-auto px-3 pb-6 lg:max-h-none">
          {COURSES.map((c) => (
            <div key={c.slug} className="mb-3">
              <p className="px-2 py-1.5 text-xs font-semibold text-sidebar-foreground/80">
                {c.title}
              </p>
              <ul>
                {c.modules.map((m) => {
                  const row = map.get(overrideKey(c.slug, m.slug));
                  const active = c.slug === courseSlug && m.slug === moduleSlug;
                  return (
                    <li key={m.slug}>
                      <button
                        type="button"
                        onClick={() => {
                          setCourseSlug(c.slug);
                          setModuleSlug(m.slug);
                        }}
                        className={cn(
                          "flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm transition-colors",
                          active
                            ? "bg-sidebar-primary text-sidebar-primary-foreground"
                            : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                        )}
                      >
                        <span className="w-4 shrink-0 text-xs opacity-70">{m.number}</span>
                        <span className="flex-1 truncate">{m.title}</span>
                        {row ? (
                          <span
                            className={cn(
                              "shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] tracking-[0.1em] uppercase",
                              row.published
                                ? "bg-accent text-accent-foreground"
                                : "bg-sidebar-accent text-sidebar-accent-foreground",
                            )}
                          >
                            {row.published ? "Live" : "Draft"}
                          </span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </aside>

      <main className="flex-1 px-5 py-8 lg:px-10">
        <div className="mx-auto max-w-4xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button asChild variant="ghost" size="sm">
              <Link to="/portal">
                <ArrowLeft className="mr-1.5 h-4 w-4" /> Portal
              </Link>
            </Button>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={loadingContent || saving}
                onClick={async () => {
                  if (!window.confirm("Reload saved content? Any unsaved changes in this module will be discarded.")) return;
                  const latestRows = await reload();
                  if (!latestRows || !builtIn) {
                    toast.error("Could not reload saved content");
                    return;
                  }
                  setDraft(fromSources(builtIn, latestRows.find((row) => row.course_slug === courseSlug && row.module_slug === moduleSlug)));
                  toast.success("Latest saved content loaded");
                }}
              >
                <RefreshCw className="mr-1.5 h-4 w-4" /> Refresh saved content
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link to="/admin/submissions">Submissions</Link>
              </Button>
              {builtIn ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setDraft(fromSources(builtIn, undefined))}
                >
                  <Upload className="mr-1.5 h-4 w-4" /> Load built-in text
                </Button>
              ) : null}
              {stored ? (
                <Button variant="outline" size="sm" onClick={removeOverride}>
                  <Trash2 className="mr-1.5 h-4 w-4" /> Reset module
                </Button>
              ) : null}
            </div>
          </div>

          <Eyebrow className="mt-6">
            {course?.title} · {course?.category === "cohort" ? "Day" : course?.format === "assessment" ? "Stage" : "Module"} {builtIn?.number}
          </Eyebrow>
          <h1 className="mt-3 text-3xl text-primary">{draft?.title || builtIn?.title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {stored
              ? stored.published
                ? byCohort
                  ? "Published. Each cohort gets it on its own opening date, set below."
                  : stored.release_at && new Date(stored.release_at) > new Date()
                  ? `Scheduled — students get it on ${new Date(stored.release_at).toLocaleString()}.`
                  : "Live for students. Saved changes show to them straight away."
                : "Draft — hidden from students until you publish."
              : "No instructor version yet. Write it below, then save or publish."}
            {loadingContent ? " Loading saved content…" : ""}
          </p>

          {draft ? (
            <>
              <div className="mt-6 grid gap-4 sm:grid-cols-2">
                <Field label="Title">
                  <Input
                    value={draft.title}
                    onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  />
                </Field>
                <Field label="Study time">
                  <Input
                    value={draft.duration}
                    placeholder="e.g. 50 min"
                    onChange={(e) => setDraft({ ...draft, duration: e.target.value })}
                  />
                </Field>
                {byCohort ? (
                  <CohortDates courseSlug={courseSlug} moduleSlug={moduleSlug} unitLabel="Day" />
                ) : (
                  <>
                    <Field label="Release date & time (optional)">
                      <Input
                        type="datetime-local"
                        value={draft.releaseAt}
                        onChange={(e) => setDraft({ ...draft, releaseAt: e.target.value })}
                      />
                    </Field>
                    <p className="self-end pb-2 text-xs text-muted-foreground">
                      Leave empty to open as soon as you publish. Until this time, students see the
                      lesson as Upcoming and can't open it.
                    </p>
                  </>
                )}
                <div className="sm:col-span-2">
                  <Field label="Short summary">
                    <Textarea
                      rows={2}
                      value={draft.summary}
                      onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
                    />
                  </Field>
                </div>
              </div>

              <Tabs
                key={course?.format ?? "standard"}
                defaultValue={course?.format === "assessment" ? "lesson" : "video"}
                className="mt-8"
              >
                <TabsList className="h-auto flex-wrap">
                  {course?.format === "assessment" ? (
                    <>
                      <TabsTrigger value="lesson">Stage guide</TabsTrigger>
                      <TabsTrigger value="quiz">Dilemmas</TabsTrigger>
                      <TabsTrigger value="notes">Likely questions</TabsTrigger>
                      <TabsTrigger value="files">Resources</TabsTrigger>
                    </>
                  ) : (
                    <>
                      <TabsTrigger value="video">Video</TabsTrigger>
                      <TabsTrigger value="slides">Slides</TabsTrigger>
                      <TabsTrigger value="notes">Notes</TabsTrigger>
                      <TabsTrigger value="lesson">Lesson</TabsTrigger>
                      <TabsTrigger value="quiz">Quiz</TabsTrigger>
                      <TabsTrigger value="assignment">Assignment</TabsTrigger>
                      <TabsTrigger value="files">Resources</TabsTrigger>
                    </>
                  )}

                </TabsList>

                <TabsContent value="video" className="mt-6 space-y-5">
                  {draft.videoUrls.map((url, idx) => {
                    const embed = videoEmbedUrl(url);
                    const label = draft.videoUrls.length > 1 ? `Video ${idx + 1} link` : "Video link";
                    return (
                      <div key={idx} className="space-y-3 rounded-lg border border-border p-4">
                        <div className="flex items-end gap-2">
                          <div className="min-w-0 flex-1">
                            <Field label={label}>
                              <Input
                                value={url}
                                placeholder="https://www.youtube.com/watch?v=… (YouTube, Vimeo, Loom or Google Drive)"
                                onChange={(e) => {
                                  const next = [...draft.videoUrls];
                                  next[idx] = e.target.value;
                                  setDraft({ ...draft, videoUrls: next });
                                }}
                              />
                            </Field>
                          </div>
                          {draft.videoUrls.length > 1 ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={`Remove video ${idx + 1}`}
                              onClick={() =>
                                setDraft({
                                  ...draft,
                                  videoUrls: draft.videoUrls.filter((_, i) => i !== idx),
                                })
                              }
                            >
                              <Trash2 className="h-4 w-4 text-muted-foreground" />
                            </Button>
                          ) : null}
                        </div>
                        {url.trim() ? (
                          embed ? (
                            <div className="aspect-video overflow-hidden rounded-lg border bg-muted">
                              <iframe
                                src={embed}
                                title={`Video ${idx + 1} preview`}
                                className="h-full w-full"
                                allow="fullscreen; picture-in-picture"
                                allowFullScreen
                              />
                            </div>
                          ) : (
                            <p className="text-sm text-destructive">
                              This link can't be played inside the portal. Use a YouTube, Vimeo, Loom or
                              Google Drive (shared "anyone with the link") video link.
                            </p>
                          )
                        ) : null}
                      </div>
                    );
                  })}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setDraft({ ...draft, videoUrls: [...draft.videoUrls, ""] })}
                  >
                    <Plus className="h-4 w-4" /> Add another video
                  </Button>
                  {draft.videoUrls.every((u) => !u.trim()) ? (
                    courseSlug === "accelerator" && moduleSlug === "day-10" ? <DayTenReadiness /> : <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
                      No video yet. Upload your video to YouTube (unlisted), Vimeo, Loom or Google
                      Drive and paste the link here. Students see a placeholder until then.
                    </p>
                  ) : null}
                </TabsContent>

                <TabsContent value="slides" className="mt-6">
                  <FileManager
                    key={`${courseSlug}:${moduleSlug}:slides`}
                    courseSlug={courseSlug}
                    moduleSlug={moduleSlug}
                    label="Presentation slides"
                    empty="No slides yet. Upload a PDF or PowerPoint deck (up to 50 MB)."
                    resources={draft.slides}
                    onChange={(update) => setDraft((current) => current ? { ...current, slides: update(current.slides) } : current)}
                  />
                </TabsContent>

                <TabsContent value="notes" className="mt-6 space-y-4">
                  <div className="flex justify-end">
                    <Dialog>
                      <DialogTrigger asChild>
                        <Button type="button" variant="outline" disabled={loadingContent || !stored?.notes}>
                          <Eye className="mr-1.5 h-4 w-4" /> Preview saved notes
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] max-w-4xl overflow-y-auto" aria-describedby={undefined}>
                        <DialogHeader>
                          <DialogTitle className="pr-8">{stored?.title ?? builtIn?.title} — Student preview</DialogTitle>
                        </DialogHeader>
                        {stored?.notes ? <NotesView notes={stored.notes} /> : null}
                      </DialogContent>
                    </Dialog>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Notes title">
                      <Input
                        value={draft.notes.title}
                        onChange={(e) =>
                          setDraft({ ...draft, notes: { ...draft.notes, title: e.target.value } })
                        }
                      />
                    </Field>
                    <Field label="Download file name">
                      <Input
                        value={draft.notes.fileName}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            notes: { ...draft.notes, fileName: e.target.value },
                          })
                        }
                      />
                    </Field>
                  </div>
                  <Field label="Intro line (optional)">
                    <Textarea
                      rows={2}
                      value={draft.notes.intro ?? ""}
                      onChange={(e) =>
                        setDraft({ ...draft, notes: { ...draft.notes, intro: e.target.value } })
                      }
                    />
                  </Field>
                  <BlockEditor
                    label="Notes content"
                    blocks={draft.notes.blocks}
                    onChange={(blocks) => setDraft({ ...draft, notes: { ...draft.notes, blocks } })}
                  />
                </TabsContent>

                <TabsContent value="lesson" className="mt-6">
                  <BlockEditor
                    label="Lesson content"
                    blocks={draft.lesson}
                    onChange={(lesson) => setDraft({ ...draft, lesson })}
                  />
                </TabsContent>

                <TabsContent value="quiz" className="mt-6 space-y-4">
                  <Field label="After submitting, students see">
                    <select
                      className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                      value={draft.quizFeedback}
                      onChange={(e) =>
                        setDraft({ ...draft, quizFeedback: e.target.value as QuizFeedback })
                      }
                    >
                      <option value="full">Their score and the correct answers</option>
                      <option value="score">Their score only</option>
                      <option value="none">Nothing — just "submitted"</option>
                    </select>
                  </Field>
                  <QuizEditor
                    quiz={draft.quiz}
                    onChange={(quiz) => setDraft({ ...draft, quiz })}
                  />
                </TabsContent>

                <TabsContent value="files" className="mt-6">
                  <div className="mb-4 flex justify-end">
                    <Dialog>
                      <DialogTrigger asChild>
                        <Button variant="outline" disabled={loadingContent || !stored?.resources.length}>
                          <Eye className="mr-1.5 h-4 w-4" /> Preview saved resources
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] max-w-4xl overflow-y-auto" aria-describedby={undefined}>
                        <DialogHeader><DialogTitle className="pr-8">{stored?.title ?? builtIn?.title} — Resources preview</DialogTitle></DialogHeader>
                        <ModuleDownloads resources={stored?.resources ?? []} title="Lesson resources" />
                      </DialogContent>
                    </Dialog>
                  </div>
                  <FileManager
                    key={`${courseSlug}:${moduleSlug}:resources`}
                    courseSlug={courseSlug}
                    moduleSlug={moduleSlug}
                    label="Lesson resources"
                    empty="No resources yet. Upload extra reading, templates or documents — up to 50 MB each."
                    resources={draft.resources}
                    onChange={(update) => setDraft((current) => current ? { ...current, resources: update(current.resources) } : current)}
                  />
                </TabsContent>


                <TabsContent value="assignment" className="mt-6 space-y-4">
                  <div className="flex justify-end">
                    <Dialog>
                      <DialogTrigger asChild>
                        <Button variant="outline" disabled={loadingContent || !stored?.assignment}>
                          <Eye className="mr-1.5 h-4 w-4" /> Preview saved assignment
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] max-w-4xl overflow-y-auto" aria-describedby={undefined}>
                        <DialogHeader><DialogTitle className="pr-8">{stored?.title ?? builtIn?.title} — Assignment preview</DialogTitle></DialogHeader>
                        <div className="mt-8 surface-card p-6">
                          {stored?.assignment && builtIn ? <AssignmentView assignment={stored.assignment} unit={course?.category === "cohort" ? "Day" : "Module"} number={builtIn.number} /> : null}
                        </div>
                      </DialogContent>
                    </Dialog>
                  </div>
                  <Field label="Assignment title">
                    <Input
                      value={draft.assignment.title}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          assignment: { ...draft.assignment, title: e.target.value },
                        })
                      }
                    />
                  </Field>
                  <Field label="Intro (optional)">
                    <Textarea
                      rows={2}
                      value={draft.assignment.intro ?? ""}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          assignment: { ...draft.assignment, intro: e.target.value },
                        })
                      }
                    />
                  </Field>
                  <Field label="Tasks — one per line">
                    <Textarea
                      rows={5}
                      value={draft.assignment.tasks.join("\n")}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          assignment: {
                            ...draft.assignment,
                            tasks: e.target.value.split("\n").filter((l) => l.trim()),
                          },
                        })
                      }
                    />
                  </Field>
                  <Field label="What to hand in (optional)">
                    <Textarea
                      rows={2}
                      value={draft.assignment.deliverable ?? ""}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          assignment: { ...draft.assignment, deliverable: e.target.value },
                        })
                      }
                    />
                  </Field>
                  <Field label="How it's marked — one point per line (optional)">
                    <Textarea
                      rows={4}
                      value={(draft.assignment.criteria ?? []).join("\n")}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          assignment: {
                            ...draft.assignment,
                            criteria: e.target.value.split("\n").filter((l) => l.trim()),
                          },
                        })
                      }
                    />
                  </Field>
                </TabsContent>
              </Tabs>

              <div className="sticky bottom-0 mt-10 -mx-5 flex flex-wrap items-center gap-3 border-t bg-background/95 px-5 py-4 backdrop-blur lg:-mx-10 lg:px-10">
                {!stored?.published ? (
                  <Button variant="brand" onClick={() => save(true)} disabled={saving || loadingContent}>
                    {saving ? (
                      <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    ) : (
                      <Check className="mr-1.5 h-4 w-4" />
                    )}
                    {!byCohort && draft.releaseAt && new Date(draft.releaseAt) > new Date()
                      ? "Schedule release"
                      : "Publish to students"}
                  </Button>
                ) : null}
                <Button variant="outline" onClick={() => save()} disabled={saving || loadingContent}>
                  <Save className="mr-1.5 h-4 w-4" /> {stored?.published ? "Save changes" : "Save draft"}
                </Button>
                {stored?.published ? (
                  <Button variant="ghost" onClick={() => save(false)} disabled={saving || loadingContent}>
                    Unpublish
                  </Button>
                ) : null}
                <span className="text-xs text-muted-foreground">
                  {stored?.updated_at
                    ? `Last saved ${new Date(stored.updated_at).toLocaleString()}`
                    : "Not saved yet"}
                </span>
              </div>
            </>
          ) : null}
        </div>
      </main>
    </div>
  );
}

function fromSources(
  builtIn: CourseModule,
  stored: ReturnType<typeof useModuleOverrides>["rows"][number] | undefined,
): Draft {
  const storedVideos = stored
    ? stored.video_urls
    : builtIn.videoUrls ?? (builtIn.videoUrl ? [builtIn.videoUrl] : []);
  return {
    title: stored?.title ?? builtIn.title,
    summary: stored?.summary ?? builtIn.summary,
    duration: stored?.duration ?? builtIn.duration ?? "",
    lesson: stored?.lesson ?? builtIn.lesson,
    quiz: stored?.quiz ?? builtIn.quiz,
    notes: stored?.notes ?? builtIn.notes ?? emptyNotes(builtIn.title),
    assignment: stored?.assignment ?? builtIn.assignment ?? emptyAssignment(),
    resources: stored?.resources ?? builtIn.resources ?? [],
    slides: stored?.slides ?? builtIn.slides ?? [],
    videoUrls: storedVideos.length > 0 ? storedVideos : [""],
    releaseAt: toLocalInput(stored?.release_at),
    quizFeedback: stored?.quiz_feedback ?? "full",
  };
}

/** Upload, list and remove the files students can download for this module. */
function FileManager({
  courseSlug,
  moduleSlug,
  resources,
  onChange,
  label,
  empty,
}: {
  courseSlug: string;
  moduleSlug: string;
  label: string;
  empty: string;
  resources: ModuleResource[];
  onChange: (update: (current: ModuleResource[]) => ModuleResource[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const [busy, setBusy] = useState(false);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    const added: ModuleResource[] = [];
    for (const file of Array.from(files)) {
      const safe = file.name.replace(/[^a-zA-Z0-9._-]+/g, "-");
      const path = `${courseSlug}/${moduleSlug}/${Date.now()}-${safe}`;
      const { error } = await supabase.storage.from("module-files").upload(path, file, {
        upsert: false,
      });
      if (error) {
        toast.error(`Could not upload ${file.name}`, { description: error.message });
        continue;
      }
      added.push({ path, name: file.name, size: file.size });
    }
    if (!mounted.current) return;
    setBusy(false);
    if (inputRef.current) inputRef.current.value = "";
    if (added.length) {
      onChange((current) => [...current, ...added]);
      toast.success(
        `${added.length} file${added.length === 1 ? "" : "s"} uploaded — publish to show students`,
      );
    }
  }

  async function remove(resource: ModuleResource) {
    // Removing from a draft must not break the currently saved student's link.
    onChange((current) => current.filter((r) => r.path !== resource.path));
    toast.success("File removed from this draft — save to update students");
  }

  async function open(resource: ModuleResource) {
    const url = await getModuleFileUrl(resource.path);
    if (!url) {
      toast.error("Could not open that file");
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label className="font-mono text-[11px] tracking-[0.12em] uppercase">
          {label}
        </Label>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          {busy ? (
            <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
          ) : (
            <Upload className="mr-1.5 h-4 w-4" />
          )}
          Upload files
        </Button>
        <input
          ref={inputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => void upload(e.target.files)}
        />
      </div>

      {resources.length === 0 ? (
        <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
          {empty}
        </p>
      ) : (
        <ul className="space-y-2">
          {resources.map((resource) => (
            <li
              key={resource.path}
              className="flex items-center justify-between gap-3 rounded-md border bg-card p-3"
            >
              <button
                type="button"
                onClick={() => void open(resource)}
                className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm hover:text-accent-deep"
              >
                <FileDown className="h-4 w-4 shrink-0 text-accent" />
                <span className="truncate">{resource.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {formatFileSize(resource.size)}
                </span>
              </button>
              <Button type="button" size="icon" variant="ghost" onClick={() => void remove(resource)}>
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}


function QuizEditor({
  quiz,
  onChange,
}: {
  quiz: QuizQuestion[];
  onChange: (next: QuizQuestion[]) => void;
}) {
  const update = (index: number, question: QuizQuestion) => {
    const next = [...quiz];
    next[index] = question;
    onChange(next);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <Label className="font-mono text-[11px] tracking-[0.12em] uppercase">
          Quiz questions
        </Label>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() =>
            onChange([
              ...quiz,
              {
                id: `q${quiz.length + 1}-${Math.random().toString(36).slice(2, 7)}`,
                question: "",
                options: ["", "", "", ""],
                answerIndex: 0,
              },
            ])
          }
        >
          <Plus className="mr-1 h-3.5 w-3.5" /> Add question
        </Button>
      </div>

      {quiz.length === 0 ? (
        <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
          No quiz yet. Without questions, students can mark the module complete themselves.
        </p>
      ) : null}

      {quiz.map((question, index) => (
        <div key={question.id} className="space-y-3 rounded-md border bg-card p-4">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[11px] tracking-[0.12em] text-muted-foreground uppercase">
              Question {index + 1}
            </span>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              onClick={() => onChange(quiz.filter((_, i) => i !== index))}
            >
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          </div>
          <Textarea
            rows={2}
            value={question.question}
            placeholder="Question text"
            onChange={(e) => update(index, { ...question, question: e.target.value })}
          />
          <div className="space-y-2">
            {question.options.map((option, optionIndex) => (
              <div key={optionIndex} className="flex items-center gap-2">
                <input
                  type="radio"
                  name={`answer-${question.id}`}
                  checked={question.answerIndex === optionIndex}
                  onChange={() => update(index, { ...question, answerIndex: optionIndex })}
                  className="h-4 w-4 accent-[var(--color-accent)]"
                  aria-label={`Mark option ${optionIndex + 1} as correct`}
                />
                <Input
                  value={option}
                  placeholder={`Option ${optionIndex + 1}`}
                  onChange={(e) => {
                    const options = [...question.options];
                    options[optionIndex] = e.target.value;
                    update(index, { ...question, options });
                  }}
                />
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  onClick={() => {
                    const options = question.options.filter((_, i) => i !== optionIndex);
                    update(index, {
                      ...question,
                      options,
                      answerIndex: Math.min(question.answerIndex, Math.max(options.length - 1, 0)),
                    });
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => update(index, { ...question, options: [...question.options, ""] })}
            >
              <Plus className="mr-1 h-3.5 w-3.5" /> Add option
            </Button>
            <p className="text-xs text-muted-foreground">
              Select the radio button next to the correct answer.
            </p>
          </div>
          <Field label="Marks for a correct answer">
            <Input
              type="number"
              min={1}
              className="w-28"
              value={question.marks ?? 1}
              onChange={(e) =>
                update(index, { ...question, marks: Math.max(1, Number(e.target.value) || 1) })
              }
            />
          </Field>
          <Field label="Explanation shown after answering (optional)">
            <Textarea
              rows={2}
              value={question.explanation ?? ""}
              onChange={(e) => update(index, { ...question, explanation: e.target.value })}
            />
          </Field>
        </div>
      ))}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="font-mono text-[11px] tracking-[0.12em] uppercase">{label}</Label>
      {children}
    </div>
  );
}

function Shell({ children, email }: { children: React.ReactNode; email?: string | undefined }) {
  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-2xl px-5 py-16">
        <Link to="/">
          <Logo />
        </Link>
        <div className="mt-10 rounded-lg border bg-card p-8">
          {children}
          {email ? (
            <p className="mt-4 text-xs text-muted-foreground">Signed in as {email}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
