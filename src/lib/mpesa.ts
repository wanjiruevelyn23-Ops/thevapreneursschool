import { z } from 'zod';

export function normalizeMpesaPhone(value: string): string {
  const digits = value.replace(/[\s()+-]/g, '');
  const normalized = digits.startsWith('0') ? `254${digits.slice(1)}` : /^[17]\d{8}$/.test(digits) ? `254${digits}` : digits;
  if (!/^254[17]\d{8}$/.test(normalized)) throw new Error('Enter a valid Kenyan mobile number, e.g. 0712 345 678.');
  return normalized;
}
export function paymentFailureStatus(code: string) {
  return code === '1032' ? 'cancelled' : code === '1037' ? 'timeout' : 'failed';
}
export function mpesaRequest(shortcode: string, till: string, password: string, timestamp: string, phone: string, amount: number, reference: string, callback: string) {
  return { BusinessShortCode: shortcode, Password: password, Timestamp: timestamp, TransactionType: 'CustomerBuyGoodsOnline', Amount: amount, PartyA: phone, PartyB: till, PhoneNumber: phone, CallBackURL: callback, AccountReference: reference.slice(0, 12), TransactionDesc: 'Course fees' };
}
export const checkoutKey = z.object({ order: z.string().uuid(), token: z.string().uuid() });
export const applicationCheckout = z.object({
  applicationId: z.string().uuid(), token: z.string().uuid(), name: z.string().trim().min(1).max(100), email: z.string().trim().email().max(255), phone: z.string().trim().min(6).max(30), experience: z.string().min(1).max(200), message: z.string().trim().max(1500).default(''), course: z.string().min(1).max(120), track: z.enum(['self', 'coaching']).default('self'),
});
export const stkCallback = z.object({ Body: z.object({ stkCallback: z.object({ MerchantRequestID: z.string().min(1).max(100), CheckoutRequestID: z.string().min(1).max(100), ResultCode: z.number().int(), ResultDesc: z.string().max(1000), CallbackMetadata: z.object({ Item: z.array(z.object({ Name: z.string().max(100), Value: z.union([z.string(), z.number()]).optional() })).max(12) }).optional() }) }) });
