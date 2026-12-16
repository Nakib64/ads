"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getAdsterraConfig } from "@/lib/ad-config";
import type { TelemetryEventPayload } from "@/lib/telemetry-types";
import {
  CalculationGame,
  type CalculationGameHandle,
} from "@/components/CalculationGame";
import {
  VastVideoModal,
  type VastFinishResult,
  type VastVideoModalHandle,
} from "@/components/VastVideoModal";
import {
  AdsterraBannerSlot,
  AdsterraPostAdManager,
} from "@/components/AdsterraPostAdManager";

export function GamingArenaShell() {
  const config = useMemo(() => getAdsterraConfig(), []);
  const [boostSecondsRemaining, setBoostSecondsRemaining] = useState(0);

  // Activate Popunder & Social Bar immediately from load ("all-time" monetization)
  const [postAdsActivated, setPostAdsActivated] = useState(true);
  const [postAdsActivationCount, setPostAdsActivationCount] = useState(1);
  const [activeAdCount, setActiveAdCount] = useState(0);
  const [lastVastOutcome, setLastVastOutcome] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const topBanner = config.banners[0] ?? null;
  const lowerBanners = useMemo(() => config.banners.slice(1), [config.banners]);

  const sessionIdRef = useRef<string>("");
  const vastModalRef = useRef<VastVideoModalHandle>(null);
  const calcGameRef = useRef<CalculationGameHandle>(null);

  const bonusMultiplier = boostSecondsRemaining > 0 ? 2 : 1;
  const isBoostActive = boostSecondsRemaining > 0;

  const getSessionId = useCallback(() => {
    if (!sessionIdRef.current) {
      sessionIdRef.current = `sess_${Date.now()}_${Math.random()
        .toString(36)
        .slice(2, 8)}`;
    }
    return sessionIdRef.current;
  }, []);

  useEffect(() => {
    if (!isBoostActive) return;
    const timer = window.setInterval(() => {
      setBoostSecondsRemaining((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isBoostActive]);

  const sendTelemetry = useCallback(
    (payload: Omit<TelemetryEventPayload, "sessionId">) => {
      const fullPayload: TelemetryEventPayload = {
        ...payload,
        sessionId: getSessionId(),
      };
      fetch("/api/telemetry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fullPayload),
        keepalive: true,
      }).catch(() => {
        // Ignore non-blocking telemetry transport failures
      });
    },
    [getSessionId]
  );

  const handleTriggerVast = useCallback((reason: "boost" | "revive") => {
    setStatusMessage(null);
    vastModalRef.current?.triggerAd(reason);
  }, []);

  const handleAdFinished = useCallback((result: VastFinishResult) => {
    setLastVastOutcome(result.outcome);

    if (result.outcome === "completed") {
      setBoostSecondsRemaining(120);
      calcGameRef.current?.grantAdBonus(50, result.reason === "revive");
      setStatusMessage("+50 Bonus & 2× Score unlocked");
    } else if (result.outcome === "skipped") {
      setStatusMessage("Video skipped");
    } else if (result.outcome === "blocked") {
      setStatusMessage("Video ad blocked");
    } else {
      setStatusMessage("Ad unavailable");
    }

    if (result.outcome !== "blocked") {
      setPostAdsActivated(true);
      setPostAdsActivationCount((c) => c + 1);
    }
  }, []);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 py-6 sm:px-6">
      {topBanner && (
        <div className="neu-surface rounded-3xl p-3">
          <AdsterraBannerSlot unit={topBanner} onTelemetry={sendTelemetry} />
        </div>
      )}

      <section className="neu-surface flex flex-col justify-between gap-4 rounded-3xl p-5 sm:flex-row sm:items-center">
        <h1 className="text-2xl font-black tracking-tight text-slate-800 sm:text-3xl">
          Calculation Arena
        </h1>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => handleTriggerVast("boost")}
            className="neu-btn-amber inline-flex items-center justify-center gap-2 rounded-2xl px-5 py-3 text-sm font-extrabold cursor-pointer"
          >
            <span>▶ Trigger VAST Video Ad (+50 Bonus)</span>
          </button>

          <button
            type="button"
            onClick={() => handleTriggerVast("boost")}
            className="neu-btn inline-flex items-center justify-center gap-1.5 rounded-2xl px-4 py-3 text-xs font-extrabold text-slate-700 cursor-pointer"
          >
            <span>+ Run Another Ad</span>
            {activeAdCount > 0 && (
              <span className="font-mono text-emerald-600">
                ({activeAdCount}/4)
              </span>
            )}
          </button>
        </div>
      </section>

      {statusMessage && (
        <div
          role="status"
          className="neu-inset rounded-2xl px-4 py-3 text-xs font-bold text-emerald-700"
        >
          {statusMessage}
        </div>
      )}

      <CalculationGame
        ref={calcGameRef}
        bonusMultiplier={bonusMultiplier}
        boostSecondsRemaining={boostSecondsRemaining}
        onTriggerVastBonus={handleTriggerVast}
        onTelemetry={sendTelemetry}
      />

      <AdsterraPostAdManager
        config={config}
        activated={postAdsActivated}
        activationCount={postAdsActivationCount}
        lastVastOutcome={lastVastOutcome}
        secondaryBanners={lowerBanners}
        onTelemetry={sendTelemetry}
      />

      <VastVideoModal
        ref={vastModalRef}
        config={config}
        onTelemetry={sendTelemetry}
        onAdFinished={handleAdFinished}
        onOpenCountChange={setActiveAdCount}
      />
    </div>
  );
}
