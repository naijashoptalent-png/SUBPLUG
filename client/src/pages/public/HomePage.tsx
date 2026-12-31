import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import type { CSSProperties } from 'react';
import { ArrowRight, ArrowUpRight, Plus, RotateCcw, ScanSearch, ReceiptText, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { usePublicSettings } from '@/hooks/usePublicSettings';
import { useNetworks } from '@/hooks/useCatalogue';
import { buttonStyles } from '@/components/ui/Button';
import { BrandMark } from '@/components/ui/BrandMark';
import { ServiceIcon } from '@/components/ui/ServiceIcon';
import type { ServiceType } from '@/types';

/** Each network's own colour, so the strip reads like the stickers on a kiosk. */
const NETWORK_COLOURS: Record<string, string> = {
  MTN: '#ffcc00',
  AIRTEL: '#e40000',
  GLO: '#43b02a',
  '9MOBILE': '#006e52',
  ETISALAT: '#006e52',
};

const services: Array<{ key: ServiceType; path: string; title: string; copy: string; tags: string[] }> = [
  {
    key: 'AIRTIME',
    path: 'airtime',
    title: 'Airtime',
    copy: 'Recharge any MTN, Airtel, Glo or 9mobile line, yours or your mum’s. You see the discounted price before you pay.',
    tags: ['All four networks', 'Discount shown upfront'],
  },
  {
    key: 'DATA',
    path: 'data',
    title: 'Data bundles',
    copy: 'Daily, weekly and monthly plans, with prices kept in step with the networks so what you see is what you pay.',
    tags: ['Daily to monthly plans', 'Clear validity'],
  },
  {
    key: 'ELECTRICITY',
    path: 'electricity',
    title: 'Electricity',
    copy: 'Buy prepaid tokens or settle a postpaid bill. We confirm the meter owner’s name before taking a kobo.',
    tags: ['Prepaid & postpaid', 'Token on your receipt'],
  },
  {
    key: 'CABLE',
    path: 'cable',
    title: 'Cable TV',
    copy: 'Renew DStv, GOtv or StarTimes before the match starts. The smartcard name shows up first, so you never pay the wrong box.',
    tags: ['DStv · GOtv · StarTimes', 'Name check first'],
  },
];

const steps = [
  { title: 'Create an account', copy: 'Sign up with your email and phone number. It’s free and takes about a minute.' },
  { title: 'Top it up', copy: 'Pay in by card or bank transfer. Your balance updates once the payment is confirmed.' },
  { title: 'Pay for anything', copy: 'Pick airtime, data, light or TV, check the details, and tap pay. Receipt included.' },
];

const promises = [
  {
    icon: RotateCcw,
    title: 'Failed? Your money comes back.',
    copy: 'If a network or biller says a purchase failed, the amount goes straight back into your wallet. No forms, no chasing.',
  },
  {
    icon: ScanSearch,
    title: 'We check before we charge.',
    copy: 'Meter numbers and smartcards are verified first, and you see the customer name before you confirm.',
  },
  {
    icon: ReceiptText,
    title: 'A receipt for every naira.',
    copy: 'Every top-up and payment sits in your history with a reference number you can quote to support.',
  },
  {
    icon: ShieldCheck,
    title: 'Locked down like a bank app.',
    copy: 'Turn on two-step login so only you can get in, even if someone learns your password.',
  },
];

const questions = [
  {
    q: 'How quickly does my wallet get funded?',
    a: 'Card and transfer payments show up as soon as the payment provider confirms them, usually in moments. Manual bank transfers are checked by our team before your balance is credited.',
  },
  {
    q: 'What if my airtime or data doesn’t arrive?',
    a: 'If the network reports a failure, the money is returned to your wallet automatically. If the result is unclear, we hold the order for review rather than guess, and you can follow its status in your history.',
  },
  {
    q: 'Can I buy for someone else?',
    a: 'Yes. Enter any Nigerian number, meter or smartcard. Many people use SubPlug to keep their family’s lines and light running.',
  },
  {
    q: 'I sell airtime and data. Can I use SubPlug for my business?',
    a: 'Yes. Apply to become a SubPlug agent from your dashboard. Approved agents buy at reseller prices and can send to many numbers at once.',
  },
];

export function HomePage() {
  const { isAuthenticated, user } = useAuth();
  const { settings } = usePublicSettings();
  const { data: networkData } = useNetworks();

  const networks = networkData?.length
    ? networkData
    : [
        { code: 'MTN', name: 'MTN' },
        { code: 'AIRTEL', name: 'Airtel' },
        { code: 'GLO', name: 'Glo' },
        { code: '9MOBILE', name: '9mobile' },
      ];
  const dashboardHref = user?.role === 'CUSTOMER' ? '/dashboard' : '/admin';
  const startHref = isAuthenticated ? dashboardHref : '/register';
  const startLabel = isAuthenticated ? 'Go to my wallet' : 'Create an account';

  return (
    <>
      <Helmet>
        <title>SubPlug: airtime, data, electricity & cable TV from one wallet</title>
        <meta
          name="description"
          content="Recharge any network, buy data, pay electricity and renew DStv, GOtv or StarTimes from one SubPlug wallet. Automatic refunds if anything fails, and a receipt every time."
        />
      </Helmet>

      {/* ── Hero ─────────────────────────────────────────────── */}
      <section className="container-page grid items-center gap-14 pb-16 pt-10 sm:pt-16 lg:grid-cols-[1.12fr_0.88fr] lg:gap-10 lg:pb-24 lg:pt-20">
        <div>
          <p className="section-eyebrow animate-fade-up">Airtime · Data · Electricity · Cable TV</p>
          <h1
            className="mt-6 animate-fade-up text-[3.4rem] font-semibold leading-[0.9] tracking-[-0.05em] sm:text-[5.2rem] lg:text-[6.1rem]"
            style={{ animationDelay: '60ms' }}
          >
            Top up life,
            <br />
            <span className="relative inline-block">
              simply.
              <svg
                className="absolute -bottom-[0.12em] left-0 h-[0.26em] w-full overflow-visible text-volt-deep"
                viewBox="0 0 300 24"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path
                  d="M4 16 C 46 5, 82 6, 118 13 S 186 22, 226 12 S 280 5, 296 10"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="7"
                  strokeLinecap="round"
                  pathLength={1}
                  strokeDasharray="1"
                  className="animate-draw"
                />
              </svg>
            </span>
          </h1>
          <p className="mt-8 max-w-[34rem] animate-fade-up text-lg leading-relaxed text-muted sm:text-xl" style={{ animationDelay: '120ms' }}>
            Recharge any network, buy data, pay your light bill and renew DStv, all from one wallet. Fund it once, pay in
            a few taps, and get a receipt every single time.
          </p>
          <div className="mt-9 flex animate-fade-up flex-wrap items-center gap-x-6 gap-y-4" style={{ animationDelay: '180ms' }}>
            <Link to={startHref} className={buttonStyles('primary', 'lg')}>
              {startLabel}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link to="/how-it-works" className="group inline-flex items-center gap-1.5 text-[15px] font-semibold text-ink">
              <span className="underline decoration-line decoration-2 underline-offset-[6px] transition group-hover:decoration-volt-deep">
                See how it works
              </span>
            </Link>
          </div>
          <ul className="mt-10 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted">
            {['Refund if it fails', 'Receipts for everything', 'Two-step login'].map((item) => (
              <li key={item} className="flex items-center gap-2">
                <span className="grid h-4 w-4 place-items-center rounded-full bg-volt text-[#17200f]" aria-hidden="true">
                  <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <path d="M2.5 6.2 5 8.5l4.5-5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
                {item}
              </li>
            ))}
          </ul>
        </div>

        <ReceiptStack />
      </section>

      {/* ── Networks ─────────────────────────────────────────── */}
      <section className="border-y border-line bg-raised/60">
        <div className="container-page flex flex-wrap items-center gap-x-6 gap-y-4 py-6">
          <p className="kicker">Works with</p>
          <ul className="flex flex-wrap items-center gap-2">
            {networks.map((network) => (
              <li
                key={network.code}
                className="inline-flex items-center gap-2 rounded-full border border-line bg-raised py-1.5 pl-2 pr-3.5 text-sm font-semibold"
              >
                <span
                  className="h-3.5 w-3.5 rounded-full ring-1 ring-inset ring-black/10"
                  style={{ background: NETWORK_COLOURS[network.code.toUpperCase()] ?? 'rgb(var(--subtle))' }}
                  aria-hidden="true"
                />
                {network.name}
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted sm:ml-auto">
            Plus DStv, GOtv, StarTimes and the electricity companies.
          </p>
        </div>
      </section>

      {/* ── Services ─────────────────────────────────────────── */}
      <section className="container-page py-20 sm:py-28">
        <div className="grid gap-6 lg:grid-cols-[1fr_1fr] lg:items-end">
          <div>
            <p className="section-eyebrow">What you can pay for</p>
            <h2 className="mt-5 text-[2.6rem] font-semibold leading-[0.95] tracking-[-0.04em] sm:text-[3.6rem]">
              Four everyday bills. <span className="mark">One</span> wallet.
            </h2>
          </div>
          <p className="max-w-md text-[17px] leading-relaxed text-muted lg:justify-self-end">
            No more saving your card on five different apps, or walking to the kiosk when the data runs out at night.
          </p>
        </div>

        <ol className="mt-14 border-t border-ink/80">
          {services.map((service, index) => (
            <li key={service.key}>
              <Link
                to={isAuthenticated ? `/dashboard/${service.path}` : '/register'}
                className="group grid grid-cols-[auto_1fr_auto] items-start gap-x-4 gap-y-3 border-b border-dashed border-line py-7 transition-colors hover:bg-raised/70 sm:grid-cols-[3.5rem_auto_minmax(0,16rem)_1fr_auto] sm:items-center sm:gap-x-6 sm:px-3"
              >
                <span className="money hidden text-sm text-subtle sm:block">0{index + 1}</span>
                <ServiceIcon service={service.key} size="lg" />
                <h3 className="self-center text-[1.65rem] font-semibold leading-none tracking-[-0.03em] sm:text-[2rem]">
                  {service.title}
                </h3>
                <div className="col-span-3 sm:col-span-1">
                  <p className="max-w-xl text-[15px] leading-relaxed text-muted">{service.copy}</p>
                  <p className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[11px] uppercase tracking-[0.06em] text-subtle">
                    {service.tags.map((tag) => (
                      <span key={tag}>{tag}</span>
                    ))}
                  </p>
                </div>
                <span className="col-start-3 row-start-1 grid h-11 w-11 place-items-center self-center rounded-full border border-line text-ink transition group-hover:border-ink group-hover:bg-ink group-hover:text-surface sm:col-start-auto sm:row-start-auto">
                  <ArrowUpRight className="h-[18px] w-[18px]" aria-hidden="true" />
                  <span className="sr-only">Pay for {service.title.toLowerCase()}</span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </section>

      {/* ── How it works ─────────────────────────────────────── */}
      <section className="balance-card">
        <div className="container-page py-20 sm:py-28">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <p className="section-eyebrow !text-on-contrast/60">How it works</p>
              <h2 className="mt-5 max-w-2xl text-[2.6rem] font-semibold leading-[0.95] tracking-[-0.04em] text-on-contrast sm:text-[3.6rem]">
                Three steps. Then it’s just tap and done.
              </h2>
            </div>
            <Link to="/how-it-works" className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-volt hover:underline">
              The longer version
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>

          <ol className="mt-16 grid gap-10 md:grid-cols-3 md:gap-0">
            {steps.map((step, index) => (
              <li key={step.title} className="relative md:px-8 md:first:pl-0 md:[&:not(:first-child)]:border-l md:[&:not(:first-child)]:border-dashed md:[&:not(:first-child)]:border-on-contrast/15">
                <span className="block font-display text-[5.5rem] font-semibold leading-[0.8] tracking-[-0.06em] text-volt">
                  {index + 1}
                </span>
                <h3 className="mt-6 text-2xl font-semibold text-on-contrast">{step.title}</h3>
                <p className="mt-2 max-w-xs text-[15px] leading-relaxed text-on-contrast/65">{step.copy}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ── Promises ─────────────────────────────────────────── */}
      <section className="container-page py-20 sm:py-28">
        <div className="grid gap-14 lg:grid-cols-[0.9fr_1.1fr]">
          <div className="lg:sticky lg:top-28 lg:self-start">
            <p className="section-eyebrow">Why people stay</p>
            <h2 className="mt-5 text-[2.6rem] font-semibold leading-[0.95] tracking-[-0.04em] sm:text-[3.6rem]">
              Your money, <span className="mark">accounted for</span> to the last kobo.
            </h2>
            <p className="mt-6 max-w-md text-[17px] leading-relaxed text-muted">
              Small payments deserve the same care as big ones. Here’s what we promise on every single one.
            </p>
          </div>

          <div className="grid gap-px overflow-hidden rounded-[18px] border border-line bg-line sm:grid-cols-2">
            {promises.map((item) => (
              <div key={item.title} className="bg-raised p-7">
                <item.icon className="h-6 w-6 text-ink" strokeWidth={1.75} aria-hidden="true" />
                <h3 className="mt-8 text-xl font-semibold leading-snug">{item.title}</h3>
                <p className="mt-2.5 text-[15px] leading-relaxed text-muted">{item.copy}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Questions ────────────────────────────────────────── */}
      <section className="border-t border-line">
        <div className="container-page grid gap-12 py-20 sm:py-28 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <p className="section-eyebrow">Questions</p>
            <h2 className="mt-5 text-[2.6rem] font-semibold leading-[0.95] tracking-[-0.04em] sm:text-[3.2rem]">
              What people ask us first.
            </h2>
            <Link to="/faq" className={buttonStyles('outline', 'sm', 'mt-8')}>
              All questions
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
          <div className="border-t border-ink/80">
            {questions.map((item, index) => (
              <details key={item.q} className="group border-b border-dashed border-line" open={index === 0}>
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-6 text-lg font-semibold leading-snug [&::-webkit-details-marker]:hidden">
                  {item.q}
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line transition group-open:rotate-45 group-open:border-ink group-open:bg-ink group-open:text-surface">
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </span>
                </summary>
                <p className="-mt-1 max-w-2xl pb-7 pr-14 text-[15px] leading-relaxed text-muted">{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* ── Closing ──────────────────────────────────────────── */}
      <section className="container-page pb-20 sm:pb-28">
        <div className="relative overflow-hidden rounded-[22px] bg-volt px-6 py-14 text-center text-[#17200f] sm:px-12 sm:py-20">
          <h2 className="mx-auto max-w-3xl text-[2.8rem] font-semibold leading-[0.92] tracking-[-0.045em] sm:text-[4.4rem]">
            Fund once. Pay for everything.
          </h2>
          <p className="mx-auto mt-5 max-w-lg text-[17px] leading-relaxed text-[#17200f]/75">
            Open your wallet today and make your first recharge in minutes.
          </p>
          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <Link
              to={startHref}
              className="inline-flex h-14 items-center gap-2 rounded-full bg-[#17200f] px-7 text-base font-semibold text-[#f4f1e8] transition hover:bg-[#17200f]/85"
            >
              {startLabel}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              to="/contact"
              className="inline-flex h-14 items-center rounded-full border border-[#17200f]/25 px-7 text-base font-semibold transition hover:border-[#17200f]"
            >
              Talk to a human
            </Link>
          </div>
          <p className="mt-7 font-mono text-xs uppercase tracking-[0.06em] text-[#17200f]/60">
            Support: {settings.support.hours}
          </p>
        </div>
      </section>
    </>
  );
}

/**
 * The hero picture: an example SubPlug receipt "printing" in front of an
 * electricity token stub. Plain markup, so it stays sharp on every screen.
 */
function ReceiptStack() {
  return (
    <div className="relative mx-auto w-full max-w-[25rem] pb-6 pt-4 lg:mr-0" aria-label="Example SubPlug receipt" role="img">
      {/* Token stub behind */}
      <div
        className="ticket absolute -right-2 top-0 w-[78%] rotate-[5deg] rounded-[14px] bg-svc-power px-5 pb-4 pt-5 text-[#17200f] shadow-soft sm:-right-6"
        style={{ '--notch': '58%' } as CSSProperties}
        aria-hidden="true"
      >
        <p className="font-mono text-[10px] uppercase tracking-[0.08em] opacity-70">Electricity · Prepaid</p>
        <p className="mt-1 text-sm font-semibold">Token ready</p>
        <div className="mt-6 border-t-2 border-dashed border-[#17200f]/25" />
        <p className="money mt-3 whitespace-nowrap text-[12.5px] font-semibold sm:text-[15px]">4521 8890 1123 6547 0098</p>
      </div>

      {/* Receipt in front */}
      <div
        className="edge-scallop relative mt-24 w-[88%] animate-print-in bg-raised px-6 pt-6 text-ink shadow-lift [--tilt:-2.5deg] dark:bg-[#f7f4ea] dark:text-[#17200f]"
        style={{ borderTopLeftRadius: 14, borderTopRightRadius: 14, animationDelay: '250ms' }}
      >
        <div className="flex items-center justify-between">
          <BrandMark variant="mark" className="[&_img]:h-8" />
          <div className="text-right font-mono text-[10px] uppercase leading-4 tracking-[0.06em] opacity-60">
            <p>Receipt</p>
            <p>12 Dec · 08:42</p>
          </div>
        </div>

        <div className="mt-6 space-y-2.5 font-mono text-[13px]">
          <p className="leader"><span>MTN airtime</span><span>₦1,000.00</span></p>
          <p className="leader"><span>To</span><span>0803 ••• 4567</span></p>
          <p className="leader"><span>Discount</span><span>−₦20.00</span></p>
        </div>

        <div className="mt-4 border-t-2 border-dashed border-current opacity-20" />
        <div className="mt-3 flex items-baseline justify-between">
          <span className="font-mono text-[11px] uppercase tracking-[0.06em] opacity-60">You paid</span>
          <span className="money text-[28px] font-semibold">₦980.00</span>
        </div>

        <div className="relative mt-5 flex items-end justify-between pb-5">
          <div>
            <div
              className="h-9 w-36 opacity-80"
              style={{
                background:
                  'repeating-linear-gradient(90deg, currentColor 0 2px, transparent 2px 4px, currentColor 4px 5px, transparent 5px 8px, currentColor 8px 11px, transparent 11px 12px)',
              }}
              aria-hidden="true"
            />
            <p className="mt-1.5 font-mono text-[10px] tracking-[0.12em] opacity-55">SP-7Q2K-91XD</p>
          </div>
          <span className="mb-1 -rotate-[9deg] rounded-md border-[2.5px] border-success px-2.5 py-1 font-mono text-[13px] font-semibold uppercase tracking-[0.1em] text-success opacity-90 mix-blend-multiply dark:mix-blend-normal">
            Delivered
          </span>
        </div>
      </div>
    </div>
  );
}
