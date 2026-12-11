CREATE TABLE public.course_prices (
  course_slug text NOT NULL,
  track text NOT NULL DEFAULT 'self' CHECK (track IN ('self','coaching')),
  amount_kes integer NOT NULL CHECK (amount_kes > 0),
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (course_slug, track)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.course_prices TO authenticated;
GRANT ALL ON public.course_prices TO service_role;
ALTER TABLE public.course_prices ENABLE ROW LEVEL SECURITY;
CREATE POLICY course_prices_admin_all ON public.course_prices FOR ALL TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')))
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));

INSERT INTO public.course_prices (course_slug, track, amount_kes) VALUES
  ('social-media-management','self',6499),
  ('admin-virtual-assistance','self',3499),
  ('project-management','self',6499),
  ('ai-and-automation','self',6499),
  ('imposter-syndrome','self',2999),
  ('finance-management','self',2999),
  ('accelerator','self',3999);

CREATE SEQUENCE public.order_reference_seq START 1001;

CREATE TABLE public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE DEFAULT ('VAP' || lpad(nextval('public.order_reference_seq')::text, 5, '0')),
  application_id uuid UNIQUE REFERENCES public.applications(id) ON DELETE SET NULL,
  user_id uuid,
  name text NOT NULL,
  email text NOT NULL,
  phone text,
  course_slug text NOT NULL,
  course_title text,
  track text,
  amount_kes integer NOT NULL CHECK (amount_kes > 0),
  status text NOT NULL DEFAULT 'pending_payment' CHECK (status IN ('pending_payment','paid')),
  enrollment_state text NOT NULL DEFAULT 'not_enrolled' CHECK (enrollment_state IN ('not_enrolled','awaiting_account','enrolled')),
  amount_paid integer,
  mpesa_receipt text,
  paid_at timestamptz,
  confirmation_sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX orders_user_id_idx ON public.orders (user_id);
CREATE INDEX orders_email_idx ON public.orders (lower(email));
CREATE INDEX orders_created_idx ON public.orders (created_at DESC);
GRANT SELECT ON public.orders TO authenticated;
GRANT ALL ON public.orders TO service_role;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY orders_read ON public.orders FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'admin')));

CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  callback_token uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  phone text NOT NULL,
  amount integer NOT NULL CHECK (amount > 0),
  status text NOT NULL DEFAULT 'initiating' CHECK (status IN ('initiating','pending','successful','failed','cancelled','timeout')),
  merchant_request_id text,
  checkout_request_id text UNIQUE,
  mpesa_receipt text UNIQUE,
  amount_paid integer,
  result_code text,
  result_desc text,
  last_checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payments_order_idx ON public.payments (order_id, created_at DESC);
CREATE UNIQUE INDEX payments_one_open_per_order ON public.payments (order_id) WHERE status IN ('initiating','pending');
GRANT SELECT ON public.payments TO authenticated;
GRANT ALL ON public.payments TO service_role;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
CREATE POLICY payments_admin_read ON public.payments FOR SELECT TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')));

-- One order per submitted enrolment form, priced on the server.
CREATE OR REPLACE FUNCTION public.create_order_for_application()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _amount integer;
BEGIN
  IF NEW.course_slug IS NULL THEN RETURN NEW; END IF;
  SELECT cp.amount_kes INTO _amount FROM public.course_prices cp
  WHERE cp.course_slug = NEW.course_slug AND cp.active
    AND cp.track = CASE WHEN NEW.track = 'coaching' THEN 'coaching' ELSE 'self' END;
  IF _amount IS NULL THEN RETURN NEW; END IF;
  INSERT INTO public.orders (application_id, name, email, phone, course_slug, course_title, track, amount_kes)
  VALUES (NEW.id, NEW.name, NEW.email, NEW.phone, NEW.course_slug, NEW.course_title, NEW.track, _amount);
  RETURN NEW;
END $$;
CREATE TRIGGER applications_create_order AFTER INSERT ON public.applications
  FOR EACH ROW EXECUTE FUNCTION public.create_order_for_application();

-- Let verified-payment fulfilment approve an account; nothing else changes.
CREATE OR REPLACE FUNCTION public.protect_profile_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF current_setting('app.payment_fulfilment', true) = '1' THEN
    NEW.updated_at := now();
    RETURN NEW;
  END IF;
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.account_status := 'pending_approval'; NEW.approved_at := NULL; NEW.approved_by := NULL;
    ELSE
      NEW.email := OLD.email; NEW.account_status := OLD.account_status;
      NEW.approved_at := OLD.approved_at; NEW.approved_by := OLD.approved_by;
    END IF;
  ELSIF auth.uid() IS NOT NULL AND TG_OP = 'UPDATE' AND NEW.account_status IS DISTINCT FROM OLD.account_status THEN
    NEW.approved_by := auth.uid();
    IF NEW.account_status = 'approved' THEN NEW.approved_at := now(); END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END; $$;

