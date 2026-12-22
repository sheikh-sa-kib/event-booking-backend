'use client';

import React, { useEffect, useRef, useState } from 'react';

interface CountdownProps {
  expiresAt: string;
  serverTime: string;
  onExpire?: () => void;
  onUrgencyChange?: (urgency: 'calm' | 'warn' | 'danger') => void;
  className?: string;
}

export function Countdown({
  expiresAt,
  serverTime,
  onExpire,
  onUrgencyChange,
  className = '',
}: CountdownProps) {
  // Compute clockOffset = serverTime - Date.now() ONCE on mount
  const clockOffsetRef = useRef<number>(0);
  const initializedRef = useRef<boolean>(false);
  const onExpireCalledRef = useRef<boolean>(false);

  if (!initializedRef.current) {
    const sTime = new Date(serverTime).getTime();
    const cTime = Date.now();
    clockOffsetRef.current = Number.isNaN(sTime) ? 0 : sTime - cTime;
    initializedRef.current = true;
  }

  const computeRemaining = React.useCallback(() => {
    const target = new Date(expiresAt).getTime();
    const currentAdjusted = Date.now() + clockOffsetRef.current;
    return Math.max(0, Math.floor((target - currentAdjusted) / 1000));
  }, [expiresAt]);

  const [remainingSec, setRemainingSec] = useState<number>(computeRemaining);

  useEffect(() => {
    const interval = setInterval(() => {
      const remaining = computeRemaining();
      setRemainingSec(remaining);

      // Urgency notification
      if (remaining > 120) {
        onUrgencyChange?.('calm');
      } else if (remaining > 30) {
        onUrgencyChange?.('warn');
      } else {
        onUrgencyChange?.('danger');
      }

      if (remaining <= 0 && !onExpireCalledRef.current) {
        onExpireCalledRef.current = true;
        clearInterval(interval);
        onExpire?.();
      }
    }, 250);

    return () => clearInterval(interval);
  }, [computeRemaining, onExpire, onUrgencyChange]);

  const minutes = Math.floor(remainingSec / 60);
  const seconds = remainingSec % 60;
  const formatted = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  // Design.md §7: Urgency system
  // > 120s: bone
  // <= 120s: warn
  // <= 30s: danger
  let colorClass = 'text-[var(--color-bone)]';
  if (remainingSec <= 30) {
    colorClass = 'text-[var(--color-danger)]';
  } else if (remainingSec <= 120) {
    colorClass = 'text-[var(--color-warn)]';
  }

  return (
    <div
      className={`font-[family-name:var(--font-register)] font-semibold tracking-widest tabular-nums transition-colors duration-600 ${colorClass} ${className}`}
      aria-live="polite"
      aria-label={`${minutes} minutes and ${seconds} seconds remaining on hold`}
    >
      {formatted}
    </div>
  );
}
