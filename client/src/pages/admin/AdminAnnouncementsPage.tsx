import { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { toast } from 'sonner';
import { AlertOctagon, AlertTriangle, BellRing, CheckCircle2, Mail, Megaphone, PanelTop, Send } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Alert } from '@/components/ui/Alert';
import { Dialog } from '@/components/ui/Dialog';
import { Input, Select, Textarea } from '@/components/ui/Field';
import { Switch } from '@/components/ui/Switch';
import { Pagination } from '@/components/ui/Pagination';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/States';
import {
  useAdminAnnouncements,
  useCreateAnnouncement,
  useEndAnnouncement,
  type AnnouncementInput,
} from '@/hooks/useAnnouncements';
import { formatDateTime, formatRelative } from '@/lib/format';
import { getErrorMessage } from '@/lib/errors';
import { cn } from '@/lib/utils';
import type { Announcement, AnnouncementAudience, AnnouncementTone } from '@/types';

const audiences: Array<{ value: AnnouncementAudience; label: string }> = [
  { value: 'ALL', label: 'Everyone' },
  { value: 'CUSTOMERS', label: 'All customers' },
  { value: 'AGENTS', label: 'Approved agents only' },
  { value: 'STAFF', label: 'Staff only' },
];

const tones: Array<{ value: AnnouncementTone; label: string }> = [
  { value: 'INFO', label: 'Information' },
  { value: 'SUCCESS', label: 'Good news' },
  { value: 'WARNING', label: 'Warning' },
  { value: 'CRITICAL', label: 'Critical' },
];

const tonePreview: Record<AnnouncementTone, { classes: string; icon: typeof Megaphone; badge: BadgeTone }> = {
  INFO: { classes: 'border-info/25 bg-info/10 text-info', icon: Megaphone, badge: 'info' },
  SUCCESS: { classes: 'border-success/25 bg-success/10 text-success', icon: CheckCircle2, badge: 'success' },
  WARNING: { classes: 'border-warning/30 bg-warning/10 text-warning', icon: AlertTriangle, badge: 'warning' },
  CRITICAL: { classes: 'border-danger/30 bg-danger/10 text-danger', icon: AlertOctagon, badge: 'danger' },
};

const empty: AnnouncementInput = {
  title: '',
  body: '',
  audience: 'CUSTOMERS',
  tone: 'INFO',
  link: '',
  linkLabel: '',
  sendInApp: true,
  showBanner: true,
  bannerEndsAt: '',
  sendEmail: false,
};

function audienceLabel(value: AnnouncementAudience) {
  return audiences.find((a) => a.value === value)?.label ?? value;
}

