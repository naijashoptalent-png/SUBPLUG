import { Phone, Tv, Wifi, Zap } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ServiceType } from '@/types';

const config: Record<ServiceType, { icon: typeof Phone; classes: string; label: string }> = {
  AIRTIME: { icon: Phone, classes: 'bg-svc-airtime', label: 'Airtime' },
  DATA: { icon: Wifi, classes: 'bg-svc-data', label: 'Mobile data' },
  ELECTRICITY: { icon: Zap, classes: 'bg-svc-power', label: 'Electricity' },
  CABLE: { icon: Tv, classes: 'bg-svc-cable', label: 'Cable TV' },
};

export function ServiceIcon({
  service,
  size = 'md',
  className,
}: {
  service: ServiceType;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const entry = config[service] ?? config.AIRTIME;
  const Icon = entry.icon;
  const sizeClasses = {
    sm: 'h-8 w-8 rounded-[9px]',
    md: 'h-10 w-10 rounded-[11px]',
    lg: 'h-12 w-12 rounded-[13px]',
  }[size];
  const iconClasses = { sm: 'h-3.5 w-3.5', md: 'h-4 w-4', lg: 'h-5 w-5' }[size];

  return (
    <span className={cn('grid shrink-0 place-items-center text-[#17200f] ring-1 ring-inset ring-black/10', sizeClasses, entry.classes, className)} title={entry.label}>
      <Icon className={iconClasses} strokeWidth={2.25} aria-hidden="true" />
      <span className="sr-only">{entry.label}</span>
    </span>
  );
}

export function serviceLabel(service: ServiceType) {
  return config[service]?.label ?? service;
}
