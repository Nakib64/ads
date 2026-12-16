"use client";

import { useCallback, useEffect, useState } from "react";
import type { TelemetryKPIs } from "@/lib/telemetry-types";

export default function AnalyticsPage() {
  const [kpis, setKpis] = useState<TelemetryKPIs | null>(null);
  const [loading, setLoading] = useState(true);
  const [resetting, setResetting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const res = await fetch("/api/telemetry", { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as TelemetryKPIs;
        setKpis(json);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    const timer = window.setInterval(loadData, 4000);
    return () => window.clearInterval(timer);
  }, [loadData]);

  const handleReset = async () => {
    setResetting(true);
    try {
      await fetch("/api/telemetry", { method: "DELETE" });
      await loadData();
    } finally {
      setResetting(false);
    }
  };

  const funnelSteps = kpis
    ? [
        { label: "VAST Requests", count: kpis.vastRequests, color: "bg-sky-500" },
        { label: "Impressions", count: kpis.vastImpressions, color: "bg-cyan-500" },
        { label: "Starts (0%)", count: kpis.vastStarts, color: "bg-teal-500" },
        { label: "First Quartile (25%)", count: kpis.vastQuartile25, color: "bg-emerald-500" },
        { label: "Midpoint (50%)", count: kpis.vastQuartile50, color: "bg-lime-500" },
        { label: "Third Quartile (75%)", count: kpis.vastQuartile75, color: "bg-amber-500" },
        { label: "Complete (100%)", count: kpis.vastCompletes, color: "bg-emerald-600" },
      ]
    : [];

  const maxFunnel = Math.max(1, ...funnelSteps.map((s) => s.count));

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-6 sm:px-6">
      <div className="neu-surface flex flex-wrap items-center justify-between gap-3 rounded-3xl p-5">
        <h1 className="text-2xl font-black text-slate-800">
          Telemetry
        </h1>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={loadData}
            className="neu-btn rounded-xl px-4 py-2 text-xs font-bold text-slate-700 cursor-pointer"
          >
            Refresh
          </button>
          <button
            type="button"
            onClick={handleReset}
            disabled={resetting}
            className="neu-btn rounded-xl px-4 py-2 text-xs font-bold text-rose-600 disabled:opacity-50 cursor-pointer"
          >
            {resetting ? "Resetting..." : "Reset"}
          </button>
        </div>
      </div>

      {loading && !kpis ? (
        <div className="neu-card rounded-3xl p-8 text-center text-sm font-semibold text-slate-500">
          Loading...
        </div>
      ) : kpis ? (
        <>
          {/* Top KPI Grid */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="neu-card rounded-2xl p-5">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                VAST Completion Rate
              </div>
              <div className="mt-1.5 font-mono text-3xl font-black text-emerald-600">
                {kpis.completionRatePercent}%
              </div>
              <div className="mt-1 font-mono text-xs text-slate-500">
                {kpis.vastCompletes}/{kpis.vastStarts} • {kpis.vastSkips} skips
              </div>
            </div>

            <div className="neu-card rounded-2xl p-5">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Avg Watch Time
              </div>
              <div className="mt-1.5 font-mono text-3xl font-black text-amber-600">
                {kpis.avgActiveWatchTimeSec}s
              </div>
              <div className="mt-1 font-mono text-xs text-slate-500">
                Viewable: {kpis.viewabilityRatePercent}%
              </div>
            </div>

            <div className="neu-card rounded-2xl p-5">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Popunder / Social Bar
              </div>
              <div className="mt-1.5 font-mono text-3xl font-black text-sky-600">
                {kpis.popundersArmed} / {kpis.socialBarsLoaded}
              </div>
              <div className="mt-1 font-mono text-xs text-slate-500">
                {kpis.popunderClickSignals} clicks • {kpis.adBlockDetections} blocked
              </div>
            </div>

            <div className="neu-card rounded-2xl p-5">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Calculations
              </div>
              <div className="mt-1.5 font-mono text-3xl font-black text-slate-800">
                {kpis.correctCalculations}/{kpis.totalCalculations}
              </div>
              <div className="mt-1 font-mono text-xs text-slate-500">
                {kpis.accuracyPercent}% • {kpis.avgSolveTimeMs}ms • +{kpis.totalBonusPointsAwarded}
              </div>
            </div>
          </div>

          {/* VAST Quartile Funnel */}
          <div className="neu-surface rounded-3xl p-6">
            <h2 className="text-base font-extrabold text-slate-800">
              VAST Funnel
            </h2>

            <div className="mt-4 space-y-3">
              {funnelSteps.map((step) => {
                const widthPct = Math.round((step.count / maxFunnel) * 100);
                return (
                  <div
                    key={step.label}
                    className="grid items-center gap-3 sm:grid-cols-[190px_1fr_60px]"
                  >
                    <span className="text-xs font-bold text-slate-600">
                      {step.label}
                    </span>
                    <div className="neu-inset h-3.5 w-full overflow-hidden rounded-full p-0.5">
                      <div
                        className={`h-full rounded-full ${step.color} transition-all duration-300`}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                    <span className="text-right font-mono text-xs font-bold text-slate-800">
                      {step.count}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Recent Event Stream */}
          <div className="neu-surface rounded-3xl p-6">
            <h2 className="text-base font-extrabold text-slate-800">
              Event Log
            </h2>
            <div className="mt-4 overflow-x-auto">
              {kpis.recentEvents.length === 0 ? (
                <p className="text-xs font-medium text-slate-500">No events yet.</p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-300/60 text-slate-500">
                      <th className="py-2 pr-3">Time</th>
                      <th className="py-2 pr-3">Event</th>
                      <th className="py-2 pr-3">Source</th>
                      <th className="py-2 pr-3">Metrics</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-300/40 font-mono">
                    {kpis.recentEvents.map((ev) => (
                      <tr key={ev.id} className="text-slate-700">
                        <td className="py-2 pr-3 text-slate-500">
                          {ev.timestamp.slice(11, 19)}
                        </td>
                        <td className="py-2 pr-3 font-bold text-emerald-700">
                          {ev.type}
                        </td>
                        <td className="py-2 pr-3 text-slate-600">
                          {ev.type === "game_answer"
                            ? "game"
                            : ev.isDemo
                            ? "demo"
                            : "live"}
                        </td>
                        <td className="py-2 pr-3 text-[11px] text-slate-500">
                          {ev.watchTimeMs !== undefined && `watch=${ev.watchTimeMs}ms `}
                          {ev.pointsEarned !== undefined && `pts=${ev.pointsEarned} `}
                          {ev.bonusPointsEarned !== undefined && `bonus=${ev.bonusPointsEarned} `}
                          {ev.responseTimeMs !== undefined && `solve=${ev.responseTimeMs}ms `}
                          {ev.errorMessage && `err=${ev.errorMessage}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
