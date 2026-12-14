import { createServerFn } from '@tanstack/react-start';
import { setResponseHeader } from '@tanstack/react-start/server';
import { z } from 'zod';
import { ACCELERATOR, getCourse } from '@/content/courses';
import { applicationCheckout, checkoutKey, normalizeMpesaPhone, mpesaRequest } from './mpesa';

export const submitApplicationCheckout = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => applicationCheckout.parse(input))
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'no-store');
    const course = getCourse(data.course);
    if (!course && data.course !== ACCELERATOR.slug) throw new Error('Choose an existing course.');
    const title = data.course === ACCELERATOR.slug ? `${ACCELERATOR.title} — ${ACCELERATOR.cohort}` : course?.title ?? '';
    const { supabaseAdmin: db } = await import('@/integrations/supabase/client.server');
    const { data: orderId, error } = await db.rpc('create_application_checkout', { _application_id: data.applicationId, _token: data.token, _details: { name: data.name, email: data.email, phone: data.phone, experience: data.experience, message: data.message, course_slug: data.course, course_title: title, track: data.course === ACCELERATOR.slug ? 'cohort' : data.track } });
    if (error) throw new Error('We could not save this application. Please try again.');
    if (orderId) {
      const { ownedOrder, paymentEmail } = await import('./mpesa.server');
      const order = await ownedOrder(orderId, data.token);
      await paymentEmail(order, 'Application received – payment pending', order.id).catch(() => false);
    }
    return { order: orderId, token: data.token };
  });
export const getCheckout = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => checkoutKey.parse(input))
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'no-store');
    const { ownedOrder, publicOrder, mpesaConfig } = await import('./mpesa.server');
    const order = await ownedOrder(data.order, data.token);
    const { supabaseAdmin: db } = await import('@/integrations/supabase/client.server');
    const { data: payment } = await db.from('payments').select('id,status,phone,result_desc,created_at').eq('order_id', order.id).order('created_at', { ascending: false }).limit(1).maybeSingle();
    return { order: publicOrder(order), payment, ready: Boolean(mpesaConfig()) };
  });
export const initiateMpesa = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => checkoutKey.extend({ phone: z.string().min(6).max(30) }).parse(input))
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'no-store');
    const { ownedOrder, mpesaConfig, credentials, daraja, paymentEmail } = await import('./mpesa.server');
    const order = await ownedOrder(data.order, data.token);
    if (order.status === 'paid') return { message: 'Payment already received.' };
    const config = mpesaConfig();
    if (!config) return { message: 'M-Pesa is not ready yet. Contact the school before paying.' };
    const phone = normalizeMpesaPhone(data.phone);
    const { supabaseAdmin: db } = await import('@/integrations/supabase/client.server');
    const { data: existing } = await db.from('payments').select('id').eq('order_id', order.id).in('status', ['initiating', 'pending']).limit(1).maybeSingle();
    if (existing) return { message: 'A request is already pending. Check its status before trying again.' };
    const { data: payment, error } = await db.from('payments').insert({ order_id: order.id, phone, amount: order.amount_kes }).select('*').single();
    if (error || !payment) return { message: 'A payment is already being checked. Refresh its status.' };
    try {
      const c = credentials(config);
      const callback = `https://thevapreneursschool.lovable.app/api/public/mpesa/callback?token=${payment.callback_token}`;
      const response = await daraja('/mpesa/stkpush/v1/processrequest', mpesaRequest(config.shortcode, config.till, c.password, c.timestamp, phone, order.amount_kes, order.reference, callback));
      if (String(response['ResponseCode']) !== '0' || typeof response['CheckoutRequestID'] !== 'string' || typeof response['MerchantRequestID'] !== 'string') {
        await db.from('payments').update({ status: 'failed', result_desc: 'M-Pesa did not accept the request.' }).eq('id', payment.id);
        return { message: 'M-Pesa did not accept the request. Please try again later.' };
      }
      await db.from('payments').update({ status: 'pending', checkout_request_id: response['CheckoutRequestID'], merchant_request_id: response['MerchantRequestID'] }).eq('id', payment.id);
      await paymentEmail(order, 'Payment initiated', payment.id).catch(() => false);
      return { message: 'Check your phone and enter your M-Pesa PIN to complete payment.' };
    } catch {
      // Network uncertainty must not permit another prompt until reconciled.
      await db.from('payments').update({ status: 'pending', result_desc: 'The request could not be confirmed. Contact the school before retrying.' }).eq('id', payment.id);
      return { message: 'We could not confirm the request. Contact the school before retrying to avoid a duplicate payment.' };
    }
  });
export const refreshMpesa = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => checkoutKey.parse(input))
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'no-store');
    const { ownedOrder, checkPayment } = await import('./mpesa.server');
    const order = await ownedOrder(data.order, data.token);
    const { supabaseAdmin: db } = await import('@/integrations/supabase/client.server');
    const { data: payment } = await db.from('payments').select('*').eq('order_id', order.id).order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (!payment || order.status === 'paid') return { checked: true };
    if (payment.last_checked_at && Date.now() - new Date(payment.last_checked_at).getTime() < 10000) return { checked: false };
    await db.from('payments').update({ last_checked_at: new Date().toISOString() }).eq('id', payment.id);
    await checkPayment(payment).catch(() => undefined);
    return { checked: true };
  });
