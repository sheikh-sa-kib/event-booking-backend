'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { clsx } from 'clsx';

interface UserSession {
  id: string;
  email: string;
  name: string;
  role: string;
}

export function Header() {
  const pathname = usePathname();
  const [health, setHealth] = useState<'up' | 'down' | 'checking'>('checking');
  const [user, setUser] = useState<UserSession | null>(null);

  // Poll /healthz every 30s
  useEffect(() => {
    let mounted = true;

    async function checkHealth() {
      try {
        const res = await fetch('/api/healthz', { cache: 'no-store' });
        if (!res.ok) throw new Error('Health check failed');
        const data = await res.json();
        if (mounted) {
          setHealth(data.db === 'up' && data.redis === 'up' ? 'up' : 'down');
        }
      } catch {
        if (mounted) setHealth('down');
      }
    }

    checkHealth();
    const timer = setInterval(checkHealth, 30000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, []);

  // Fetch /api/me on focus/mount
  useEffect(() => {
    let mounted = true;

    async function fetchUser() {
      try {
        const res = await fetch('/api/me', {
          credentials: 'include',
          cache: 'no-store',
        });
        if (res.ok) {
          const data = await res.json();
          if (mounted) setUser(data.user);
        } else {
          if (mounted) setUser(null);
        }
      } catch {
        if (mounted) setUser(null);
      }
    }

    fetchUser();
    window.addEventListener('focus', fetchUser);
    return () => {
      mounted = false;
      window.removeEventListener('focus', fetchUser);
    };
  }, []);

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
      setUser(null);
      window.location.reload();
    } catch {
      // ignore
    }
  };

  return (
    <>
      {/* Downtime Alert Banner per AppFlow.md §6.6 */}
      {health === 'down' && (
        <div className="w-full bg-[var(--color-danger)] text-[var(--color-house)] px-4 py-1.5 text-center text-[12px] font-semibold font-[family-name:var(--font-interface)]">
          Booking system is temporarily unavailable. Seat maps are read-only.
        </div>
      )}

      <header className="w-full border-b border-[var(--color-house-raised)] bg-[var(--color-house)]/90 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          {/* Brand */}
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center gap-2 group">
              <span className="font-[family-name:var(--font-marquee)] text-[22px] font-semibold text-[var(--color-bone)] group-hover:text-[var(--color-brass-bright)] transition-colors">
                SeatLock
              </span>
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-brass)] inline-block mt-1" />
            </Link>

            {/* Navigation links */}
            <nav className="hidden sm:flex items-center gap-5 text-[14px] font-[family-name:var(--font-interface)]">
              <Link
                href="/"
                className={clsx(
                  'transition-colors',
                  pathname === '/'
                    ? 'text-[var(--color-brass-bright)] font-semibold'
                    : 'text-[var(--color-bone-dim)] hover:text-[var(--color-bone)]'
                )}
              >
                Events
              </Link>
              <Link
                href="/lab"
                className={clsx(
                  'transition-colors flex items-center gap-1.5',
                  pathname === '/lab'
                    ? 'text-[var(--color-brass-bright)] font-semibold'
                    : 'text-[var(--color-bone-dim)] hover:text-[var(--color-bone)]'
                )}
              >
                <span>Chaos Lab</span>
                <span className="px-1.5 py-0.2 bg-[var(--color-velvet)] border border-[var(--color-brass-sunk)] text-[var(--color-brass-bright)] text-[10px] rounded-[var(--radius-hw)] font-[family-name:var(--font-register)]">
                  /lab
                </span>
              </Link>
              <Link
                href="/organizer"
                className={clsx(
                  'transition-colors',
                  pathname === '/organizer'
                    ? 'text-[var(--color-brass-bright)] font-semibold'
                    : 'text-[var(--color-bone-dim)] hover:text-[var(--color-bone)]'
                )}
              >
                Dashboard
              </Link>
            </nav>
          </div>

          {/* Right rail: Health dot + Auth status */}
          <div className="flex items-center gap-4 text-[13px] font-[family-name:var(--font-interface)]">
            {/* System health indicator */}
            <div className="flex items-center gap-1.5" title={`API Engine: ${health}`}>
              <span
                className={clsx(
                  'w-2 h-2 rounded-full inline-block transition-colors',
                  health === 'up' && 'bg-[var(--color-ok)] shadow-[0_0_8px_rgba(111,214,182,0.6)]',
                  health === 'down' && 'bg-[var(--color-danger)] shadow-[0_0_8px_rgba(226,87,76,0.6)]',
                  health === 'checking' && 'bg-[var(--color-warn)]'
                )}
              />
              <span className="hidden md:inline text-[11px] font-[family-name:var(--font-register)] text-[var(--color-bone-dim)]">
                {health === 'up' ? 'LIVE' : health === 'down' ? 'OFFLINE' : 'CHECKING'}
              </span>
            </div>

            {/* Auth / Profile */}
            {user ? (
              <div className="flex items-center gap-3">
                <span className="text-[var(--color-bone)] font-medium text-[13px] hidden sm:inline">
                  {user.name || user.email}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="px-2.5 py-1 text-[12px] text-[var(--color-bone-dim)] hover:text-[var(--color-bone)] border border-[var(--color-house-raised)] hover:border-[var(--color-bone-faint)] rounded-[var(--radius-hw)] transition-colors cursor-pointer"
                >
                  Sign out
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  href="/sign-in"
                  className="px-3 py-1.5 text-[13px] text-[var(--color-bone)] hover:text-[var(--color-brass-bright)] transition-colors"
                >
                  Sign in
                </Link>
                <Link
                  href="/sign-up"
                  className="px-3 py-1.5 bg-[var(--color-house-raised)] hover:bg-[var(--color-velvet)] border border-[var(--color-brass-sunk)] text-[var(--color-brass-bright)] text-[12px] font-semibold rounded-[var(--radius-hw)] transition-colors"
                >
                  Register
                </Link>
              </div>
            )}
          </div>
        </div>
      </header>
    </>
  );
}
