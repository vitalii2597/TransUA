import { Flag } from '@/components/Flags';
import { NordicMountains } from '@/components/NordicMountains';

/**
 * Branded left panel for the auth split-layout (login / register).
 * Night-navy surface with the served-countries flags and the hero's fjord range.
 * Hidden on small screens; the form fills the width there.
 */
export function AuthAside({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="relative hidden overflow-hidden bg-night lg:flex lg:flex-col lg:justify-between lg:p-12 lg:text-white">
      {/* aurora glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-emerald-400/25 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-16 top-10 h-64 w-64 rounded-full bg-violet-500/20 blur-3xl"
      />

      <div className="relative flex items-center gap-1.5">
        <Flag code="ua" />
        <Flag code="pl" />
        <Flag code="se" />
        <Flag code="no" />
      </div>

      <div className="relative space-y-5">
        <h2 className="text-balance font-display text-3xl leading-tight">{title}</h2>
        <p className="max-w-sm text-base text-slate-300">{subtitle}</p>
      </div>

      {/* the same fjord range as the homepage hero, anchoring the panel */}
      <div className="relative -mx-12 -mb-12 h-40" aria-hidden="true">
        <NordicMountains night className="!h-full" />
      </div>
    </div>
  );
}
