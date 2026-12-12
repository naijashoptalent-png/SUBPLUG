import { Link, Outlet } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { BrandMark } from '@/components/ui/BrandMark';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { usePublicSettings } from '@/hooks/usePublicSettings';
import { isNativeApp } from '@/lib/native';

/** Illustrative lines for the side panel, not real activity. */
const exampleLines = [
  { item: 'MTN 2GB · 30 days', amount: '₦1,470' },
  { item: 'Ikeja Electric token', amount: '₦5,000' },
  { item: 'GOtv Max renewal', amount: '₦8,500' },
];

export function AuthLayout() {
  const { settings } = usePublicSettings();

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <aside className="balance-card relative hidden overflow-hidden px-12 py-10 lg:flex lg:flex-col xl:px-16">
        <Link to="/" aria-label="SubPlug home" className="self-start">
          <BrandMark name={settings.branding.name} variant="inverse" className="[&_img]:h-11 [&_img]:max-w-[11rem]" />
        </Link>

        <div className="my-auto max-w-lg py-14">
          <h1 className="text-[3.4rem] font-semibold leading-[0.92] tracking-[-0.045em] text-on-contrast xl:text-[4.2rem]">
            Airtime, data, light &amp; TV.
            <br />
            <span className="text-volt">No wahala.</span>
          </h1>
          <p className="mt-6 max-w-md text-[17px] leading-relaxed text-on-contrast/65">
            One wallet for the small payments that keep your day moving, with your money back if anything fails.
          </p>

          <div
            className="edge-scallop mt-12 max-w-sm -rotate-[1.5deg] bg-[#f7f4ea] px-6 pt-5 text-[#17200f] shadow-lift"
            style={{ borderTopLeftRadius: 12, borderTopRightRadius: 12 }}
            aria-hidden="true"
          >
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] opacity-55">A typical morning</p>
            <div className="mt-4 space-y-2.5 font-mono text-[13px]">
              {exampleLines.map((line) => (
                <p key={line.item} className="leader">
                  <span>{line.item}</span>
                  <span>{line.amount}</span>
                </p>
              ))}
            </div>
            <div className="mt-4 border-t-2 border-dashed border-[#17200f]/20" />
            <p className="leader mt-3 pb-5 font-mono text-[13px] font-semibold">
              <span>All paid from one wallet</span>
              <span>✓</span>
            </p>
          </div>
        </div>

        <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-on-contrast/45">
          Refund if it fails · Receipts for everything · Two-step login
        </p>
      </aside>

      <div className="flex min-h-dvh flex-col">
        <header className="flex items-center justify-between px-5 py-4 sm:px-8">
          {isNativeApp ? (
            <BrandMark name={settings.branding.name} variant="full" className="[&_img]:h-9" />
          ) : (
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 rounded-full px-1 py-1 text-sm font-medium text-muted transition hover:text-ink"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Home
            </Link>
          )}
          <div className="flex items-center gap-2">
            {!isNativeApp ? (
              <span className="lg:hidden">
                <BrandMark name={settings.branding.name} variant="mark" />
              </span>
            ) : null}
            <ThemeToggle />
          </div>
        </header>
        <main className="flex flex-1 items-center justify-center px-5 py-8 sm:px-8">
          <div className="w-full max-w-[26rem] sm:rounded-[20px] sm:border sm:border-line sm:bg-raised sm:p-9 sm:shadow-soft">
            <Outlet />
          </div>
        </main>
        <footer className="px-5 py-6 text-center text-sm text-subtle sm:px-8">
          Stuck?{' '}
          <a className="font-medium text-ink underline decoration-volt-deep decoration-2 underline-offset-4" href={`mailto:${settings.support.email}`}>
            {settings.support.email}
          </a>
        </footer>
      </div>
    </div>
  );
}
