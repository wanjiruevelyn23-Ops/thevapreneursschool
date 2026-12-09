CREATE TABLE public.course_cohorts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_slug text NOT NULL,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  starts_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_slug, name)
);
CREATE INDEX course_cohorts_course_idx ON public.course_cohorts (course_slug, starts_on);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.course_cohorts TO authenticated;
GRANT ALL ON public.course_cohorts TO service_role;
ALTER TABLE public.course_cohorts ENABLE ROW LEVEL SECURITY;
CREATE POLICY course_cohorts_admin_all ON public.course_cohorts FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE TABLE public.cohort_module_releases (
  cohort_id uuid NOT NULL REFERENCES public.course_cohorts(id) ON DELETE CASCADE,
  module_slug text NOT NULL,
  release_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cohort_id, module_slug)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cohort_module_releases TO authenticated;
GRANT ALL ON public.cohort_module_releases TO service_role;
ALTER TABLE public.cohort_module_releases ENABLE ROW LEVEL SECURITY;
CREATE POLICY cohort_module_releases_admin_all ON public.cohort_module_releases FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

ALTER TABLE public.enrollments ADD COLUMN cohort_id uuid REFERENCES public.course_cohorts(id) ON DELETE SET NULL;
CREATE INDEX enrollments_cohort_idx ON public.enrollments (cohort_id);

-- Starting cohorts for the Accelerator.
INSERT INTO public.course_cohorts (course_slug, name, starts_on) VALUES
  ('accelerator', 'Cohort 1', '2026-11-23'),
  ('accelerator', 'Cohort 2', '2026-12-16');

-- Cohort 1 keeps the dates it ran on (Day 1 back to its original morning).
INSERT INTO public.cohort_module_releases (cohort_id, module_slug, release_at)
SELECT c.id, m.module_slug,
  CASE WHEN m.module_slug = 'day-1' THEN '2026-11-23 04:00:00+00'::timestamptz
       ELSE COALESCE(m.release_at, '2026-11-23 04:00:00+00'::timestamptz) END
FROM public.module_content m
JOIN public.course_cohorts c ON c.course_slug = 'accelerator' AND c.name = 'Cohort 1'
WHERE m.course_slug = 'accelerator';

-- Cohort 2: weekdays from 16 December, 7:00 am Nairobi.
INSERT INTO public.cohort_module_releases (cohort_id, module_slug, release_at)
SELECT c.id, v.module_slug, v.release_at
FROM public.course_cohorts c,
  (VALUES
    ('day-1', '2026-12-16 04:00:00+00'::timestamptz),
    ('day-2', '2026-12-17 04:00:00+00'::timestamptz),
    ('day-3', '2026-12-18 04:00:00+00'::timestamptz),
    ('day-4', '2026-12-21 04:00:00+00'::timestamptz),
    ('day-5', '2026-12-22 04:00:00+00'::timestamptz),
    ('day-6', '2026-12-23 04:00:00+00'::timestamptz),
    ('day-7', '2026-12-24 04:00:00+00'::timestamptz),
    ('day-8', '2026-12-25 04:00:00+00'::timestamptz),
    ('day-9', '2026-12-28 04:00:00+00'::timestamptz),
    ('day-10', '2026-12-29 04:00:00+00'::timestamptz)
  ) AS v(module_slug, release_at)
WHERE c.course_slug = 'accelerator' AND c.name = 'Cohort 2';

-- Existing Accelerator students ran with Cohort 1.
UPDATE public.enrollments e SET cohort_id = c.id
FROM public.course_cohorts c
WHERE e.course_slug = 'accelerator' AND c.course_slug = 'accelerator' AND c.name = 'Cohort 1';

-- New enrolments join the newest cohort of their course; a cohort must belong to the same course.
CREATE OR REPLACE FUNCTION public.enrollment_cohort_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.cohort_id IS NULL THEN
    SELECT c.id INTO NEW.cohort_id FROM public.course_cohorts c
    WHERE c.course_slug = NEW.course_slug ORDER BY c.starts_on DESC, c.created_at DESC LIMIT 1;
  END IF;
  IF NEW.cohort_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.course_cohorts c WHERE c.id = NEW.cohort_id AND c.course_slug = NEW.course_slug
  ) THEN
    RAISE EXCEPTION 'That cohort belongs to a different course';
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.enrollment_cohort_guard() FROM public, anon, authenticated;
CREATE TRIGGER enrollment_cohort_guard BEFORE INSERT OR UPDATE OF cohort_id, course_slug ON public.enrollments
  FOR EACH ROW EXECUTE FUNCTION public.enrollment_cohort_guard();

