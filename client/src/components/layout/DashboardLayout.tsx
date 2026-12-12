import { useEffect, useState, type CSSProperties } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Bell,
  ChevronRight,
  CircleHelp,
  Eye,
  EyeOff,
  Gift,
  History,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  Menu,
  Phone,
  Plus,
  ReceiptText,
  Settings,
  ShieldCheck,
  Store,
  Tv,
  Wallet as WalletIcon,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import { BrandMark } from '@/components/ui/BrandMark';
import { SandboxBadge } from '@/components/ui/SandboxNotice';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { Avatar } from '@/components/ui/Avatar';
import { NotificationBell } from './NotificationBell';
import { AnnouncementBanner } from './AnnouncementBanner';
import { WhatsAppButton } from './WhatsAppButton';
import { UserMenu } from './UserMenu';
import { FundWalletDialog } from '@/components/wallet/FundWalletDialog';
import { WalletFundingProvider } from '@/components/wallet/WalletFundingContext';
import { BalanceVisibilityProvider, useBalanceVisibility } from '@/components/wallet/BalanceVisibilityContext';
import { useAuth } from '@/hooks/useAuth';
import { useWallet } from '@/hooks/useWallet';
import { formatNaira } from '@/lib/format';
import { cn } from '@/lib/utils';

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
}

const buyItems: NavItem[] = [
  { to: '/dashboard/airtime', label: 'Buy airtime', icon: Phone },
  { to: '/dashboard/data', label: 'Buy data', icon: Wifi },
  { to: '/dashboard/electricity', label: 'Electricity', icon: Zap },
  { to: '/dashboard/cable', label: 'Cable TV', icon: Tv },
  { to: '/dashboard/bulk', label: 'Bulk purchase', icon: Layers },
];