-- Enrol the payer of a paid order on the exact course bought. Safe to run repeatedly.
CREATE OR REPLACE FUNCTION public.fulfil_order(_order_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE o public.orders; _uid uuid;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND OR o.status <> 'paid' THEN RETURN 'not_paid'; END IF;
  _uid := o.user_id;
  IF _uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = _uid) THEN _uid := NULL; END IF;
  IF _uid IS NULL THEN
    SELECT u.id INTO _uid FROM auth.users u WHERE lower(u.email) = lower(o.email) ORDER BY u.created_at LIMIT 1;
  END IF;
  IF _uid IS NULL THEN
    UPDATE public.orders SET enrollment_state = 'awaiting_account', updated_at = now() WHERE id = o.id;
    RETURN 'awaiting_account';
  END IF;
  PERFORM set_config('app.payment_fulfilment', '1', true);
  UPDATE public.profiles SET account_status = 'approved', approved_at = now()
    WHERE id = _uid AND account_status = 'pending_approval';
  PERFORM set_config('app.payment_fulfilment', '', true);
  INSERT INTO public.enrollments (user_id, course_slug, track, enrollment_status, payment_status, application_id)
  VALUES (_uid, o.course_slug, CASE WHEN o.track = 'coaching' THEN 'coaching' ELSE 'self' END, 'active', 'paid', o.application_id)
  ON CONFLICT (user_id, course_slug) DO UPDATE SET
    payment_status = 'paid',
    enrollment_status = CASE WHEN public.enrollments.enrollment_status IN ('completed','suspended')
      THEN public.enrollments.enrollment_status ELSE 'active' END,
    application_id = COALESCE(public.enrollments.application_id, EXCLUDED.application_id);
  UPDATE public.orders SET user_id = _uid, enrollment_state = 'enrolled', updated_at = now() WHERE id = o.id;
  RETURN 'enrolled';
END $$;
REVOKE EXECUTE ON FUNCTION public.fulfil_order(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fulfil_order(uuid) TO service_role;

-- Record a payment Safaricom confirmed. The order is paid and fulfilled once only.
CREATE OR REPLACE FUNCTION public.record_payment_success(_payment_id uuid, _receipt text, _amount integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.payments; o public.orders; _first boolean := false; _state text;
BEGIN
  SELECT * INTO p FROM public.payments WHERE id = _payment_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false); END IF;
  SELECT * INTO o FROM public.orders WHERE id = p.order_id FOR UPDATE;
  UPDATE public.payments SET status = 'successful',
    mpesa_receipt = COALESCE(mpesa_receipt, _receipt),
    amount_paid = COALESCE(_amount, amount_paid, amount),
    result_code = '0', result_desc = 'Payment received', updated_at = now()
  WHERE id = p.id;
  IF o.status <> 'paid' THEN
    _first := true;
    UPDATE public.orders SET status = 'paid', paid_at = now(), mpesa_receipt = _receipt,
      amount_paid = COALESCE(_amount, p.amount), updated_at = now() WHERE id = o.id;
  ELSE
    UPDATE public.orders SET mpesa_receipt = COALESCE(mpesa_receipt, _receipt), updated_at = now() WHERE id = o.id;
  END IF;
  _state := public.fulfil_order(o.id);
  RETURN jsonb_build_object('ok', true, 'first_time', _first, 'order_id', o.id, 'enrollment_state', _state);
END $$;
REVOKE EXECUTE ON FUNCTION public.record_payment_success(uuid, text, integer) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_payment_success(uuid, text, integer) TO service_role;

-- A student who paid before creating an account gets the course once their email is verified.
CREATE OR REPLACE FUNCTION public.claim_paid_orders()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _uid uuid := auth.uid(); _email text; r record; _n integer := 0;
BEGIN
  IF _uid IS NULL THEN RETURN 0; END IF;
  SELECT u.email INTO _email FROM auth.users u WHERE u.id = _uid AND u.email_confirmed_at IS NOT NULL;
  IF _email IS NULL THEN RETURN 0; END IF;
  FOR r IN SELECT id FROM public.orders
    WHERE status = 'paid' AND enrollment_state <> 'enrolled'
      AND (user_id = _uid OR (user_id IS NULL AND lower(email) = lower(_email)))
  LOOP
    UPDATE public.orders SET user_id = _uid WHERE id = r.id;
    PERFORM public.fulfil_order(r.id);
    _n := _n + 1;
  END LOOP;
  RETURN _n;
END $$;
REVOKE EXECUTE ON FUNCTION public.claim_paid_orders() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.claim_paid_orders() TO authenticated, service_role;