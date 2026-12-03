import { useLocation } from 'react-router-dom';
import { usePublicSettings } from '@/hooks/usePublicSettings';
import { useAuth } from '@/hooks/useAuth';
import { cn, whatsappLink } from '@/lib/utils';

/** WhatsApp's own glyph, so the button is recognisable at a glance. */
function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M17.47 14.38c-.3-.15-1.75-.86-2.02-.96-.27-.1-.47-.15-.67.15-.2.3-.77.96-.94 1.16-.17.2-.35.22-.64.07-.3-.15-1.25-.46-2.38-1.47-.88-.79-1.47-1.76-1.65-2.06-.17-.3-.02-.46.13-.6.13-.14.3-.35.45-.52.15-.18.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.6-.92-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.07 2.88 1.22 3.08.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.7.63.71.22 1.36.19 1.87.12.57-.09 1.75-.72 2-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35M12.05 21.5h-.01a9.47 9.47 0 0 1-4.83-1.32l-.35-.2-3.59.94.96-3.5-.23-.36a9.46 9.46 0 0 1-1.45-5.05c0-5.23 4.26-9.49 9.5-9.49 2.54 0 4.92.99 6.71 2.79a9.43 9.43 0 0 1 2.78 6.71c0 5.24-4.26 9.48-9.49 9.48m8.07-17.56A11.33 11.33 0 0 0 12.05.6C5.76.6.64 5.72.64 12.01c0 2.01.52 3.97 1.52 5.7L.55 23.6l6.05-1.59a11.38 11.38 0 0 0 5.45 1.39h.01c6.29 0 11.41-5.12 11.41-11.41 0-3.05-1.19-5.91-3.35-8.07" />
    </svg>
  );
}

/**
 * Floating support button. Uses the WhatsApp number set in
 * Admin → Settings → Support contacts and hides itself until one is set.
 */
export function WhatsAppButton({ className }: { className?: string }) {
  const { settings } = usePublicSettings();
  const { user } = useAuth();
  const { pathname } = useLocation();

  // Pre-fill enough context for support to find the account quickly.
  const lines = [`Hello ${settings.branding.name} support,`];
  if (user) lines.push(`I need help with my account (${user.email}).`);
  if (pathname.startsWith('/dashboard/transactions/')) lines.push(`Transaction: ${pathname.split('/').pop()}`);
  const href = whatsappLink(settings.support.whatsapp, lines.join('\n'));
  if (!href) return null;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat with support on WhatsApp"
      title={settings.support.hours ? `Chat with support · ${settings.support.hours}` : 'Chat with support'}
      className={cn(
        'group fixed right-4 z-40 flex items-center gap-2 rounded-full bg-[#25D366] p-3.5 text-white shadow-lg shadow-black/20 transition hover:bg-[#1ebe5a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#25D366] sm:right-6',
        className
      )}
    >
      <WhatsAppIcon className="h-6 w-6" />
      <span className="hidden pr-1 text-sm font-semibold sm:group-hover:inline">Chat with us</span>
    </a>
  );
}
