'use client';

import React, { useState, useRef } from 'react';
import Link from 'next/link';

interface VerdictData {
  strategy: 'naive' | 'pessimistic' | 'optimistic' | 'constraint';
  concurrency: number;
  granted: number;
  conflicts: number;
  errors: number;
  oversell: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  retries: number;
  deadlocks: number;
  durationMs: number;
}

export default function ChaosLabPage() {
  const [strategy, setStrategy] = useState<'constraint' | 'pessimistic' | 'optimistic' | 'naive'>('constraint');
  const [concurrency, setConcurrency] = useState<number>(50);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [logs, setLogs] = useState<string[]>([]);
  const [verdict, setVerdict] = useState<VerdictData | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const consoleEndRef = useRef<HTMLDivElement>(null);

  const addLog = (msg: string) => {
    setLogs((prev) => [...prev, `[${new Date().toLocaleTimeString()}] ${msg}`]);
    setTimeout(() => {
      consoleEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 50);
  };

  const handleResetLab = async () => {
    try {
      addLog('Resetting lab event to clean state (1 seat on sale)...');
      const res = await fetch('/api/lab/reset', { method: 'POST' });
      if (!res.ok) throw new Error('Reset failed');
      const data = await res.json();
      addLog(`✓ ${data.message}`);
    } catch (err: any) {
      addLog(`✗ Error: ${err.message}`);
    }
  };

  const handleTriggerStampede = async () => {
    setIsRunning(true);
    setVerdict(null);
    setErrorMsg(null);
    setLogs([]);

    addLog(`Initiating stampede: ${concurrency} contenders targeting 1 seat with '${strategy}' strategy...`);

    try {
      const response = await fetch('/api/lab/stampede', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ strategy, concurrency }),
      });

      if (!response.ok) {
        throw new Error(`Stampede request failed: ${response.statusText}`);
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();

      if (!reader) {
        throw new Error('Unable to read stream from server');
      }

      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n\n');
        buffer = lines.pop() ?? '';

        for (const block of lines) {
          if (!block.trim()) continue;

          const matchEvent = block.match(/^event: (.*)$/m);
          const matchData = block.match(/^data: (.*)$/m);

          const eventName = matchEvent ? matchEvent[1].trim() : 'message';
          const eventDataStr = matchData ? matchData[1].trim() : '';

          if (eventDataStr) {
            try {
              const data = JSON.parse(eventDataStr);
              if (eventName === 'status') {
                addLog(data.message);
              } else if (eventName === 'verdict') {
                addLog(`✓ Stampede run complete in ${data.durationMs}ms`);
                setVerdict(data);
              } else if (eventName === 'error') {
                addLog(`✗ Error: ${data.message}`);
                setErrorMsg(data.message);
              }
            } catch {
              // Non-JSON SSE event data
            }
          }
        }
      }
    } catch (err: any) {
      setErrorMsg(err.message);
      addLog(`✗ Failed: ${err.message}`);
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <main className="w-full min-h-screen py-10 px-4 sm:px-6 md:px-8 max-w-[1160px] mx-auto">
      {/* 1px Brass sweep line during running stampede */}
      {isRunning && <div className="sweep-line w-full h-[2px] fixed top-16 left-0 z-50" />}

      {/* Header */}
      <div className="mb-8 border-b border-[var(--color-house-raised)] pb-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-[family-name:var(--font-register)] text-[var(--color-brass)] font-semibold uppercase tracking-widest mb-1">
            Contention Lab & Benchmarking
          </div>
          <h1 className="text-[32px] sm:text-[40px] font-semibold text-[var(--color-bone)] font-[family-name:var(--font-display)]">
            Chaos Lab
          </h1>
          <p className="text-[14px] text-[var(--color-bone-dim)] mt-1 font-[family-name:var(--font-interface)]">
            Stress-test row-level locking strategies against concurrent stampedes for a single seat
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={isRunning}
            onClick={handleResetLab}
            className="py-2 px-3 bg-[var(--color-house-raised)] hover:bg-[var(--color-house-sunk)] text-[var(--color-bone-dim)] hover:text-[var(--color-bone)] rounded-[var(--radius-sm)] border border-[var(--color-house-sunk)] text-[12px] font-[family-name:var(--font-interface)] transition-colors"
          >
            Reset Lab Event
          </button>
          <Link
            href="/"
            className="text-[13px] font-[family-name:var(--font-interface)] text-[var(--color-brass)] hover:underline"
          >
            ← Back to Performances
          </Link>
        </div>
      </div>

      {/* Interactive Controls Bar */}
      <section
        aria-label="Contention Experiment Controls"
        className="mb-8 p-6 bg-[var(--color-house-raised)] border border-[var(--color-house-sunk)] rounded-[var(--radius-hw)] shadow-xl flex flex-col md:flex-row md:items-end justify-between gap-6"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6 flex-1">
          {/* Strategy Selector */}
          <div>
            <label
              htmlFor="strategy-select"
              className="block text-[12px] font-[family-name:var(--font-register)] text-[var(--color-bone-dim)] uppercase tracking-wider mb-2 font-semibold"
            >
              Locking Strategy
            </label>
            <select
              id="strategy-select"
              value={strategy}
              disabled={isRunning}
              onChange={(e) => setStrategy(e.target.value as any)}
              className="w-full bg-[var(--color-house-sunk)] border border-[var(--color-house-raised)] text-[var(--color-bone)] rounded-[var(--radius-sm)] px-3 py-2 text-[14px] font-[family-name:var(--font-interface)] focus:outline-none focus:border-[var(--color-brass)]"
            >
              <option value="constraint">constraint (Partial Unique Index — Default)</option>
              <option value="pessimistic">pessimistic (SELECT ... FOR UPDATE)</option>
              <option value="optimistic">optimistic (Version + Conditional Update)</option>
              <option value="naive">naive (Deliberately Broken Race Condition)</option>
            </select>
          </div>

          {/* Concurrency Selector */}
          <div>
            <label
              htmlFor="concurrency-select"
              className="block text-[12px] font-[family-name:var(--font-register)] text-[var(--color-bone-dim)] uppercase tracking-wider mb-2 font-semibold"
            >
              Parallel Contenders
            </label>
            <div className="flex gap-2">
              {[50, 200, 500].map((c) => (
                <button
                  key={c}
                  type="button"
                  disabled={isRunning}
                  onClick={() => setConcurrency(c)}
                  className={`flex-1 py-2 px-3 rounded-[var(--radius-sm)] text-[13px] font-[family-name:var(--font-register)] font-bold transition-all ${
                    concurrency === c
                      ? 'bg-[var(--color-brass)] text-[var(--color-house)] shadow-md'
                      : 'bg-[var(--color-house-sunk)] text-[var(--color-bone-dim)] hover:text-[var(--color-bone)] border border-[var(--color-house-raised)]'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          {/* Seat Pool Size */}
          <div>
            <span className="block text-[12px] font-[family-name:var(--font-register)] text-[var(--color-bone-faint)] uppercase tracking-wider mb-2 font-semibold">
              Available Seats in Pool
            </span>
            <div className="py-2 px-3 bg-[var(--color-house-sunk)]/50 border border-[var(--color-house-raised)] rounded-[var(--radius-sm)] text-[13px] font-[family-name:var(--font-register)] text-[var(--color-brass)] font-bold">
              1 Seat (&quot;The Last Seat&quot;)
            </div>
          </div>
        </div>

        {/* Trigger Button */}
        <div>
          <button
            type="button"
            disabled={isRunning}
            onClick={handleTriggerStampede}
            className="w-full md:w-auto py-3 px-8 bg-[var(--color-brass)] hover:bg-[var(--color-brass-bright)] disabled:opacity-50 text-[var(--color-house)] font-[family-name:var(--font-interface)] font-bold rounded-[var(--radius-sm)] transition-all shadow-lg text-[14px]"
          >
            {isRunning ? 'Running Stampede…' : 'Trigger Stampede →'}
          </button>
        </div>
      </section>

      {/* The Verdict Block (AppFlow §8 & Design §10) */}
      {verdict && (
        <section
          aria-label="Experiment Verdict"
          className={`mb-8 p-6 sm:p-8 rounded-[var(--radius-hw)] border shadow-2xl transition-all duration-500 ${
            verdict.oversell > 0
              ? 'bg-[var(--color-danger)]/10 border-[var(--color-danger)]'
              : 'bg-[var(--color-ok)]/10 border-[var(--color-ok)]'
          }`}
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 pb-6 border-b border-white/10">
            <div>
              <div className="text-[12px] font-[family-name:var(--font-register)] text-[var(--color-bone-dim)] uppercase tracking-wider mb-1">
                Strategy Verdict: [{verdict.strategy}] under {verdict.concurrency} Contenders
              </div>
              <div className="flex items-center gap-3">
                <span
                  className={`text-[36px] sm:text-[44px] font-extrabold font-[family-name:var(--font-register)] ${
                    verdict.oversell > 0 ? 'text-[var(--color-danger)]' : 'text-[var(--color-ok)]'
                  }`}
                >
                  OVERSELL: {verdict.oversell}
                </span>
                {verdict.oversell === 0 ? (
                  <span className="px-2.5 py-1 rounded bg-[var(--color-ok)]/20 text-[var(--color-ok)] text-[12px] font-[family-name:var(--font-register)] font-bold">
                    Zero Contention Oversell Verified
                  </span>
                ) : (
                  <span className="px-2.5 py-1 rounded bg-[var(--color-danger)]/20 text-[var(--color-danger)] text-[12px] font-[family-name:var(--font-register)] font-bold">
                    Race Condition Exploited
                  </span>
                )}
              </div>
            </div>

            <div className="text-right text-[13px] font-[family-name:var(--font-register)] text-[var(--color-bone-dim)]">
              <div>Total Run Time: <strong className="text-[var(--color-bone)]">{verdict.durationMs}ms</strong></div>
              <div>Simulated Pool: <strong className="text-[var(--color-brass)]">1 Seat</strong></div>
            </div>
          </div>

          {/* Metric Matrix */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-4 pt-6 text-center">
            <div className="p-3 bg-[var(--color-house-sunk)] rounded-[var(--radius-sm)]">
              <div className="text-[11px] font-[family-name:var(--font-register)] text-[var(--color-bone-dim)] uppercase">
                Granted (Wins)
              </div>
              <div className="text-[24px] font-bold text-[var(--color-ok)] font-[family-name:var(--font-register)] mt-1">
                {verdict.granted}
              </div>
            </div>

            <div className="p-3 bg-[var(--color-house-sunk)] rounded-[var(--radius-sm)]">
              <div className="text-[11px] font-[family-name:var(--font-register)] text-[var(--color-bone-dim)] uppercase">
                Conflicts (409)
              </div>
              <div className="text-[24px] font-bold text-[var(--color-bone)] font-[family-name:var(--font-register)] mt-1">
                {verdict.conflicts}
              </div>
            </div>

            <div className="p-3 bg-[var(--color-house-sunk)] rounded-[var(--radius-sm)]">
              <div className="text-[11px] font-[family-name:var(--font-register)] text-[var(--color-bone-dim)] uppercase">
                5xx Errors
              </div>
              <div className="text-[24px] font-bold text-[var(--color-bone-dim)] font-[family-name:var(--font-register)] mt-1">
                {verdict.errors}
              </div>
            </div>

            <div className="p-3 bg-[var(--color-house-sunk)] rounded-[var(--radius-sm)]">
              <div className="text-[11px] font-[family-name:var(--font-register)] text-[var(--color-bone-dim)] uppercase">
                p50 Latency
              </div>
              <div className="text-[20px] font-bold text-[var(--color-brass)] font-[family-name:var(--font-register)] mt-1">
                {verdict.p50Ms}ms
              </div>
            </div>

            <div className="p-3 bg-[var(--color-house-sunk)] rounded-[var(--radius-sm)]">
              <div className="text-[11px] font-[family-name:var(--font-register)] text-[var(--color-bone-dim)] uppercase">
                p95 Latency
              </div>
              <div className="text-[20px] font-bold text-[var(--color-brass)] font-[family-name:var(--font-register)] mt-1">
                {verdict.p95Ms}ms
              </div>
            </div>

            <div className="p-3 bg-[var(--color-house-sunk)] rounded-[var(--radius-sm)]">
              <div className="text-[11px] font-[family-name:var(--font-register)] text-[var(--color-bone-dim)] uppercase">
                p99 Latency
              </div>
              <div className="text-[20px] font-bold text-[var(--color-brass)] font-[family-name:var(--font-register)] mt-1">
                {verdict.p99Ms}ms
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Monospace Lab Console (Design.md §10) */}
      <section aria-label="Console Telemetry Stream" className="rounded-[var(--radius-hw)] overflow-hidden border border-[var(--color-house-sunk)] shadow-2xl">
        <div className="bg-[var(--color-house-sunk)] px-4 py-2 flex items-center justify-between border-b border-[var(--color-house-raised)]">
          <div className="flex items-center gap-2 text-[12px] font-[family-name:var(--font-register)] text-[var(--color-bone-dim)]">
            <span className="w-2 h-2 rounded-full bg-[var(--color-brass)]" />
            <span>Telemetry Stream</span>
          </div>
          <span className="text-[11px] font-[family-name:var(--font-register)] text-[var(--color-bone-faint)]">
            SSE Connection
          </span>
        </div>

        <div className="p-4 bg-[var(--color-house-sunk)]/80 text-[13px] font-[family-name:var(--font-register)] text-[var(--color-bone)] min-h-[200px] max-h-[350px] overflow-y-auto flex flex-col gap-1.5">
          {logs.length === 0 ? (
            <span className="text-[var(--color-bone-faint)] italic">
              Select strategy and click &quot;Trigger Stampede&quot; to execute live contention benchmark…
            </span>
          ) : (
            logs.map((line, idx) => (
              <div
                key={idx}
                className={
                  line.includes('✓')
                    ? 'text-[var(--color-ok)]'
                    : line.includes('✗')
                    ? 'text-[var(--color-danger)]'
                    : 'text-[var(--color-bone)]'
                }
              >
                {line}
              </div>
            ))
          )}
          <div ref={consoleEndRef} />
        </div>
      </section>
    </main>
  );
}
