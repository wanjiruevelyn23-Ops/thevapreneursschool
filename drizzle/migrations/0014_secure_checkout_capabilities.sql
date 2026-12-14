ALTER TABLE public.orders ADD COLUMN checkout_token uuid NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX orders_checkout_token_idx ON public.orders(checkout_token);

CREATE OR REPLACE FUNCTION public.create_application_checkout(_application_id uuid, _token uuid, _details jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _existing uuid; _order uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(_application_id::text, 0));
  IF EXISTS(SELECT 1 FROM public.applications WHERE id = _application_id) THEN
    SELECT id INTO _existing FROM public.orders WHERE application_id = _application_id AND checkout_token = _token;
    IF _existing IS NULL THEN RAISE EXCEPTION 'Application already submitted'; END IF;
    RETURN _existing;
  END IF;
  INSERT INTO public.applications(id,name,email,phone,experience,message,course_slug,course_title,track)
  VALUES(_application_id,_details->>'name',lower(_details->>'email'),_details->>'phone',_details->>'experience',_details->>'message',_details->>'course_slug',_details->>'course_title',_details->>'track');
  UPDATE public.orders SET checkout_token = _token WHERE application_id = _application_id RETURNING id INTO _order;
  RETURN _order;
END $$;
REVOKE EXECUTE ON FUNCTION public.create_application_checkout(uuid,uuid,jsonb) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.create_application_checkout(uuid,uuid,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.record_payment_success(_payment_id uuid, _receipt text, _amount integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.payments; o public.orders; _first boolean := false; _state text;
BEGIN
  SELECT * INTO p FROM public.payments WHERE id = _payment_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false); END IF;
  SELECT * INTO o FROM public.orders WHERE id = p.order_id FOR UPDATE;
  IF _amount IS NULL OR _amount <> p.amount OR _amount <> o.amount_kes THEN
    RETURN jsonb_build_object('ok',false,'reason','amount_mismatch');
  END IF;
  IF p.checkout_request_id IS NULL THEN RETURN jsonb_build_object('ok',false,'reason','not_initiated'); END IF;
  UPDATE public.payments SET status='successful',mpesa_receipt=COALESCE(mpesa_receipt,NULLIF(_receipt,'')),amount_paid=_amount,result_code='0',result_desc='Payment received',updated_at=now() WHERE id=p.id;
  IF o.status <> 'paid' THEN
    _first := true;
    UPDATE public.orders SET status='paid',paid_at=now(),mpesa_receipt=NULLIF(_receipt,''),amount_paid=_amount,updated_at=now() WHERE id=o.id;
  ELSE
    UPDATE public.orders SET mpesa_receipt=COALESCE(mpesa_receipt,NULLIF(_receipt,'')),updated_at=now() WHERE id=o.id;
  END IF;
  _state := public.fulfil_order(o.id);
  RETURN jsonb_build_object('ok',true,'first_time',_first,'order_id',o.id,'enrollment_state',_state);
END $$;
REVOKE EXECUTE ON FUNCTION public.record_payment_success(uuid,text,integer) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_payment_success(uuid,text,integer) TO service_role;