function EmailProgress({ announcement }: { announcement: Announcement }) {
  const { status, sent, total } = announcement.email;
  if (status === 'NONE') return <span className="text-xs text-subtle">—</span>;
  if (status === 'DONE') return <span className="text-xs text-ink">{sent.toLocaleString()} sent</span>;
  const percent = total ? Math.round((sent / total) * 100) : 0;
  return (
    <div className="min-w-[110px]">
      <p className="text-xs text-ink">
        {sent.toLocaleString()} / {total.toLocaleString()}
      </p>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-surface" aria-hidden="true">
        <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${Math.max(percent, 3)}%` }} />
      </div>
    </div>
  );
}

export function AdminAnnouncementsPage() {
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState<AnnouncementInput>(empty);
  const [errors, setErrors] = useState<Partial<Record<keyof AnnouncementInput, string>>>({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const listQuery = useAdminAnnouncements(page);
  const create = useCreateAnnouncement();
  const end = useEndAnnouncement();
  const sizes = listQuery.data?.audienceSizes;
  const recipientCount = sizes?.[draft.audience];

  const set = <K extends keyof AnnouncementInput>(key: K, value: AnnouncementInput[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const validate = () => {
    const next: typeof errors = {};
    if (draft.title.trim().length < 3) next.title = 'Give the announcement a title.';
    if (draft.body.trim().length < 5) next.body = 'Write the message people will read.';
    const link = draft.link?.trim();
    if (link && !(link.startsWith('/') && !link.startsWith('//')) && !link.startsWith('https://')) {
      next.link = 'Use an app path such as /dashboard/data, or an https:// address.';
    }
    if (!draft.sendInApp && !draft.showBanner && !draft.sendEmail) {
      next.sendInApp = 'Choose at least one way to deliver it.';
    }
    if (draft.showBanner && draft.bannerEndsAt && new Date(draft.bannerEndsAt).getTime() <= Date.now()) {
      next.bannerEndsAt = 'Pick a time in the future, or leave empty to show until you end it.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const send = async () => {
    setSubmitError(null);
    try {
      await create.mutateAsync({
        ...draft,
        title: draft.title.trim(),
        body: draft.body.trim(),
        link: draft.link?.trim() || undefined,
        linkLabel: draft.link?.trim() ? draft.linkLabel?.trim() || undefined : undefined,
        bannerEndsAt:
          draft.showBanner && draft.bannerEndsAt ? new Date(draft.bannerEndsAt).toISOString() : undefined,
      });
      toast.success('Announcement sent');
      setConfirmOpen(false);
      setDraft(empty);
      setPage(1);
    } catch (error) {
      setSubmitError(getErrorMessage(error));
    }
  };

  const endBanner = async (announcement: Announcement) => {
    try {
      await end.mutateAsync(announcement.id);
      toast.success('Banner ended');
    } catch (error) {
      toast.error(getErrorMessage(error));
    }
  };

  const preview = tonePreview[draft.tone];
  const PreviewIcon = preview.icon;
  const channels = [
    draft.sendInApp ? 'an in-app notification' : null,
    draft.showBanner ? 'a dashboard banner' : null,
    draft.sendEmail ? 'an email (verified addresses only)' : null,
  ].filter(Boolean);

  return (
    <>
      <Helmet>
        <title>Announcements — SubPlug operations</title>
      </Helmet>

      <PageHeader
        eyebrow="Operations"
        title="Announcements"
        description="Broadcast a message to customers, agents or staff as an in-app notification, a dashboard banner, or an email. Every broadcast is audit-logged."
      />

      <div className="mt-6 grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
        <Card>
          <CardHeader title="New announcement" description="Suspended and closed accounts never receive broadcasts." />
          <form
            className="space-y-4 p-5"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (validate()) {
                setSubmitError(null);
                setConfirmOpen(true);
              }
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                label="Send to"
                value={draft.audience}
                onChange={(event) => set('audience', event.target.value as AnnouncementAudience)}
                hint={recipientCount !== undefined ? `${recipientCount.toLocaleString()} active accounts` : undefined}
              >
                {audiences.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
              <Select label="Style" value={draft.tone} onChange={(event) => set('tone', event.target.value as AnnouncementTone)}>
                {tones.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </div>
            <Input
              label="Title"
              maxLength={120}
              placeholder="e.g. Scheduled maintenance tonight"
              value={draft.title}
              error={errors.title}
              onChange={(event) => set('title', event.target.value)}
            />
            <Textarea
              label="Message"
              rows={5}
              maxLength={2000}
              placeholder="What do people need to know?"
              value={draft.body}
              error={errors.body}
              hint={`${draft.body.length} / 2000`}
              onChange={(event) => set('body', event.target.value)}
            />
            <div className="grid gap-4 sm:grid-cols-[1.4fr_1fr]">
              <Input
                label="Link (optional)"
                placeholder="/dashboard/data or https://…"
                value={draft.link}
                error={errors.link}
                onChange={(event) => set('link', event.target.value)}
              />
              <Input
                label="Link text"
                maxLength={40}
                placeholder="Learn more"
                value={draft.linkLabel}
                disabled={!draft.link?.trim()}
                onChange={(event) => set('linkLabel', event.target.value)}
              />
            </div>

            <div className="space-y-3 rounded-2xl border border-line p-4">
              <Switch
                id="announce-inapp"
                label="In-app notification"
                description="Appears in each recipient's notification bell straight away."
                checked={draft.sendInApp}
                onCheckedChange={(checked) => set('sendInApp', checked)}
              />
              <Switch
                id="announce-banner"
                label="Dashboard banner"
                description="Shown at the top of the dashboard until it ends or the person dismisses it."
                checked={draft.showBanner}
                onCheckedChange={(checked) => set('showBanner', checked)}
              />
              {draft.showBanner ? (
                <Input
                  type="datetime-local"
                  label="Banner ends (optional)"
                  value={draft.bannerEndsAt}
                  error={errors.bannerEndsAt}
                  hint="Leave empty to show it until you end it below."
                  onChange={(event) => set('bannerEndsAt', event.target.value)}
                />
              ) : null}
              <Switch
                id="announce-email"
                label="Email"
                description="Sent in the background to verified addresses, about 120 per minute."
                checked={draft.sendEmail}
                onCheckedChange={(checked) => set('sendEmail', checked)}
              />
              {errors.sendInApp ? <p className="text-xs font-medium text-danger">{errors.sendInApp}</p> : null}
            </div>

            <div className="flex justify-end">
              <Button type="submit" leftIcon={<Send className="h-4 w-4" />}>
                Review and send
              </Button>
            </div>
          </form>
        </Card>

        <Card className="h-fit">
          <CardHeader title="Preview" description="How the banner looks on the dashboard" />
          <div className="p-5">
            <div className={cn('flex items-start gap-3 rounded-2xl border px-4 py-3', preview.classes)}>
              <PreviewIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="min-w-0 text-sm">
                <p className="font-semibold">{draft.title.trim() || 'Your title'}</p>
                <p className="mt-0.5 whitespace-pre-line text-ink/80">{draft.body.trim() || 'Your message appears here.'}</p>
                {draft.link?.trim() ? (
                  <span className="mt-1.5 inline-block text-xs font-semibold underline underline-offset-2">
                    {draft.linkLabel?.trim() || 'Learn more'}
                  </span>
                ) : null}
              </div>
            </div>
            <ul className="mt-5 space-y-2 text-xs text-muted">
              <li className="flex items-center gap-2">
                <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                In-app notification: {draft.sendInApp ? 'yes' : 'no'}
              </li>
              <li className="flex items-center gap-2">
                <PanelTop className="h-3.5 w-3.5" aria-hidden="true" />
                Banner: {draft.showBanner ? (draft.bannerEndsAt ? `until ${formatDateTime(draft.bannerEndsAt)}` : 'until ended') : 'no'}
              </li>
              <li className="flex items-center gap-2">
                <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                Email: {draft.sendEmail ? 'yes' : 'no'}
              </li>
            </ul>
          </div>
        </Card>
      </div>

      <Card className="mt-6 overflow-hidden">
        <CardHeader title="Sent announcements" description="Newest first. Email counts update while sending." />
        {listQuery.isLoading && !listQuery.data ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-12 w-full" />
            ))}
          </div>
        ) : listQuery.isError ? (
          <ErrorState error={listQuery.error} title="Announcements could not load" onRetry={() => void listQuery.refetch()} />
        ) : listQuery.data?.announcements.length ? (
          <>
            <div className="table-wrap">
              <table className="table-base">
                <thead>
                  <tr>
                    <th scope="col">Announcement</th>
                    <th scope="col">Audience</th>
                    <th scope="col">In-app</th>
                    <th scope="col">Email</th>
                    <th scope="col">Banner</th>
                    <th scope="col">Sent</th>
                    <th scope="col"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {listQuery.data.announcements.map((a) => {
                    const bannerLive =
                      a.showBanner && a.status === 'ACTIVE' && (!a.bannerEndsAt || new Date(a.bannerEndsAt) > new Date());
                    return (
                      <tr key={a.id}>
                        <td>
                          <div className="flex items-center gap-2">
                            <Badge tone={tonePreview[a.tone].badge}>{a.tone.toLowerCase()}</Badge>
                            <p className="max-w-[260px] truncate text-xs font-semibold text-ink">{a.title}</p>
                          </div>
                          <p className="mt-0.5 max-w-[340px] truncate text-[11px] text-muted">{a.body}</p>
                        </td>
                        <td className="text-xs text-muted">{audienceLabel(a.audience)}</td>
                        <td className="text-xs text-ink">{a.sendInApp ? a.inAppRecipients.toLocaleString() : '—'}</td>
                        <td>
                          <EmailProgress announcement={a} />
                        </td>
                        <td>
                          {!a.showBanner ? (
                            <span className="text-xs text-subtle">—</span>
                          ) : bannerLive ? (
                            <Badge tone="success">Live</Badge>
                          ) : (
                            <Badge tone="neutral">Ended</Badge>
                          )}
                        </td>
                        <td className="whitespace-nowrap text-xs text-muted">
                          {formatRelative(a.createdAt)}
                          {a.createdByName ? <p className="text-[10px] text-subtle">by {a.createdByName}</p> : null}
                        </td>
                        <td className="text-right">
                          {bannerLive ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => void endBanner(a)}
                              isLoading={end.isPending && end.variables === a.id}
                            >
                              End banner
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination pagination={listQuery.data.pagination} onPageChange={setPage} />
          </>
        ) : (
          <EmptyState
            icon={Megaphone}
            title="No announcements yet"
            description="Your first broadcast will appear here with its delivery counts."
          />
        )}
      </Card>

      <Dialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!create.isPending) setConfirmOpen(open);
        }}
        title="Send this announcement?"
        description="It goes out immediately and cannot be recalled. A banner can be ended later."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmOpen(false)} disabled={create.isPending}>
              Cancel
            </Button>
            <Button onClick={() => void send()} isLoading={create.isPending} leftIcon={<Send className="h-4 w-4" />}>
              Send to {recipientCount?.toLocaleString() ?? '…'} {recipientCount === 1 ? 'person' : 'people'}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          {submitError ? <Alert variant="danger">{submitError}</Alert> : null}
          <p>
            <strong>{draft.title.trim()}</strong> will reach{' '}
            <strong>{audienceLabel(draft.audience).toLowerCase()}</strong> ({recipientCount?.toLocaleString() ?? '…'} active
            accounts) as {channels.join(', ')}.
          </p>
          {draft.sendEmail ? (
            <p className="text-xs text-muted">
              Emails go only to verified addresses and are sent in the background. You can follow progress in the list below.
            </p>
          ) : null}
        </div>
      </Dialog>
    </>
  );
}