const mainItems: NavItem[] = [
  { to: '/dashboard', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/dashboard/wallet', label: 'Wallet', icon: WalletIcon },
  { to: '/dashboard/transactions', label: 'Transactions', icon: ReceiptText },
  { to: '/dashboard/referrals', label: 'Referrals', icon: Gift },
  { to: '/dashboard/support', label: 'Support', icon: LifeBuoy },
];

const accountItems: NavItem[] = [
  { to: '/dashboard/notifications', label: 'Notifications', icon: Bell },
  { to: '/dashboard/settings', label: 'Settings', icon: Settings },
];

function usePageTitle(pathname: string) {
  const allItems = [...mainItems, ...buyItems, ...accountItems];
  if (pathname.includes('/transactions/')) return 'Transaction details';
  if (pathname.includes('/support/')) return 'Support ticket';
  if (pathname.startsWith('/dashboard/agent')) return 'Agent';
  return allItems.find((item) => (item.end ? pathname === item.to : pathname.startsWith(item.to)))?.label ?? 'Dashboard';
}

function SidebarContent({
  onNavigate,
  onFundWallet,
}: {
  onNavigate?: () => void;
  onFundWallet: () => void;
}) {
  const { user, isStaff, isAgent } = useAuth();
  const { isBalanceHidden } = useBalanceVisibility();
  const { data: wallet } = useWallet();
  const balance = wallet?.wallet.balanceMinor;
  const agentItem: NavItem = {
    to: '/dashboard/agent',
    label: isAgent ? 'Agent dashboard' : 'Become an agent',
    icon: Store,
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 shrink-0 items-center px-5">
        <Link to="/dashboard" onClick={onNavigate} aria-label="SubPlug dashboard">
          <BrandMark variant="full" className="[&_img]:h-10 [&_img]:max-w-[10rem]" />
        </Link>
      </div>

      <div className="px-4 pb-5">
        <div className="ticket balance-card rounded-[14px] px-4 pb-3 pt-4" style={{ '--notch': 'calc(100% - 64px)' } as CSSProperties}>
          <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-on-contrast/55">Wallet</p>
          <p className="money mt-1.5 text-[22px] font-semibold leading-none">
            {balance === undefined ? '₦—' : isBalanceHidden ? '₦ ••••••' : formatNaira(balance)}
          </p>
          <div className="mx-1 mt-4 border-t-2 border-dashed border-on-contrast/15" aria-hidden="true" />
          <button
            type="button"
            onClick={() => {
              onNavigate?.();
              onFundWallet();
            }}
            className="mt-3 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-full bg-volt text-sm font-semibold text-[#17200f] transition hover:bg-volt-deep"
          >
            <Plus className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
            Top up wallet
          </button>
        </div>
      </div>

      <nav className="scroll-thin min-h-0 flex-1 overflow-y-auto px-3 pb-4" aria-label="Dashboard navigation">
        <p className="kicker px-3 pb-2 pt-1">Money</p>
        {mainItems.map((item) => (
          <SidebarLink key={item.to} item={item} onNavigate={onNavigate} />
        ))}
        {/* Agents are a customer tier; staff review agents from the console. */}
        {!isStaff ? <SidebarLink item={agentItem} onNavigate={onNavigate} /> : null}

        <p className="kicker px-3 pb-2 pt-6">Buy & pay</p>
        {buyItems.map((item) => (
          <SidebarLink key={item.to} item={item} onNavigate={onNavigate} />
        ))}

        <p className="kicker px-3 pb-2 pt-6">Account</p>
        {accountItems.map((item) => (
          <SidebarLink key={item.to} item={item} onNavigate={onNavigate} />
        ))}

        {isStaff ? (
          <Link
            to={user?.role === 'ADMIN' ? '/admin' : '/admin/transactions'}
            onClick={onNavigate}
            className="mt-4 flex items-center gap-2.5 rounded-[10px] border border-dashed border-ink/25 px-3 py-2.5 text-sm font-semibold text-ink transition hover:border-ink/50 hover:bg-sunken/60"
          >
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            {user?.role === 'ADMIN' ? 'Admin console' : 'Operations'}
            <ChevronRight className="ml-auto h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        ) : null}
      </nav>

      <div className="border-t border-line px-4 py-3">
        <Link
          to="/contact"
          onClick={onNavigate}
          className="flex items-center gap-2 rounded-lg px-2 py-2 text-xs text-muted transition hover:text-ink"
        >
          <CircleHelp className="h-3.5 w-3.5" aria-hidden="true" />
          Help centre
          <ChevronRight className="ml-auto h-3 w-3" aria-hidden="true" />
        </Link>
        <div className="mt-2 flex items-center gap-2.5 rounded-xl px-2 py-1.5">
          <Avatar name={user?.fullName ?? 'User'} size="sm" />
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-ink">{user?.fullName}</p>
            <p className="truncate text-[11px] text-subtle">{user?.email}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

function SidebarLink({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          'group flex items-center gap-3 rounded-full px-3.5 py-2.5 text-[14px] font-medium transition',
          isActive ? 'bg-ink text-surface' : 'text-muted hover:bg-sunken/70 hover:text-ink'
        )
      }
    >
      {({ isActive }) => (
        <>
          <Icon className={cn('h-[17px] w-[17px] shrink-0', isActive ? 'text-volt dark:text-brand-700' : 'text-subtle group-hover:text-ink')} aria-hidden="true" />
          {item.label}
        </>
      )}
    </NavLink>
  );
}

const mobileItems = [
  { to: '/dashboard', label: 'Home', icon: LayoutDashboard, end: true },
  { to: '/dashboard/wallet', label: 'Wallet', icon: WalletIcon },
  { to: '/dashboard/airtime', label: 'Buy', icon: Plus },
  { to: '/dashboard/transactions', label: 'History', icon: History },
  { to: '/dashboard/settings', label: 'Account', icon: Settings },
];

export function DashboardLayout() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [fundOpen, setFundOpen] = useState(false);
  const location = useLocation();
  const title = usePageTitle(location.pathname);
  const { data: wallet } = useWallet();
  const { user } = useAuth();
  const [isBalanceHidden, setIsBalanceHidden] = useState(false);

  useEffect(() => {
    const key = user ? `subplug:balance-hidden:${user.id}` : null;
    setIsBalanceHidden(key ? window.localStorage.getItem(key) === 'true' : false);
  }, [user]);

  const toggleBalanceVisibility = () => {
    const next = !isBalanceHidden;
    setIsBalanceHidden(next);
    if (user) window.localStorage.setItem(`subplug:balance-hidden:${user.id}`, String(next));
  };

  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false);
    };
    document.addEventListener('keydown', handleKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.body.style.overflow = '';
    };
  }, [drawerOpen]);

  return (
    <BalanceVisibilityProvider value={{ isBalanceHidden, toggleBalanceVisibility }}>
    <div className="app-shell min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-xl focus:bg-raised focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:shadow-lift"
      >
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[16.5rem] border-r border-line bg-surface lg:block">
        <SidebarContent onFundWallet={() => setFundOpen(true)} />
      </aside>

      {drawerOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <button
            type="button"
            className="absolute inset-0 bg-ink/45 backdrop-blur-sm"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close navigation"
          />
          <div className="absolute inset-y-0 left-0 w-[84%] max-w-xs border-r border-line bg-surface shadow-lift">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="absolute right-3 top-4 z-10 grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-surface"
              aria-label="Close menu"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
            <SidebarContent
              onNavigate={() => setDrawerOpen(false)}
              onFundWallet={() => setFundOpen(true)}
            />
          </div>
        </div>
      ) : null}

      <WalletFundingProvider value={() => setFundOpen(true)}>
        <div className="lg:pl-[16.5rem]">
          <header className="sticky top-0 z-20 border-b border-line bg-surface/90 backdrop-blur-md">
          <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-line bg-raised text-ink lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>

            <div className="min-w-0">
              <p className="truncate font-display text-[17px] font-semibold tracking-[-0.01em] text-ink">{title}</p>
            </div>

            <div className="ml-auto flex items-center gap-2">
              <SandboxBadge className="hidden sm:inline-flex" />
              <Link
                to="/dashboard/wallet"
                className="money hidden h-10 items-center gap-2 rounded-full border border-line bg-raised px-3.5 text-[13px] font-medium text-ink transition hover:border-ink/30 sm:inline-flex"
                aria-label="Wallet balance, open wallet"
              >
                <WalletIcon className="h-3.5 w-3.5 text-subtle" aria-hidden="true" />
                {wallet ? (isBalanceHidden ? '••••••' : formatNaira(wallet.wallet.balanceMinor)) : '₦—'}
              </Link>
              <button
                type="button"
                onClick={toggleBalanceVisibility}
                className="hidden h-10 w-10 place-items-center rounded-full sm:grid border border-line bg-raised text-muted transition hover:border-ink/30 hover:text-ink"
                aria-label={isBalanceHidden ? 'Show wallet balance' : 'Hide wallet balance'}
              >
                {isBalanceHidden ? <Eye className="h-4 w-4" aria-hidden="true" /> : <EyeOff className="h-4 w-4" aria-hidden="true" />}
              </button>
              <button
                type="button"
                onClick={() => setFundOpen(true)}
                className="hidden h-10 items-center gap-1.5 rounded-full bg-volt px-4 text-sm font-semibold text-[#17200f] shadow-[inset_0_-2px_0_rgb(0_0_0/0.12)] transition hover:bg-volt-deep md:inline-flex"
              >
                <Plus className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
                Top up
              </button>
              <NotificationBell />
              <ThemeToggle />
              <UserMenu />
            </div>
          </div>
          </header>

          <main id="main" className="mx-auto w-full max-w-[82rem] px-4 pb-28 pt-6 sm:px-6 lg:px-8 lg:pb-12 lg:pt-8">
            <AnnouncementBanner className="mb-5" />
            <Outlet />
            {/* Sits above the mobile bottom navigation. */}
            <WhatsAppButton className="bottom-24 lg:bottom-6" />
          </main>
        </div>

      <nav
        className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur-md lg:hidden"
        aria-label="Mobile dashboard navigation"
      >
        <div className="grid grid-cols-5">
          {mobileItems.map((item) => {
            const Icon = item.icon;
            if (item.to === '/dashboard/airtime') {
              return (
                <NavLink key={item.to} to={item.to} className="flex flex-col items-center gap-1 pb-2 text-[10.5px] font-semibold text-ink">
                  <span className="-mt-5 grid h-12 w-12 place-items-center rounded-full bg-ink text-volt shadow-lift ring-4 ring-surface dark:text-brand-700">
                    <Icon className="h-5 w-5" strokeWidth={2.5} aria-hidden="true" />
                  </span>
                  {item.label}
                </NavLink>
              );
            }
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'flex flex-col items-center gap-1 py-2.5 text-[10.5px] font-medium transition',
                    isActive ? 'text-ink' : 'text-subtle'
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <span
                      className={cn(
                        'grid h-7 w-12 place-items-center rounded-full transition',
                        isActive && 'bg-volt text-[#17200f]'
                      )}
                    >
                      <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                    </span>
                    {item.label}
                  </>
                )}
              </NavLink>
            );
          })}
        </div>
      </nav>

      <FundWalletDialog open={fundOpen} onOpenChange={setFundOpen} />
      </WalletFundingProvider>
    </div>
    </BalanceVisibilityProvider>
  );
}
