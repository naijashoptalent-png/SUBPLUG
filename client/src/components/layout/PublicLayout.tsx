import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { ArrowRight, Menu, X, Mail, Phone, Clock } from 'lucide-react';
import { BrandMark } from '@/components/ui/BrandMark';
import { buttonStyles } from '@/components/ui/Button';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { useAuth } from '@/hooks/useAuth';
import { usePublicSettings } from '@/hooks/usePublicSettings';
import type { PublicSettings } from '@/types';
import { cn } from '@/lib/utils';
import { WhatsAppButton } from './WhatsAppButton';

const navigation = [
  { to: '/services', label: 'Services' },
  { to: '/how-it-works', label: 'How it works' },
  { to: '/about', label: 'About' },
  { to: '/faq', label: 'FAQ' },
  { to: '/contact', label: 'Contact' },
];

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pathname]);
  return null;
}

export function PublicLayout() {
  const [open, setOpen] = useState(false);
  const { user, isAuthenticated } = useAuth();
  const { settings } = usePublicSettings();
  const location = useLocation();

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  return (
    <div className="app-shell flex min-h-dvh flex-col">
      <ScrollToTop />
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-xl focus:bg-raised focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:shadow-lift"
      >
        Skip to content
      </a>

      {settings.maintenance.enabled ? (
        <div className="bg-warning px-4 py-2 text-center text-xs font-semibold text-black">
          {settings.maintenance.message}
        </div>
      ) : null}

      <header className="sticky top-0 z-40 border-b border-line bg-surface/90 backdrop-blur-md">
        <div className="container-page flex h-[68px] items-center justify-between gap-2 sm:gap-4">
          <Link to="/" aria-label="SubPlug home" className="rounded-xl transition hover:opacity-80">
            <BrandMark name={settings.branding.name} variant="full" className="hidden sm:inline-flex" />
            <BrandMark name={settings.branding.name} variant="mark" className="sm:hidden" />
          </Link>

          <nav className="hidden items-center gap-1 lg:flex" aria-label="Main navigation">
            {navigation.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  cn(
                    'relative px-3 py-2 text-[15px] font-medium transition',
                    isActive ? 'text-ink after:absolute after:inset-x-3 after:bottom-0.5 after:h-[3px] after:rounded-full after:bg-volt' : 'text-muted hover:text-ink'
                  )
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            {isAuthenticated ? (
              <Link to={user?.role === 'CUSTOMER' ? '/dashboard' : '/admin'} className={buttonStyles('primary', 'sm', 'h-10')}>
                {user?.role === 'CUSTOMER' ? 'Dashboard' : 'Admin console'}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link to="/login" className={buttonStyles('ghost', 'sm', 'hidden h-10 sm:inline-flex')}>
                  Sign in
                </Link>
                <Link to="/register" className={buttonStyles('primary', 'sm', 'h-10')}>
                  <span className="sm:hidden">Create account</span>
                  <span className="hidden sm:inline">Create an account</span>
                </Link>
              </>
            )}
            <button
              type="button"
              className="grid h-10 w-10 place-items-center rounded-full border border-line text-ink lg:hidden"
              onClick={() => setOpen((current) => !current)}
              aria-expanded={open}
              aria-controls="mobile-navigation"
              aria-label={open ? 'Close menu' : 'Open menu'}
            >
              {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {open ? (
          <div id="mobile-navigation" className="border-t border-line bg-surface lg:hidden">
            <nav className="container-page flex flex-col py-3" aria-label="Mobile navigation">
              {navigation.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    cn(
                      'border-b border-dashed border-line px-1 py-3.5 font-display text-xl font-semibold tracking-[-0.01em] last:border-0',
                      isActive ? 'text-ink' : 'text-muted'
                    )
                  }
                >
                  {item.label}
                </NavLink>
              ))}
              {!isAuthenticated ? (
                <Link to="/login" className="px-1 py-3.5 font-display text-xl font-semibold tracking-[-0.01em] text-muted">
                  Sign in
                </Link>
              ) : null}
            </nav>
          </div>
        ) : null}
      </header>

      <main id="main" className="flex-1">
        <Outlet />
      </main>
      <WhatsAppButton className="bottom-6" />

      <footer className="balance-card relative overflow-hidden">
        <div className="container-page grid gap-12 pb-10 pt-16 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1.2fr]">
          <div className="sm:col-span-2 lg:col-span-1">
            <BrandMark name={settings.branding.name} variant="inverse" className="[&_img]:h-11 [&_img]:max-w-[11rem]" />
            <p className="mt-5 max-w-xs text-[15px] leading-relaxed text-on-contrast/70">
              {settings.branding.tagline} Airtime, data, light bills and cable TV, paid from one wallet you can trust.
            </p>
            <p className="mt-6 inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.08em] text-on-contrast/50">
              <span className="inline-block h-2 w-2 rounded-full bg-volt" aria-hidden="true" />
              Made in Nigeria
            </p>
          </div>

          <FooterColumn title="Pay for">
            <li><Link className="hover:text-volt" to="/dashboard/airtime">Airtime</Link></li>
            <li><Link className="hover:text-volt" to="/dashboard/data">Mobile data</Link></li>
            <li><Link className="hover:text-volt" to="/dashboard/electricity">Electricity</Link></li>
            <li><Link className="hover:text-volt" to="/dashboard/cable">Cable TV</Link></li>
          </FooterColumn>

          <FooterColumn title="SubPlug">
            <li><Link className="hover:text-volt" to="/about">About us</Link></li>
            <li><Link className="hover:text-volt" to="/how-it-works">How it works</Link></li>
            <li><Link className="hover:text-volt" to="/faq">Questions</Link></li>
            <li><Link className="hover:text-volt" to="/contact">Contact</Link></li>
          </FooterColumn>

          <FooterColumn title="Talk to us">
            <li className="flex items-center gap-2.5">
              <Mail className="h-4 w-4 shrink-0 text-on-contrast/40" aria-hidden="true" />
              <a href={`mailto:${settings.support.email}`} className="break-all hover:text-volt">{settings.support.email}</a>
            </li>
            <li className="flex items-center gap-2.5">
              <Phone className="h-4 w-4 shrink-0 text-on-contrast/40" aria-hidden="true" />
              <a href={`tel:${settings.support.phone}`} className="money hover:text-volt">{settings.support.phone}</a>
            </li>
            <li className="flex items-start gap-2.5">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-on-contrast/40" aria-hidden="true" />
              <span>{settings.support.hours}</span>
            </li>
          </FooterColumn>
        </div>

        <CompanyStatement branding={settings.branding} />

        <div className="container-page flex flex-col gap-3 border-t border-on-contrast/10 py-6 text-[13px] text-on-contrast/50 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} {settings.branding.name}. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Link to="/terms" className="hover:text-on-contrast">Terms</Link>
            <Link to="/privacy" className="hover:text-on-contrast">Privacy</Link>
            <Link to="/faq" className="hover:text-on-contrast">Help</Link>
          </div>
        </div>

        <p
          className="pointer-events-none -mb-[0.2em] select-none whitespace-nowrap px-2 text-center font-display text-[25vw] font-bold leading-[0.8] tracking-[-0.07em] text-on-contrast/[0.06] lg:text-[21vw]"
          aria-hidden="true"
        >
          {settings.branding.name.toLowerCase()}
        </p>
      </footer>
    </div>
  );
}

