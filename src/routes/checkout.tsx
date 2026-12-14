import { createFileRoute, Link } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { queryOptions, useSuspenseQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { z } from 'zod';
import { CheckCircle2, ShieldCheck, Smartphone, RefreshCw, ArrowRight } from 'lucide-react';
import { getCheckout, initiateMpesa, refreshMpesa } from '@/lib/checkout.functions';
import { getCourse, ACCELERATOR } from '@/content/courses';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Eyebrow } from '@/components/brand/Section';

const checkoutOptions = (order?: string, token?: string) => queryOptions({
  queryKey: ['checkout', order, token],
  queryFn: () => order && token ? getCheckout({ data: { order, token } }) : null,
  staleTime: 0,
});
const title = 'M-Pesa Checkout | The VApreneurs School';
const description = 'Review your course order and complete payment securely with M-Pesa.';
export const Route = createFileRoute('/checkout')({
  validateSearch: z.object({ order: z.string().optional(), token: z.string().optional() }),
  loaderDeps: ({ search }) => ({ order: search.order, token: search.token }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(checkoutOptions(deps.order, deps.token)),
  head: () => ({ meta: [{ title }, { name: 'description', content: description }, { property: 'og:title', content: title }, { property: 'og:description', content: description }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' }, { name: 'robots', content: 'noindex, nofollow' }, { name: 'referrer', content: 'no-referrer' }] }),
  errorComponent: () => <section className="mx-auto max-w-xl px-5 py-16"><h1 className="text-3xl text-primary">Checkout unavailable</h1><p className="mt-4 text-muted-foreground">Please use your original checkout link. If the problem continues, contact the school before paying.</p><Button asChild className="mt-6"><Link to="/contact">Contact the school</Link></Button></section>,
  notFoundComponent: () => <p className="p-10">Checkout not found.</p>,
  component: CheckoutPage,
});
function CheckoutPage() {
  const search = Route.useSearch();
  const { data } = useSuspenseQuery(checkoutOptions(search.order, search.token));
  if (!data) return <section className="mx-auto max-w-xl px-5 py-16"><Eyebrow>Course checkout</Eyebrow><h1 className="mt-3 text-3xl text-primary">Choose your course first</h1><p className="mt-4 text-muted-foreground">Complete your course application to receive a private checkout link.</p><Button asChild variant="brand" className="mt-6"><Link to="/courses">Browse courses <ArrowRight className="ml-2 h-4 w-4" /></Link></Button></section>;
  return <OrderCheckout data={data} token={search.token ?? ''} />;
}
function OrderCheckout({ data, token }: { data: NonNullable<Awaited<ReturnType<typeof getCheckout>>>; token: string }) {
  const { order, payment, ready } = data;
  const [phone, setPhone] = useState(payment?.phone ?? order.phone ?? '');
  const [message, setMessage] = useState('');
  const queryClient = useQueryClient();
  const initiate = useServerFn(initiateMpesa);
  const refresh = useServerFn(refreshMpesa);
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['checkout', order.id, token] });
  const pay = useMutation({ mutationFn: () => initiate({ data: { order: order.id, token, phone } }), onSuccess: async result => { setMessage(result.message); await invalidate(); }, onError: error => setMessage(error instanceof Error ? error.message : 'Payment request failed. Please try again later.') });
  const check = useMutation({ mutationFn: () => refresh({ data: { order: order.id, token } }), onSuccess: invalidate, onError: () => setMessage('We could not check payment. Please try again later.') });
  const course = getCourse(order.course_slug);
  const paid = order.status === 'paid';
  const pending = payment?.status === 'pending' || payment?.status === 'initiating';
  const failed = payment && ['failed', 'cancelled', 'timeout'].includes(payment.status);
  const inclusions = order.course_slug === ACCELERATOR.slug ? ['Ten pillars over ten days', 'Lessons, notes, quizzes and practical assignments', 'Course resources and cohort learning'] : course?.outcomes.slice(0, 3) ?? [];
  return <>
    <header className="bg-gradient-navy text-primary-foreground"><div className="mx-auto max-w-5xl px-5 py-10"><Eyebrow className="text-accent">The VApreneurs School</Eyebrow><h1 className="mt-3 text-3xl sm:text-4xl">{paid ? 'Payment received' : 'Complete your enrolment'}</h1><p className="mt-3 flex items-center gap-2 text-sm"><ShieldCheck className="h-4 w-4 text-accent" />M-Pesa · Buy Goods</p></div></header>
    <section className="mx-auto grid max-w-5xl gap-10 px-5 py-10 lg:grid-cols-2">
      <div className="min-w-0"><Eyebrow>Your order · {order.reference}</Eyebrow><h2 className="mt-3 text-2xl text-primary">{order.course_title}</h2><p className="mt-2 text-sm text-muted-foreground">{order.track === 'coaching' ? 'With coaching' : order.track === 'cohort' ? 'Cohort course' : 'Self-taught'}</p><dl className="mt-6 space-y-3 border-y border-border py-5 text-sm"><div><dt className="text-muted-foreground">Student</dt><dd>{order.name}</dd></div><div><dt className="text-muted-foreground">Email</dt><dd className="break-all">{order.email}</dd></div>{order.phone && <div><dt className="text-muted-foreground">Phone</dt><dd>{order.phone}</dd></div>}</dl><ul className="mt-5 space-y-2 text-sm">{inclusions.map(item => <li key={item} className="flex gap-2"><CheckCircle2 className="h-4 w-4 shrink-0 text-accent" />{item}</li>)}</ul><div className="mt-6 flex items-center justify-between border-t border-border pt-5"><span>Total payable</span><strong className="text-2xl text-primary">KES {order.amount_kes.toLocaleString()}</strong></div></div>
      <div className="min-w-0">
        {paid ? <div className="space-y-5"><CheckCircle2 className="h-12 w-12 text-accent" /><h2 className="text-2xl text-primary">Thank you, {order.name.split(' ')[0]}.</h2><p>We have received KES {(order.amount_paid ?? order.amount_kes).toLocaleString()}. {order.mpesa_receipt ? `M-Pesa receipt: ${order.mpesa_receipt}.` : 'Your M-Pesa receipt will appear after confirmation arrives.'}</p><p className="text-sm text-muted-foreground">{order.enrollment_state === 'awaiting_account' ? `Create an account with ${order.email}, then verify your email to claim this course.` : 'Sign in with the email on this order to access your course. Email verification and lesson opening dates still apply.'}</p><Button asChild variant="brand"><Link to="/portal">Go to student portal <ArrowRight className="ml-2 h-4 w-4" /></Link></Button></div> : <form className="space-y-5" onSubmit={event => { event.preventDefault(); pay.mutate(); }}><h2 className="flex items-center gap-2 text-2xl text-primary"><Smartphone className="h-6 w-6 text-accent" />Pay with M-Pesa</h2><p className="text-sm text-muted-foreground">Till number <strong className="text-foreground">1777518</strong></p>{!ready && <p role="status" className="rounded-md border border-border bg-muted p-4 text-sm">M-Pesa checkout is being connected. Your order is saved; please contact the school before paying.</p>}<div className="space-y-2"><Label htmlFor="mpesa-phone">M-Pesa phone number</Label><Input id="mpesa-phone" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={event => setPhone(event.target.value)} placeholder="0712 345 678" maxLength={30} disabled={pending || pay.isPending} /><p className="text-xs text-muted-foreground">You can use a different number from your application.</p></div>{pending && <p role="status" className="rounded-md border border-border bg-accent/10 p-4 text-sm">Payment pending. Check your phone and enter your M-Pesa PIN. Do not send another payment while this request is being checked.</p>}{failed && <p role="alert" className="text-sm text-destructive">{payment.result_desc ?? 'Payment was not completed. You can try again.'}</p>}{message && <p role="status" className="text-sm">{message}</p>}<div className="flex flex-wrap gap-3"><Button type="submit" variant="brand" disabled={!ready || pending || pay.isPending}>{pay.isPending ? 'Sending request…' : failed ? 'Try M-Pesa again' : `Pay KES ${order.amount_kes.toLocaleString()}`}<Smartphone className="ml-2 h-4 w-4" /></Button>{payment && <Button type="button" variant="outline" onClick={() => check.mutate()} disabled={check.isPending}><RefreshCw className={`mr-2 h-4 w-4 ${check.isPending ? 'animate-spin' : ''}`} />Check payment status</Button>}</div><p className="text-xs text-muted-foreground">Never enter your M-Pesa PIN on this website. Course access opens only after Safaricom confirms payment.</p></form>}
        <div className="mt-8 border-t border-border pt-5"><Link to="/contact" className="text-sm text-primary underline">Need help? Contact the school</Link></div>
      </div>
    </section>
  </>;
}
