/**
 * Content data model for The VApreneurs School LMS.
 *
 * New modules, quizzes and notes are added as DATA in src/content/modules/*.ts —
 * never hardcoded into components. Everything below is plain serializable data
 * so a new module can be dropped in by appending one object to a course's
 * `modules` array.
 */

export type LessonBlock =
  | { type: "heading"; text: string }
  | { type: "subheading"; text: string }
  | { type: "paragraph"; text: string }
  | { type: "list"; items: string[]; ordered?: boolean }
  | { type: "callout"; title: string; text: string }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "quote"; text: string };

export type QuizQuestion = {
  id: string;
  question: string;
  options: string[];
  /** Index into `options` of the correct answer. */
  answerIndex: number;
  explanation?: string;
  /** Marks for a correct answer (default 1). */
  marks?: number;
};

/**
 * Original, unedited source notes for a module. `paragraphs` is rendered in the
 * portal "Notes" toggle and is also what gets packaged into the downloadable
 * Word document, so no separate file upload is needed.
 */
export type ModuleNotes = {
  title: string;
  fileName: string;
  /** Optional short standfirst shown under the notes title. */
  intro?: string;
  /** The notes, written exactly as supplied, as structured blocks. */
  blocks: LessonBlock[];
};


/** Practical work handed in after the lesson. Drop one in per module as content lands. */
export type ModuleAssignment = {
  title: string;
  intro?: string;
  tasks: string[];
  deliverable?: string;
  /** Optional guidance on how the work is judged. */
  criteria?: string[];
};

/** A file the instructor attached to a module for students to download. */
export type ModuleResource = {
  /** Storage path inside the module-files bucket. */
  path: string;
  /** Name shown to students. */
  name: string;
  /** Size in bytes, for display. */
  size?: number;
};

export type CourseModule = {
  slug: string;
  number: number;
  title: string;
  summary: string;
  /** Estimated study time, e.g. "45 min". */
  duration?: string;
  /** Empty array = content not published yet; the portal shows a placeholder. */
  lesson: LessonBlock[];
  /** Empty array = no quiz yet; the module can be marked complete directly. */
  quiz: QuizQuestion[];
  notes?: ModuleNotes;
  assignment?: ModuleAssignment;
  /** Instructor-uploaded downloads (PDF, Word, slides…). */
  resources?: ModuleResource[];
  /** Video lesson link (YouTube, Vimeo, Loom or Google Drive). */
  videoUrl?: string;
  /** All video lesson links in order (supports multiple videos per module/day). */
  videoUrls?: string[];
  /** Presentation slides students can view/download. */
  slides?: ModuleResource[];
  /** When the lesson opens to students (ISO). Unset = as soon as it's published. */
  releaseAt?: string;
  /** What students see after a quiz: score + answers, score only, or nothing. */
  quizFeedback?: QuizFeedback;
};

export type QuizFeedback = "full" | "score" | "none";



export type CourseCategory = "skill" | "toolkit" | "cohort";

export type CourseAvailability = "waiting-list" | "available";

export type Course = {
  slug: string;
  title: string;
  /** Which waypoint of the route map this course belongs to. */
  waypoint: 1 | 2 | 3;
  category: CourseCategory;
  /**
   * "assessment" courses have no video: each stage is a guide, instantly marked
   * dilemmas and likely questions, with a readiness summary at the end.
   */
  format?: "assessment";
  /** Set once the course's content is published in the portal: the public syllabus stops saying "Publishing soon". Access is still decided by the database. */
  contentLive?: boolean;
  eyebrow: string;
  tagline: string;
  description: string;
  outcomes: string[];
  /** Course price displayed on the course card. */
  price: string;
  /** Controls whether students can access the course or join the waiting list. */
  availability: CourseAvailability;
  /** Date the course becomes available for enrolment/access. */
  availableFrom?: string;
  /** Skill tracks offer an added-coaching option; toolkits are self-taught only. */
  coaching: boolean;
  modules: CourseModule[];
};

export type TrackKey = "self" | "coaching";

export const TRACK_LABEL: Record<TrackKey, string> = {
  self: "Self-taught",
  coaching: "With coaching",
};

/** Helper for modules whose content is still being written. */
export function placeholderModule(
  number: number,
  title: string,
  summary: string,
): CourseModule {
  return {
    slug: `module-${number}`,
    number,
    title,
    summary,
    lesson: [],
    quiz: [],
  };
}
