CREATE OR REPLACE FUNCTION public.module_available(_course_slug text, _module_slug text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.module_content m
    WHERE m.course_slug = _course_slug AND m.module_slug = _module_slug
      AND m.published AND (m.release_at IS NULL OR m.release_at <= now())
  )
$function$;