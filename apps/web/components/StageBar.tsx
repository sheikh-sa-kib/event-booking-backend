import React from 'react';

export function StageBar() {
  return (
    <div className="relative w-full max-w-4xl mx-auto flex flex-col items-center pt-2 pb-8 overflow-hidden select-none">
      {/* Curved brass arc representing the proscenium stage */}
      <div className="w-full relative flex items-center justify-center">
        <svg
          viewBox="0 0 800 64"
          className="w-full h-12 stroke-[var(--color-brass)] fill-none"
          preserveAspectRatio="none"
        >
          <path
            d="M 40 56 Q 400 12 760 56"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>

        {/* Stage label placed on top of the arc */}
        <div className="absolute top-2 px-6 py-0.5 bg-[var(--color-house)] border border-[var(--color-brass-sunk)] rounded-full">
          <span className="font-[family-name:var(--font-register)] text-[10px] uppercase tracking-[0.35em] text-[var(--color-brass-bright)] font-semibold">
            S T A G E
          </span>
        </div>
      </div>

      {/* Downward stage glow illuminating the auditorium */}
      <div className="absolute top-8 left-1/2 -translate-x-1/2 w-[85%] h-24 stage-glow pointer-events-none" />
    </div>
  );
}
