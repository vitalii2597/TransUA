'use client';

/**
 * Hero road strip: a Sprinter drives Ukraine → Scandinavia at night, with
 * passengers in the windows and a parcel on the roof (the two things TransUA
 * moves). Headlights light the road ahead and a sun-yellow light trail fills
 * the road behind it.
 *
 * The van, its headlight beam and the trail all live in ONE moving layer
 * (`.road-run`), so they can never drift apart: the trail always ends under the
 * van. The layer moves with a transform (GPU, no layout), and the lap duration
 * is derived from the strip width so the van keeps the same on-screen speed on
 * a phone and on a wide monitor. Wheels spin at the matching rate.
 * prefers-reduced-motion parks the van mid-road (see globals.css).
 */
import { useEffect, useRef, type CSSProperties } from 'react';

/** On-screen speed in px/s. */
const SPEED = 150;
/** Rendered van width in px (SVG viewBox is 100 wide). */
const VAN_W = 56;
/** Extra off-screen run after the van leaves, so laps don't start instantly. */
const GAP = 140;
/** The headlight beam (w-24) starts off-screen too, so it slides in. */
const BEAM_W = 96;
/** Wheel radius in px at VAN_W (8.5 viewBox units). */
const WHEEL_R = (8.5 * VAN_W) / 100;
/** One wheel turn per circumference travelled, so the wheels don't skid. */
const WHEEL_TURN_S = (2 * Math.PI * WHEEL_R) / SPEED;

function lapSeconds(width: number) {
  return Math.min(30, Math.max(3, (width + BEAM_W + VAN_W + GAP) / SPEED));
}

function SprinterVan() {
  return (
    <svg width={VAN_W} height={(VAN_W * 64) / 100} viewBox="0 0 100 64" fill="none" aria-hidden="true">
      {/* drawn facing left, mirrored to face its travel direction (right) */}
      <g transform="translate(100,0) scale(-1,1)">
        {/* ground shadow */}
        <ellipse cx="48" cy="57" rx="42" ry="3.5" fill="#000" opacity="0.35" />

        {/* cab (front, lower) */}
        <path d="M8,44 L8,28 Q8,22.5 13,20 L24,16 L24,44 Z" fill="#1d4ed8" />
        {/* cargo body (high roof) */}
        <rect x="24" y="12" width="62" height="32" rx="4" fill="#2563eb" />

        {/* parcel on the roof */}
        <g className="float-cargo">
          <rect x="50" y="3.5" width="15" height="9.5" rx="1" fill="#d8b384" />
          <rect x="50" y="3.5" width="15" height="9.5" rx="1" stroke="#b5895a" strokeWidth="0.8" />
          <line x1="57.5" y1="3.5" x2="57.5" y2="13" stroke="#b5895a" strokeWidth="0.8" />
          <rect x="55.5" y="6" width="4" height="2.4" rx="0.4" fill="#c79b6a" />
        </g>

        {/* windshield */}
        <path d="M12.5,28 Q12.5,24 16.5,21.5 L22,19.2 L22,28 Z" fill="#dbeafe" opacity="0.95" />
        {/* side windows, warm cabin light at night */}
        <rect x="28" y="16" width="16" height="10" rx="1.5" fill="#fef3c7" />
        <rect x="47" y="16" width="16" height="10" rx="1.5" fill="#fef3c7" />
        <rect x="66" y="16" width="14" height="10" rx="1.5" fill="#fef3c7" />
        {/* passengers */}
        <circle cx="36" cy="23" r="2.6" fill="#475569" />
        <circle cx="55" cy="23" r="2.6" fill="#475569" />
        <circle cx="73" cy="23" r="2.6" fill="#475569" />

        {/* belt line + rear door seam */}
        <rect x="24" y="33" width="62" height="2.4" fill="#1d4ed8" />
        <line x1="79" y1="12" x2="79" y2="44" stroke="#1d4ed8" strokeWidth="1" opacity="0.6" />

        {/* headlight, bumper, tail light */}
        <rect x="7.5" y="31" width="3.6" height="4.5" rx="1" fill="#fde68a" />
        <rect x="6" y="39" width="5" height="5" rx="1" fill="#0f172a" />
        <rect x="84.5" y="30" width="2.5" height="5" rx="0.8" fill="#ef4444" />

        {/* wheels */}
        {[26, 72].map((cx) => (
          <g key={cx}>
            <circle cx={cx} cy="47" r="8.5" fill="#1e293b" />
            <g className="wheel-spin">
              <circle cx={cx} cy="47" r="4.6" fill="#94a3b8" />
              <line x1={cx} y1="43" x2={cx} y2="51" stroke="#475569" strokeWidth="1.2" />
              <line x1={cx - 4} y1="47" x2={cx + 4} y2="47" stroke="#475569" strokeWidth="1.2" />
              <circle cx={cx} cy="47" r="1.6" fill="#e2e8f0" />
            </g>
          </g>
        ))}
      </g>
    </svg>
  );
}

/** Full-bleed night road for the dark hero: lane markings, light trail, the van. */
export function SprinterJourney() {
  const ref = useRef<HTMLDivElement>(null);

  // Keep the on-screen speed constant: lap time follows the strip width.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const apply = () => el.style.setProperty('--lap', `${lapSeconds(el.clientWidth).toFixed(2)}s`);
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const vars = {
    '--lap': '9s',
    '--van-w': `${VAN_W}px`,
    '--gap': `${GAP}px`,
    '--wheel-turn': `${WHEEL_TURN_S.toFixed(3)}s`,
  } as CSSProperties;

  return (
    <div ref={ref} className="road relative h-full w-full [overflow-x:clip]" style={vars} aria-hidden="true">
      {/* road edges + centre lane dashes (static: the camera stands still, the van moves) */}
      <div className="absolute inset-x-0 top-1 h-px bg-white/10" />
      <div className="absolute inset-x-0 bottom-1 h-px bg-white/10" />
      <div className="road-dashes absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2" />

      {/* everything that travels shares this one layer, so it stays in sync */}
      <div className="road-run absolute inset-0">
        {/* light trail: fills the road behind the van, ends under it */}
        <div className="road-trail absolute top-1/2 h-0.5 w-full -translate-y-1/2" />
        {/* headlight beam on the road ahead */}
        <div className="road-beam absolute -left-1 top-1/2 h-5 w-24 -translate-y-1/2" />
        {/* the van: its front bumper sits at the layer's left edge */}
        <div className="road-van absolute right-full">
          <div className="van-bob">
            <SprinterVan />
          </div>
        </div>
      </div>
    </div>
  );
}