-- The date a module opens for the signed-in student: their cohort's date when they
-- are in a cohort, otherwise the module's general date. 'infinity' = not scheduled.
CREATE OR REPLACE FUNCTION public.module_release_for_me(_course_slug text, _module_slug text)
RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE
    WHEN e.cohort_id IS NOT NULL THEN COALESCE(r.release_at, 'infinity'::timestamptz)
    ELSE m.release_at
  END
  FROM public.module_content m
  LEFT JOIN public.enrollments e ON e.user_id = auth.uid() AND e.course_slug = m.course_slug
  LEFT JOIN public.cohort_module_releases r ON r.cohort_id = e.cohort_id AND r.module_slug = m.module_slug
  WHERE m.course_slug = _course_slug AND m.module_slug = _module_slug
$$;
REVOKE EXECUTE ON FUNCTION public.module_release_for_me(text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.module_release_for_me(text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.module_available(_course_slug text, _module_slug text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.module_content m
    LEFT JOIN public.enrollments e ON e.user_id = auth.uid() AND e.course_slug = m.course_slug
    LEFT JOIN public.cohort_module_releases r ON r.cohort_id = e.cohort_id AND r.module_slug = m.module_slug
    WHERE m.course_slug = _course_slug AND m.module_slug = _module_slug
      AND m.published
      AND CASE
        WHEN e.cohort_id IS NOT NULL THEN r.release_at IS NOT NULL AND r.release_at <= now()
        ELSE m.release_at IS NULL OR m.release_at <= now()
      END
  )
$$;

CREATE OR REPLACE FUNCTION public.student_modules_v3()
RETURNS TABLE(course_slug text, module_slug text, title text, summary text, duration text, lesson jsonb, notes jsonb, quiz jsonb, assignment jsonb, resources jsonb, video_url text, video_urls jsonb, slides jsonb, release_at timestamp with time zone, quiz_feedback text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT
    m.course_slug, m.module_slug, m.title, m.summary, m.duration, m.lesson, m.notes,
    COALESCE((SELECT jsonb_agg(q - 'answerIndex' - 'explanation') FROM jsonb_array_elements(m.quiz) q), '[]'::jsonb),
    m.assignment, m.resources, m.video_url, m.video_urls, m.slides,
    public.module_release_for_me(m.course_slug, m.module_slug),
    m.quiz_feedback
  FROM public.module_content m
  WHERE public.module_available(m.course_slug, m.module_slug)
    AND public.has_active_enrollment(auth.uid(), m.course_slug)
$$;

CREATE OR REPLACE FUNCTION public.student_modules_v2()
RETURNS TABLE(course_slug text, module_slug text, title text, summary text, duration text, lesson jsonb, notes jsonb, quiz jsonb, assignment jsonb, resources jsonb, video_url text, slides jsonb, release_at timestamp with time zone, quiz_feedback text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT m.course_slug, m.module_slug, m.title, m.summary, m.duration, m.lesson, m.notes,
    COALESCE((SELECT jsonb_agg(q - 'answerIndex' - 'explanation') FROM jsonb_array_elements(m.quiz) q), '[]'::jsonb),
    m.assignment, m.resources, m.video_url, m.slides,
    public.module_release_for_me(m.course_slug, m.module_slug), m.quiz_feedback
  FROM public.module_content m
  WHERE public.module_available(m.course_slug, m.module_slug)
    AND public.has_active_enrollment(auth.uid(), m.course_slug)
$$;

CREATE OR REPLACE FUNCTION public.student_schedule()
RETURNS TABLE(course_slug text, module_slug text, title text, release_at timestamp with time zone)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT s.course_slug, s.module_slug, s.title, s.release_at FROM (
    SELECT m.course_slug, m.module_slug, m.title,
      public.module_release_for_me(m.course_slug, m.module_slug) AS release_at
    FROM public.module_content m
    WHERE m.published AND public.has_active_enrollment(auth.uid(), m.course_slug)
  ) s
  WHERE s.release_at IS NOT NULL AND s.release_at > now() AND s.release_at < 'infinity'::timestamptz
$$;

-- Direct reads follow the same rule as every other student path.
DROP POLICY module_content_read_published ON public.module_content;
CREATE POLICY module_content_read_published ON public.module_content FOR SELECT TO authenticated
  USING (published = true AND public.module_available(course_slug, module_slug)
    AND public.has_active_enrollment(auth.uid(), course_slug));