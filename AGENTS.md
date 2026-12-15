<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- robots.txt and sitemap.xml are server routes that build URLs from the request host — the site is served on more than one domain, and each must point at itself.
- Accelerator learning modules live in a private LMS-only course catalog entry, use `module_content`, and are exposed to students only through active-enrollment-filtered reads; lesson video embeds must be provider-allowlisted.
- Lesson availability (published + release_at passed) is decided in the database by `module_available`; every student read/write path (content RPCs, quiz, progress, hand-ins, files) must check it — why: upcoming lessons must never leak through a side door.
- Student notes and the instructor saved-notes preview share NotesView and LessonBody — keep formatting identical without exposing drafts to student reads.
- Notes render HTTPS links through the shared safe text-link parser, and the final Accelerator day uses a dedicated no-video readiness panel — why: job sources must be usable without adding unsafe rich HTML or promising a missing video.
- Student assignment instructions and downloads share AssignmentView and ModuleDownloads with saved instructor previews — previews never submit work or record student progress.
- Instructor module saves compare the loaded updated_at in the write and reject stale revisions — an older open editor must not erase imported or newer saved content.
- Instructor file operations update only the latest draft's file list and are scoped to the selected module; draft removal does not delete saved storage files — asynchronous uploads and unsaved removals must not erase lesson edits or break saved downloads.
- Stored lesson, quiz and file arrays are authoritative even when empty — intentionally removed content must not reappear from built-in defaults.
- Course completion is recorded by a database trigger on module_progress; completion emails are claimed atomically on course_completions before sending — why: retries must never email a student twice.
- Every course uses the same lesson structure and gating as the Accelerator: `module_available` has no per-course exception and built-in placeholder modules are never openable — why: students must not complete lessons the instructor has not published. Lesson open/locked labels come from `src/lib/lesson-states.ts`.
- Course illustrations are mapped by course slug in `src/content/course-covers.ts` — one place to swap a cover.
- Render uploaded pictures through `assetUrl()` in `src/lib/asset-url.ts`, never a bare `.asset.json` `.url` — why: the custom domain is hosted on Vercel, which cannot serve `/__l5e/` asset paths.

- Public Accelerator intake labels, kickoff dates and previous-cohort status come from ACCELERATOR in the course catalog — one source prevents conflicting announcements across pages; public intake updates never change enrolled students or lesson release dates.
- A course's `format` in the course catalog picks its student and instructor layout (e.g. "assessment": no video, stage guide, dilemmas, likely questions, readiness summary); gating stays in `module_available` for every format — why: layout differences must never become access differences. Readiness levels come from `src/lib/readiness.ts`.
- `contentLive` in the course catalog only changes public syllabus wording once a course's content is published; it never grants access — why: the public site has no read of publish state, and access must stay in `module_available`.
- Cohort courses read a lesson's opening date from the student's own cohort (`cohort_module_releases`, resolved inside `module_available`), not from the shared `module_content.release_at`; a cohort with no date for a lesson is locked — why: rescheduling for a new cohort must never change what an earlier cohort can open.
- Apply saves the application straight from the browser when the checkout server function fails, and shows applicants only plain wording — why: a server/key problem must never block or confuse an applicant.
