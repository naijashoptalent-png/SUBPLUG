import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertOctagon, AlertTriangle, CheckCircle2, Megaphone, X } from 'lucide-react';
import { useActiveBanners } from '@/hooks/useAnnouncements';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/lib/utils';
import type { AnnouncementTone } from '@/types';

const DISMISSED_KEY = 'subplug:dismissed-announcements';

const toneStyles: Record<AnnouncementTone, { classes: string; icon: typeof Megaphone }> = {
  INFO: { classes: 'border-info/25 bg-info/10 text-info', icon: Megaphone },
  SUCCESS: { classes: 'border-success/25 bg-success/10 text-success', icon: CheckCircle2 },
  WARNING: { classes: 'border-warning/30 bg-warning/10 text-warning', icon: AlertTriangle },
  CRITICAL: { classes: 'border-danger/30 bg-danger/10 text-danger', icon: AlertOctagon },
};

function readDismissed(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/** Active announcements for the signed-in user's audience. */
export function AnnouncementBanner({ className }: { className?: string }) {
  const { isAuthenticated } = useAuth();
  const { data } = useActiveBanners(isAuthenticated);
  const [dismissed, setDismissed] = useState<string[]>(readDismissed);

  const visible = (data ?? []).filter((banner) => !dismissed.includes(banner.id));
  if (!visible.length) return null;

  const dismiss = (id: string) => {
    // Keep the list short; old ids are useless once their banner has ended.
    const next = [...dismissed, id].slice(-50);
    setDismissed(next);
    try {
      localStorage.setItem(DISMISSED_KEY, JSON.stringify(next));
    } catch {
      // Storage may be unavailable (private mode); dismissal lasts this session.
    }
  };

  return (
    <div className={cn('space-y-2', className)}>
      {visible.map((banner) => {
        const tone = toneStyles[banner.tone] ?? toneStyles.INFO;
        const Icon = tone.icon;
        const isExternal = banner.link?.startsWith('http');
        return (
          <div
            key={banner.id}
            role={banner.tone === 'CRITICAL' ? 'alert' : 'status'}
            className={cn('flex items-start gap-3 rounded-[14px] border px-4 py-3', tone.classes)}
          >
            <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-semibold">{banner.title}</p>
              <p className="mt-0.5 whitespace-pre-line text-ink/80 dark:text-ink/90">{banner.body}</p>
              {banner.link ? (
                isExternal ? (
                  <a
                    href={banner.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1.5 inline-block text-xs font-semibold underline underline-offset-2"
                  >
                    {banner.linkLabel || 'Learn more'}
                  </a>
                ) : (
                  <Link to={banner.link} className="mt-1.5 inline-block text-xs font-semibold underline underline-offset-2">
                    {banner.linkLabel || 'Learn more'}
                  </Link>
                )
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => dismiss(banner.id)}
              className="grid h-7 w-7 shrink-0 place-items-center rounded-lg transition hover:bg-black/5 dark:hover:bg-white/10"
              aria-label={`Dismiss announcement: ${banner.title}`}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
