"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { buildResolvedVastUrl, type AdsterraConfig } from "@/lib/ad-config";
import {
  fetchAndParseVastClient,
  fireVastBeacons,
  type ParsedVastAd,
} from "@/lib/vast-parser";
import type { TelemetryEventPayload } from "@/lib/telemetry-types";

export type VastOutcome = "completed" | "skipped" | "error" | "blocked";

export interface VastFinishResult {
  outcome: VastOutcome;
  reason: "boost" | "revive";
  activeWatchMs: number;
  adDurationMs: number;
  quartilesReached: number;
  isDemo: boolean;
  errorMessage?: string;
}

export interface VastVideoModalHandle {
  triggerAd: (reason: "boost" | "revive", forceDemo?: boolean) => void;
}

interface VastVideoModalProps {
  config: AdsterraConfig;
  onTelemetry: (payload: Omit<TelemetryEventPayload, "sessionId">) => void;
  onAdFinished: (result: VastFinishResult) => void;
}

export const VastVideoModal = forwardRef<
  VastVideoModalHandle,
  VastVideoModalProps
>(function VastVideoModal({ config, onTelemetry, onAdFinished }, ref) {
  const [isOpen, setIsOpen] = useState(false);
  const [status, setStatus] = useState<
    | "idle"
    | "loading"
    | "playing"
    | "paused_hidden"
    | "direct_link"
    | "completed"
    | "skipped"
    | "error"
  >("idle");
  const [activeAd, setActiveAd] = useState<ParsedVastAd | null>(null);
  const [adTitle, setAdTitle] = useState("Sponsored Video");
  const [isMuted, setIsMuted] = useState(true);
  const [quartilePct, setQuartilePct] = useState(0);
  const [activeWatchMs, setActiveWatchMs] = useState(0);
  const [adDurationMs, setAdDurationMs] = useState(0);
  const [isViewable, setIsViewable] = useState(false);
  const [visibleRatio, setVisibleRatio] = useState(1);
  const [tabVisible, setTabVisible] = useState(true);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [directStarted, setDirectStarted] = useState(false);
  const [directSecondsLeft, setDirectSecondsLeft] = useState(10);

  const slotWrapperRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const runTokenRef = useRef(0);

  const activeRunRef = useRef<{
    active: boolean;
    reason: "boost" | "revive";
    isDemo: boolean;
    isPlaying: boolean;
    isPausedByVisibility: boolean;
    activeWatchMs: number;
    adDurationMs: number;
    quartilesReached: number;
    viewableFired: boolean;
    continuousVisibleMs: number;
    lastTickAt: number;
    finishedEmitted: boolean;
    firedImpression: boolean;
    firedStart: boolean;
    firedQ25: boolean;
    firedQ50: boolean;
    firedQ75: boolean;
    firedComplete: boolean;
  }>({
    active: false,
    reason: "boost",
    isDemo: false,
    isPlaying: false,
    isPausedByVisibility: false,
    activeWatchMs: 0,
    adDurationMs: 0,
    quartilesReached: 0,
    viewableFired: false,
    continuousVisibleMs: 0,
    lastTickAt: 0,
    finishedEmitted: false,
    firedImpression: false,
    firedStart: false,
    firedQ25: false,
    firedQ50: false,
    firedQ75: false,
    firedComplete: false,
  });

  const stopVideoElement = useCallback(() => {
    const vid = videoRef.current;
    if (vid) {
      try {
        vid.pause();
        vid.removeAttribute("src");
        vid.load();
      } catch {
        // ignore
      }
    }
  }, []);

  const finalizeRun = useCallback(
    (outcome: VastOutcome, errorMessage?: string) => {
      const run = activeRunRef.current;
      if (run.finishedEmitted) return;
      run.finishedEmitted = true;
      run.active = false;
      run.isPlaying = false;

      if (run.activeWatchMs > 0) {
        onTelemetry({
          type: "vast_watch_summary",
          isDemo: run.isDemo,
          watchTimeMs: Math.round(run.activeWatchMs),
          adDurationMs: run.adDurationMs,
          visibleRatio,
          tabVisible,
          metadata: {
            outcome,
            quartilesReached: run.quartilesReached,
            viewable: run.viewableFired,
          },
        });
      }

      onAdFinished({
        outcome,
        reason: run.reason,
        activeWatchMs: Math.round(run.activeWatchMs),
        adDurationMs: run.adDurationMs,
        quartilesReached: run.quartilesReached,
        isDemo: run.isDemo,
        errorMessage,
      });
    },
    [onAdFinished, onTelemetry, tabVisible, visibleRatio]
  );

  // Active-tab & viewport watch-time stopwatch + IAB 2s/50% viewability verifier
  useEffect(() => {
    if (!isOpen) return;

    const interval = window.setInterval(() => {
      const run = activeRunRef.current;
      if (!run.active || !run.isPlaying) {
        run.lastTickAt = performance.now();
        return;
      }

      const now = performance.now();
      const delta = Math.max(0, Math.min(500, now - (run.lastTickAt || now)));
      run.lastTickAt = now;

      const currentlyViewable = !document.hidden && visibleRatio >= 0.5;
      if (currentlyViewable) {
        run.activeWatchMs += delta;
        run.continuousVisibleMs += delta;
        setActiveWatchMs(Math.round(run.activeWatchMs));

        if (!run.viewableFired && run.continuousVisibleMs >= 2000) {
          run.viewableFired = true;
          setIsViewable(true);
          onTelemetry({
            type: "vast_viewable",
            isDemo: run.isDemo,
            watchTimeMs: Math.round(run.activeWatchMs),
            visibleRatio,
            tabVisible: true,
          });
        }
      } else {
        run.continuousVisibleMs = 0;
      }
    }, 200);

    return () => window.clearInterval(interval);
  }, [isOpen, onTelemetry, visibleRatio]);

  // Pause video automatically if user hides browser tab
  useEffect(() => {
    const handleVisibility = () => {
      const visible = !document.hidden;
      setTabVisible(visible);
      const run = activeRunRef.current;
      const vid = videoRef.current;
      if (!run.active || !vid || status === "direct_link") return;

      if (!visible && run.isPlaying) {
        try {
          vid.pause();
          run.isPausedByVisibility = true;
          run.isPlaying = false;
          setStatus("paused_hidden");
          if (activeAd?.trackingEvents.pause.length) {
            fireVastBeacons(activeAd.trackingEvents.pause);
          }
        } catch {
          // ignore
        }
      } else if (visible && run.isPausedByVisibility) {
        try {
          run.isPausedByVisibility = false;
          run.isPlaying = true;
          run.lastTickAt = performance.now();
          setStatus("playing");
          vid.play().catch(() => {});
          if (activeAd?.trackingEvents.resume.length) {
            fireVastBeacons(activeAd.trackingEvents.resume);
          }
        } catch {
          // ignore
        }
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [activeAd, status]);

  // IntersectionObserver tracking viewport visibility ratio
  useEffect(() => {
    const el = slotWrapperRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setVisibleRatio(entry.intersectionRatio);
        }
      },
      { threshold: [0, 0.25, 0.5, 0.75, 1] }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Direct Link fallback countdown when no video fill is available
  useEffect(() => {
    if (status !== "direct_link" || !directStarted) return;
    const timer = window.setInterval(() => {
      setDirectSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          activeRunRef.current.quartilesReached = 100;
          activeRunRef.current.activeWatchMs = 10000;
          setQuartilePct(100);
          setActiveWatchMs(10000);
          setStatus("completed");
          onTelemetry({
            type: "vast_complete",
            isDemo: false,
            watchTimeMs: 10000,
            adDurationMs: 10000,
            bonusPointsEarned: 50,
            metadata: { mode: "direct_link_fallback" },
          });
          finalizeRun("completed");
          return 0;
        }
        const next = prev - 1;
        setQuartilePct(Math.round(((10 - next) / 10) * 100));
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [directStarted, finalizeRun, onTelemetry, status]);

  // Start playback once an ad is resolved
  useEffect(() => {
    const vid = videoRef.current;
    if (!activeAd || !vid) return;

    vid.muted = isMuted;
    vid.currentTime = 0;
    vid.play().catch(() => {
      // Muted retry fallback if unmuted play was rejected
      if (!vid.muted) {
        vid.muted = true;
        setIsMuted(true);
        vid.play().catch(() => {});
      }
    });
  }, [activeAd, isMuted]);

  useEffect(() => {
    return () => stopVideoElement();
  }, [stopVideoElement]);

  const startResolvedAd = useCallback(
    (ad: ParsedVastAd, isDemo: boolean) => {
      const durMs = Math.max(1000, ad.durationSeconds * 1000);
      activeRunRef.current.isDemo = isDemo;
      activeRunRef.current.adDurationMs = durMs;
      setAdTitle(ad.adTitle || "Sponsored Video");
      setAdDurationMs(durMs);
      setActiveAd(ad);
      setStatus("playing");

      if (!activeRunRef.current.firedImpression) {
        activeRunRef.current.firedImpression = true;
        fireVastBeacons(ad.impressionUrls);
        onTelemetry({
          type: "vast_impression",
          isDemo,
          visibleRatio,
          tabVisible: !document.hidden,
        });
      }
    },
    [onTelemetry, visibleRatio]
  );

  const triggerAd = useCallback(
    (requestReason: "boost" | "revive", forceDemo = false) => {
      stopVideoElement();
      const token = ++runTokenRef.current;

      const slotEl = slotWrapperRef.current;
      const width = slotEl?.clientWidth || 640;
      const height = slotEl?.clientHeight || 360;

      const { url: vastUrl, isDemo } = buildResolvedVastUrl(
        config,
        width,
        height,
        forceDemo
      );

      activeRunRef.current = {
        active: true,
        reason: requestReason,
        isDemo,
        isPlaying: false,
        isPausedByVisibility: false,
        activeWatchMs: 0,
        adDurationMs: 0,
        quartilesReached: 0,
        viewableFired: false,
        continuousVisibleMs: 0,
        lastTickAt: performance.now(),
        finishedEmitted: false,
        firedImpression: false,
        firedStart: false,
        firedQ25: false,
        firedQ50: false,
        firedQ75: false,
        firedComplete: false,
      };

      setIsOpen(true);
      setStatus("loading");
      setActiveAd(null);
      setAdTitle("Sponsored Video");
      setIsMuted(true);
      setQuartilePct(0);
      setActiveWatchMs(0);
      setAdDurationMs(0);
      setIsViewable(false);
      setErrorText(null);
      setDirectStarted(false);
      setDirectSecondsLeft(10);

      if (!vastUrl) {
        setStatus("error");
        setErrorText("No VAST URL configured.");
        finalizeRun("error", "No VAST URL configured");
        return;
      }

      onTelemetry({
        type: "vast_request",
        isDemo,
        metadata: { reason: requestReason },
      });

      (async () => {
        // Step 1: Direct client-side VAST XML fetch (real browser IP, zero Google IMA bridge)
        const clientResult = await fetchAndParseVastClient(vastUrl);
        if (runTokenRef.current !== token) return;

        if (clientResult.ad) {
          startResolvedAd(clientResult.ad, isDemo);
          return;
        }

        // Step 2: Server-side VAST resolver fallback when live client request is blocked/403
        if (!isDemo) {
          try {
            const serverRes = await fetch("/api/resolve-vast", {
              cache: "no-store",
            });
            if (runTokenRef.current !== token) return;
            if (serverRes.ok) {
              const json = (await serverRes.json()) as {
                ok?: boolean;
                ad?: ParsedVastAd;
                reason?: string;
              };
              if (json.ok && json.ad?.mediaFileUrl) {
                startResolvedAd(json.ad, false);
                return;
              }
            }
          } catch {
            // Fall through to Step 3
          }
        }

        if (runTokenRef.current !== token) return;

        // Step 3: Optional Direct Link fallback if configured, otherwise report error
        if (config.hasDirectLink && config.directLinkUrl) {
          setAdTitle("Sponsored Task");
          setAdDurationMs(10000);
          setStatus("direct_link");
          return;
        }

        const errMsg = clientResult.error || "No VAST video fill";
        setStatus("error");
        setErrorText(errMsg);
        onTelemetry({
          type: "vast_error",
          isDemo,
          errorMessage: errMsg,
        });
        finalizeRun("error", errMsg);
      })();
    },
    [config, finalizeRun, onTelemetry, startResolvedAd, stopVideoElement]
  );

  useImperativeHandle(ref, () => ({ triggerAd }), [triggerAd]);

  const handleVideoLoadedMetadata = () => {
    const vid = videoRef.current;
    if (!vid || !Number.isFinite(vid.duration) || vid.duration <= 0) return;
    const realDurMs = Math.round(vid.duration * 1000);
    activeRunRef.current.adDurationMs = realDurMs;
    setAdDurationMs(realDurMs);
  };

  const handleVideoPlay = () => {
    const run = activeRunRef.current;
    if (!run.active) return;
    run.isPlaying = true;
    run.lastTickAt = performance.now();

    if (!run.firedStart && activeAd) {
      run.firedStart = true;
      fireVastBeacons(activeAd.trackingEvents.start);
      onTelemetry({
        type: "vast_start",
        isDemo: run.isDemo,
        adDurationMs: run.adDurationMs,
      });
    }
  };

  const handleVideoTimeUpdate = () => {
    const vid = videoRef.current;
    const run = activeRunRef.current;
    if (!vid || !activeAd || !run.active) return;
    if (!Number.isFinite(vid.duration) || vid.duration <= 0) return;

    const pct = (vid.currentTime / vid.duration) * 100;

    if (pct >= 25 && !run.firedQ25) {
      run.firedQ25 = true;
      run.quartilesReached = Math.max(run.quartilesReached, 25);
      setQuartilePct(25);
      fireVastBeacons(activeAd.trackingEvents.firstQuartile);
      onTelemetry({
        type: "vast_quartile_25",
        isDemo: run.isDemo,
        watchTimeMs: Math.round(run.activeWatchMs),
      });
    }

    if (pct >= 50 && !run.firedQ50) {
      run.firedQ50 = true;
      run.quartilesReached = Math.max(run.quartilesReached, 50);
      setQuartilePct(50);
      fireVastBeacons(activeAd.trackingEvents.midpoint);
      onTelemetry({
        type: "vast_quartile_50",
        isDemo: run.isDemo,
        watchTimeMs: Math.round(run.activeWatchMs),
      });
    }

    if (pct >= 75 && !run.firedQ75) {
      run.firedQ75 = true;
      run.quartilesReached = Math.max(run.quartilesReached, 75);
      setQuartilePct(75);
      fireVastBeacons(activeAd.trackingEvents.thirdQuartile);
      onTelemetry({
        type: "vast_quartile_75",
        isDemo: run.isDemo,
        watchTimeMs: Math.round(run.activeWatchMs),
      });
    }
  };

  const handleVideoEnded = () => {
    const run = activeRunRef.current;
    if (!run.active || !activeAd) return;

    run.isPlaying = false;
    run.quartilesReached = 100;
    setQuartilePct(100);
    setStatus("completed");

    if (!run.firedComplete) {
      run.firedComplete = true;
      fireVastBeacons(activeAd.trackingEvents.complete);
      onTelemetry({
        type: "vast_complete",
        isDemo: run.isDemo,
        watchTimeMs: Math.round(run.activeWatchMs),
        adDurationMs: run.adDurationMs,
        bonusPointsEarned: 50,
      });
    }
    finalizeRun("completed");
  };

  const handleVideoError = () => {
    const run = activeRunRef.current;
    if (!run.active) return;

    if (config.hasDirectLink && config.directLinkUrl) {
      run.isPlaying = false;
      setAdTitle("Sponsored Task");
      setAdDurationMs(10000);
      setStatus("direct_link");
      return;
    }

    const msg = "Video media failed to play";
    setStatus("error");
    setErrorText(msg);
    onTelemetry({
      type: "vast_error",
      isDemo: run.isDemo,
      errorMessage: msg,
    });
    finalizeRun("error", msg);
  };

  const handleVideoClick = () => {
    if (!activeAd) return;
    if (activeAd.clickTrackingUrls.length > 0) {
      fireVastBeacons(activeAd.clickTrackingUrls);
      onTelemetry({ type: "vast_click", isDemo: activeRunRef.current.isDemo });
    }
    if (activeAd.clickThroughUrl) {
      window.open(activeAd.clickThroughUrl, "_blank", "noopener,noreferrer");
    }
  };

  const handleOpenDirectLink = () => {
    if (!config.directLinkUrl) return;
    setDirectStarted(true);
    window.open(config.directLinkUrl, "_blank", "noopener,noreferrer");
  };

  const handleCloseModal = () => {
    runTokenRef.current += 1;
    if (
      status === "playing" ||
      status === "loading" ||
      status === "paused_hidden" ||
      status === "direct_link"
    ) {
      if (activeAd?.trackingEvents.skip.length) {
        fireVastBeacons(activeAd.trackingEvents.skip);
      }
      onTelemetry({
        type: "vast_skip",
        isDemo: activeRunRef.current.isDemo,
        watchTimeMs: Math.round(activeRunRef.current.activeWatchMs),
        adDurationMs: activeRunRef.current.adDurationMs,
      });
      finalizeRun("skipped");
    }
    stopVideoElement();
    setActiveAd(null);
    setIsOpen(false);
    setStatus("idle");
  };

  const progressSeconds = (activeWatchMs / 1000).toFixed(1);
  const totalSeconds =
    adDurationMs > 0 ? (adDurationMs / 1000).toFixed(1) : "--";

  return (
    <div
      aria-hidden={!isOpen}
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 transition-opacity duration-200 ${
        isOpen
          ? "pointer-events-auto bg-slate-900/45 opacity-100 backdrop-blur-sm"
          : "pointer-events-none opacity-0"
      }`}
    >
      <div className="neu-surface w-full max-w-2xl overflow-hidden rounded-3xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-5 py-3.5">
          <div className="truncate text-sm font-extrabold text-slate-800">
            {adTitle}
          </div>

          <div className="flex items-center gap-2">
            {status === "playing" && (
              <button
                type="button"
                onClick={() => setIsMuted((m) => !m)}
                className="neu-btn rounded-xl px-3 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
              >
                {isMuted ? "Unmute" : "Mute"}
              </button>
            )}
            <button
              type="button"
              onClick={handleCloseModal}
              className="neu-btn rounded-xl px-3.5 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
            >
              {status === "completed" ? "Claim & Continue →" : "Close"}
            </button>
          </div>
        </div>

        {/* Native Video Player Slot */}
        <div
          ref={slotWrapperRef}
          className="relative aspect-video w-full bg-slate-900"
        >
          <video
            ref={videoRef}
            src={activeAd?.mediaFileUrl ?? undefined}
            playsInline
            autoPlay
            muted={isMuted}
            onLoadedMetadata={handleVideoLoadedMetadata}
            onPlay={handleVideoPlay}
            onTimeUpdate={handleVideoTimeUpdate}
            onEnded={handleVideoEnded}
            onError={handleVideoError}
            onClick={handleVideoClick}
            className="h-full w-full cursor-pointer object-contain"
          />

          {status === "loading" && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-[#e8eef5]/85 text-center">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
            </div>
          )}

          {status === "paused_hidden" && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-900/75 text-center">
              <div className="neu-card rounded-2xl px-5 py-3 text-sm font-bold text-slate-800">
                Paused
              </div>
            </div>
          )}

          {status === "direct_link" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#e8eef5] p-6 text-center">
              <button
                type="button"
                onClick={handleOpenDirectLink}
                className="neu-btn-amber rounded-2xl px-6 py-3.5 text-sm font-extrabold cursor-pointer"
              >
                {directStarted
                  ? `Verifying (${directSecondsLeft}s)...`
                  : "Visit Sponsor (+50 Bonus)"}
              </button>
            </div>
          )}

          {status === "error" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#e8eef5]/95 p-6 text-center">
              <div className="text-sm font-extrabold text-rose-600">
                VAST Ad Unavailable
              </div>
              {errorText && (
                <p className="mt-1.5 max-w-md text-xs text-slate-600">
                  {errorText}
                </p>
              )}
              <button
                type="button"
                onClick={handleCloseModal}
                className="neu-btn mt-4 rounded-xl px-4 py-2 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Continue
              </button>
            </div>
          )}
        </div>

        {/* Real-time Watch-Time & Progress */}
        <div className="px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-4 font-mono text-slate-600">
              <span>
                <strong className="text-emerald-600">{progressSeconds}s</strong> /{" "}
                {totalSeconds}s
              </span>
              <span>
                <strong className="text-slate-800">{quartilePct}%</strong>
              </span>
              <span>
                {isViewable ? "Viewable" : `${Math.round(visibleRatio * 100)}%`}
              </span>
            </div>

            {status === "completed" && (
              <button
                type="button"
                onClick={handleCloseModal}
                className="neu-btn-emerald rounded-xl px-4 py-2 text-xs font-extrabold cursor-pointer"
              >
                Claim +50 Bonus &amp; Return to Game →
              </button>
            )}
          </div>

          <div className="neu-inset mt-3 h-2.5 w-full overflow-hidden rounded-full p-0.5">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-500 to-emerald-500 transition-all duration-300"
              style={{ width: `${quartilePct}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
});
