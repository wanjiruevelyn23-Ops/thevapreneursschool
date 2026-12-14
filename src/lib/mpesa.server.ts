import { supabaseAdmin as db } from '@/integrations/supabase/client.server';
import { normalizeMpesaPhone, paymentFailureStatus } from './mpesa';
import type { Database } from '@/integrations/supabase/types';
type Payment = Database['public']['Tables']['payments']['Row'];
type Order = Database['public']['Tables']['orders']['Row'];

export function mpesaConfig() {
  const key = process.env['MPESA_CONSUMER_KEY'];
  const secret = process.env['MPESA_CONSUMER_SECRET'];
  const passkey = process.env['MPESA_PASSKEY'];
  const shortcode = process.env['MPESA_SHORTCODE'];
  const till = process.env['MPESA_TILL'];
  if (!key || !secret || !passkey || !shortcode || !till) return null;
  return { key, secret, passkey, shortcode, till };
}
export function credentials(config: NonNullable<ReturnType<typeof mpesaConfig>>) {
  const timestamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  return { timestamp, password: btoa(`${config.shortcode}${config.passkey}${timestamp}`) };
}
export async function daraja(path: string, payload: object) {
  const config = mpesaConfig();
  if (!config) throw new Error('M-Pesa checkout is not configured yet. Contact the school before paying.');
  // Daraja requires GET with Basic auth, not the standard OAuth POST grant.
  const auth = await fetch('https://api.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials', { headers: { Authorization: `Basic ${btoa(`${config.key}:${config.secret}`)}` }, signal: AbortSignal.timeout(15000) });
  if (!auth.ok) throw new Error('M-Pesa could not connect. Please contact the school.');
  const token = await auth.json() as { access_token?: string };
  if (!token.access_token) throw new Error('M-Pesa could not connect. Please contact the school.');
  const response = await fetch(`https://api.safaricom.co.ke${path}`, { method: 'POST', headers: { Authorization: `Bearer ${token.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(20000) });
  // Do not log provider responses: they can include credentials or customer data.
  if (!response.ok) throw new Error('M-Pesa did not accept the request. Please try again later.');
  return await response.json() as Record<string, unknown>;
}
export async function ownedOrder(order: string, token: string) {
  const { data, error } = await db.from('orders').select('*').eq('id', order).eq('checkout_token', token).maybeSingle();
  if (error || !data) throw new Error('This checkout link is invalid. Please use the link created after your application.');
  return data;
}
export function publicOrder(order: Order) {
  return { id: order.id, reference: order.reference, name: order.name, email: order.email, phone: order.phone, course_slug: order.course_slug, course_title: order.course_title, track: order.track, amount_kes: order.amount_kes, status: order.status, enrollment_state: order.enrollment_state, amount_paid: order.amount_paid, mpesa_receipt: order.mpesa_receipt };
}
export async function paymentEmail(order: Order, event: string, eventId: string, student = false) {
  const key = process.env['LOVABLE_API_KEY'];
  const resend = process.env['RESEND_API_KEY'];
  if (!key || !resend) return false;
  const text = `${event}\n\n${order.course_title ?? order.course_slug}\nReference: ${order.reference}\nStudent: ${order.name}\nAmount: KES ${order.amount_kes.toLocaleString()}\n${order.mpesa_receipt ? `M-Pesa receipt: ${order.mpesa_receipt}\n` : ''}${student ? 'Sign in or create an account using the email on this order, then verify your email to access your course.\nhttps://thevapreneursschool.lovable.app/portal\nLesson and cohort opening dates still apply.' : `Student email: ${order.email}\nView Payments in the Instructor Dashboard.`}`;
  const response = await fetch('https://connector-gateway.lovable.dev/resend/emails', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'X-Connection-Api-Key': resend, 'Content-Type': 'application/json', 'Idempotency-Key': `mpesa-${eventId}-${student ? 'student' : 'school'}-${event.replace(/[^a-z]/gi, '').slice(0, 40)}` }, body: JSON.stringify({ from: process.env['APPLICATION_NOTIFY_FROM'] ?? 'The VApreneurs School <info@thevapreneursschool.com>', to: [student ? order.email : 'info@thevapreneursschool.com'], subject: `${event} — ${order.reference}`, text }) });
  return response.ok;
}
export async function confirmPayment(payment: Payment, receipt = '', amount = payment.amount) {
  const { data, error } = await db.rpc('record_payment_success', { _payment_id: payment.id, _receipt: receipt, _amount: amount });
  if (error || !data || typeof data !== 'object' || Array.isArray(data) || data['ok'] !== true) throw new Error('Payment could not be matched to this order. Contact the school.');
  const { data: order } = await db.from('orders').select('*').eq('id', payment.order_id).single();
  if (order && !order.confirmation_sent_at) {
    const results = await Promise.all([paymentEmail(order, 'Payment successful', order.id, true), paymentEmail(order, 'Payment successful – enrolment recorded', order.id)]);
    if (results.every(Boolean)) await db.from('orders').update({ confirmation_sent_at: new Date().toISOString() }).eq('id', order.id).is('confirmation_sent_at', null);
  }
}
export async function checkPayment(payment: Payment, receipt = '', amount = payment.amount) {
  if (!payment.checkout_request_id) return payment.status;
  if (payment.status === 'successful' && !receipt) return 'successful';
  const config = mpesaConfig();
  if (!config) return payment.status;
  const c = credentials(config);
  const response = await daraja('/mpesa/stkpushquery/v1/query', { BusinessShortCode: config.shortcode, Password: c.password, Timestamp: c.timestamp, CheckoutRequestID: payment.checkout_request_id });
  const code = response['ResultCode'];
  if (code === undefined || code === null) return payment.status;
  if (String(code) === '0') {
    await confirmPayment(payment, receipt, amount);
    return 'successful';
  }
  const status = paymentFailureStatus(String(code));
  const { data: changed } = await db.from('payments').update({ status, result_code: String(code), result_desc: status === 'cancelled' ? 'Payment cancelled on the phone.' : 'Payment was not completed.', updated_at: new Date().toISOString() }).eq('id', payment.id).neq('status', 'successful').select('id');
  if (changed?.length) {
    const { data: order } = await db.from('orders').select('*').eq('id', payment.order_id).single();
    if (order) await paymentEmail(order, 'Payment not completed', payment.id);
  }
  return status;
}
export function callbackMatches(payment: Payment, merchant: string, phone: unknown, amount: unknown) {
  if (merchant !== payment.merchant_request_id || Number(amount) !== payment.amount) return false;
  try { return normalizeMpesaPhone(String(phone)) === payment.phone; } catch { return false; }
}
