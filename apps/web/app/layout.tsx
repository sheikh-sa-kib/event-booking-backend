import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'SeatLock — Contention-Proof Event Booking',
  description: 'Event booking system demonstrating database concurrency, row-level locking, and idempotency.',
};

import { Providers } from './providers';
import { Header } from '@/components/Header';

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400..700&family=Archivo:wght@400;500;600;700&family=Martian+Mono:wght@400;600&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen bg-[var(--color-house)] text-[var(--color-bone)] font-[family-name:var(--font-interface)] antialiased flex flex-col">
        <Providers>
          <Header />
          <main className="flex-1 w-full">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
