import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { stkCallback } from '@/lib/mpesa';

export const Route = createFileRoute('/api/public/mpesa/callback')({
  server: { handlers: { POST: async ({ request }) => {
    const token = z.string().uuid().safeParse(new URL(request.url).searchParams.get('token'));
    if (!token.success) return new Response('Invalid callback', { status: 403 });
    const raw = await request.text();
    if (raw.length > 12000) return new Response('Too large', { status: 413 });
    let parsed;
    try { parsed = stkCallback.safeParse(JSON.parse(raw)); } catch { return new Response('Invalid callback', { status: 400 }); }
    if (!parsed.success) return new Response('Invalid callback', { status: 400 });
    const cb = parsed.data.Body.stkCallback;
    const { supabaseAdmin: db } = await import('@/integrations/supabase/client.server');
    const { data: payment } = await db.from('payments').select('*').eq('callback_token', token.data).eq('checkout_request_id', cb.CheckoutRequestID).eq('merchant_request_id', cb.MerchantRequestID).maybeSingle();
    if (!payment) return new Response('Invalid callback', { status: 403 });
    const { checkPayment, callbackMatches } = await import('@/lib/mpesa.server');
    const items = cb.CallbackMetadata?.Item ?? [];
    const value = (name: string) => items.find(item => item.Name === name)?.Value;
    if (cb.ResultCode === 0 && !callbackMatches(payment, cb.MerchantRequestID, value('PhoneNumber'), value('Amount'))) return new Response('Invalid payment', { status: 400 });
    const receipt = value('MpesaReceiptNumber');
    if (cb.ResultCode === 0 && (typeof receipt !== 'string' || !/^[A-Z0-9]{8,20}$/.test(receipt))) return new Response('Invalid payment', { status: 400 });
    // A callback is never sufficient on its own: query Safaricom independently.
    try { await checkPayment(payment, typeof receipt === 'string' ? receipt : '', cb.ResultCode === 0 ? Number(value('Amount')) : payment.amount); }
    catch { return new Response('Please retry', { status: 503 }); }
    return Response.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  } } },
});