function FooterColumn({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h2 className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-on-contrast/45">{title}</h2>
      <ul className="mt-4 space-y-2.5 text-[15px] text-on-contrast/80">{children}</ul>
    </div>
  );
}

/** "RC 1234567" whether the admin typed "1234567" or "RC 1234567" (or a BN number). */
export function formatRcNumber(value: string) {
  const trimmed = value.trim();
  return /^\d+$/.test(trimmed) ? `RC ${trimmed}` : trimmed.toUpperCase();
}

/**
 * Who runs the platform and what it offers, with the CAC registration so
 * customers can verify the business. Set in Admin → Settings → Branding.
 */
function CompanyStatement({ branding }: { branding: PublicSettings['branding'] }) {
  const description = branding.footerDescription?.trim();
  const company = branding.companyName?.trim();
  const registrations = [
    branding.rcNumber?.trim() ? formatRcNumber(branding.rcNumber) : null,
    branding.licenceNumber?.trim() || null,
  ].filter(Boolean);
  if (!description && !company && !registrations.length) return null;

  return (
    <div className="container-page border-t border-on-contrast/10 py-6 text-sm leading-relaxed text-on-contrast/60">
      <div className="max-w-4xl">
        {company ? (
          <p>
            <strong className="font-semibold text-on-contrast">{branding.name}</strong> is owned and operated by{' '}
            <strong className="font-semibold text-on-contrast">{company}</strong>
            {registrations.length ? ` (${registrations.join(', ')})` : ''}.
          </p>
        ) : registrations.length ? (
          <p>Registered business: {registrations.join(', ')}.</p>
        ) : null}
        {description ? <p className={company || registrations.length ? 'mt-2' : undefined}>{description}</p> : null}
      </div>
    </div>
  );
}

export function SimplePageShell({
  title,
  eyebrow,
  description,
  children,
}: {
  title: string;
  eyebrow?: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="container-page py-12 sm:py-20">
      <div className="mx-auto max-w-3xl">
        {eyebrow ? <p className="section-eyebrow mb-5">{eyebrow}</p> : null}
        <h1 className="text-[40px] font-semibold leading-[0.98] tracking-[-0.035em] sm:text-[60px]">{title}</h1>
        {description ? <p className="mt-5 max-w-2xl text-lg leading-relaxed text-muted">{description}</p> : null}
        <div className="mt-12 border-t border-line pt-10">{children}</div>
      </div>
    </div>
  );
}
