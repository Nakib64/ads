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
  loadImaSdk,
  type GoogleImaNamespace,
  type ImaAdDisplayContainer,
  type ImaAdErrorEvent,
  type ImaAdEvent,
  type ImaAdsLoader,
  type ImaAdsManager,
} from "@/lib/vast-ima";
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
  /**
   * Must be invoked directly inside a user click handler so
   * adDisplayContainer.initialize() retains browser user-activation.
   */
  triggerAd: (reason: "boost" | "revive", forceDemo?: boolean) => void;
}

interface VastVideoModalProps {
  config: AdsterraConfig;
  onTelemetry: (
    payload: Omit<TelemetryEventPayload, "sessionId">
  ) => void;
  onAdFinished: (result: VastFinishResult) => void;
}

export const VastVideoModal = forwardRef<VastVideoModalHandle, VastVideoModalProps>(
  function VastVideoModal({ config, onTelemetry, onAdFinished }, ref) {
    const [isOpen, setIsOpen] = useState(false);
    const [status, setStatus] = useState<
      "idle" | "loading" | "playing" | "paused_hidden" | "completed" | "skipped" | "error"
    >("idle");
    const [adTitle, setAdTitle] = useState("Sponsored Video");
    const [quartilePct, setQuartilePct] = useState(0);
    const [activeWatchMs, setActiveWatchMs] = useState(0);
    const [adDurationMs, setAdDurationMs] = useState(0);
    const [isViewable, setIsViewable] = useState(false);
    const [visibleRatio, setVisibleRatio] = useState(1);
    const [tabVisible, setTabVisible] = useState(true);
    const [errorText, setErrorText] = useState<string | null>(null);

    const slotWrapperRef = useRef<HTMLDivElement>(null);
    const adContainerRef = useRef<HTMLDivElement>(null);
    const videoRef = useRef<HTMLVideoElement>(null);

    const imaRef = useRef<GoogleImaNamespace | null>(null);
    const displayContainerRef = useRef<ImaAdDisplayContainer | null>(null);
    const adsLoaderRef = useRef<ImaAdsLoader | null>(null);
    const adsManagerRef = useRef<ImaAdsManager | null>(null);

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
    });

    const teardownAds = useCallback(() => {
      if (adsManagerRef.current) {
        try {
          adsManagerRef.current.destroy();
        } catch {
          // ignore
        }
        adsManagerRef.current = null;
      }
      if (adsLoaderRef.current) {
        try {
          adsLoaderRef.current.destroy();
        } catch {
          // ignore
        }
        adsLoaderRef.current = null;
      }
      if (displayContainerRef.current) {
        try {
          displayContainerRef.current.destroy();
        } catch {
          // ignore
        }
        displayContainerRef.current = null;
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

        const currentlyViewable =
          !document.hidden && visibleRatio >= 0.5;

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

    // Pause video ad automatically if user leaves/hides browser tab
    useEffect(() => {
      const handleVisibility = () => {
        const visible = !document.hidden;
        setTabVisible(visible);
        const run = activeRunRef.current;
        const manager = adsManagerRef.current;
        if (!run.active || !manager) return;

        if (!visible && run.isPlaying) {
          try {
            manager.pause();
            run.isPausedByVisibility = true;
            run.isPlaying = false;
            setStatus("paused_hidden");
          } catch {
            // ignore
          }
        } else if (visible && run.isPausedByVisibility) {
          try {
            manager.resume();
            run.isPausedByVisibility = false;
            run.isPlaying = true;
            run.lastTickAt = performance.now();
            setStatus("playing");
          } catch {
            // ignore
          }
        }
      };

      document.addEventListener("visibilitychange", handleVisibility);
      return () => document.removeEventListener("visibilitychange", handleVisibility);
    }, []);

    // IntersectionObserver tracking pixel ratio inside viewport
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

    // Preload IMA SDK softly on mount so triggerAd starts instantly on click
    useEffect(() => {
      loadImaSdk()
        .then((ima) => {
          imaRef.current = ima;
        })
        .catch(() => {
          // Will handle cleanly if user triggers ad
        });
      return () => teardownAds();
    }, [teardownAds]);

    const startImaRequest = useCallback(
      (
        ima: GoogleImaNamespace,
        displayContainer: ImaAdDisplayContainer,
        requestReason: "boost" | "revive",
        forceDemo: boolean
      ) => {
        const slotEl = adContainerRef.current;
        const width = slotEl?.clientWidth || 640;
        const height = slotEl?.clientHeight || 360;

        const { url: vastUrl, isDemo } = buildResolvedVastUrl(
          config,
          width,
          height,
          forceDemo
        );

        if (!vastUrl) {
          setStatus("error");
          setErrorText("No VAST URL configured and Demo Fallback is disabled.");
          finalizeRun("error", "No VAST URL configured");
          return;
        }

        activeRunRef.current.isDemo = isDemo;

        if (ima.settings && ima.ImaSdkSettings?.VpaidMode) {
          ima.settings.setVpaidMode(ima.ImaSdkSettings.VpaidMode.ENABLED);
        }

        const adsLoader = new ima.AdsLoader(displayContainer);
        adsLoaderRef.current = adsLoader;

        adsLoader.addEventListener(
          ima.AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED,
          (rawEvt) => {
            const evt = rawEvt as {
              getAdsManager: (
                content: HTMLVideoElement,
                settings?: unknown
              ) => ImaAdsManager;
            };
            const contentVideo = videoRef.current;
            if (!contentVideo) return;

            const renderingSettings = new ima.AdsRenderingSettings();
            renderingSettings.restoreCustomPlaybackStateOnAdBreakComplete = true;
            renderingSettings.enablePreloading = true;
            renderingSettings.loadVideoTimeout = 15000;

            const manager = evt.getAdsManager(contentVideo, renderingSettings);
            adsManagerRef.current = manager;

            manager.addEventListener(ima.AdEvent.Type.LOADED, (e) => {
              const ad = (e as ImaAdEvent).getAd();
              const durMs = Math.max(0, Math.round((ad?.getDuration() ?? 0) * 1000));
              setAdDurationMs(durMs);
              activeRunRef.current.adDurationMs = durMs;
              setAdTitle(ad?.getTitle() || "Video Ad");
            });

            manager.addEventListener(ima.AdEvent.Type.IMPRESSION, () => {
              onTelemetry({
                type: "vast_impression",
                isDemo,
                visibleRatio,
                tabVisible: !document.hidden,
              });
            });

            manager.addEventListener(ima.AdEvent.Type.STARTED, () => {
              const run = activeRunRef.current;
              run.isPlaying = true;
              run.lastTickAt = performance.now();
              setStatus("playing");
              setQuartilePct(0);
              onTelemetry({
                type: "vast_start",
                isDemo,
                adDurationMs: run.adDurationMs,
              });
            });

            manager.addEventListener(ima.AdEvent.Type.FIRST_QUARTILE, () => {
              activeRunRef.current.quartilesReached = Math.max(
                activeRunRef.current.quartilesReached,
                25
              );
              setQuartilePct(25);
              onTelemetry({
                type: "vast_quartile_25",
                isDemo,
                watchTimeMs: Math.round(activeRunRef.current.activeWatchMs),
              });
            });

            manager.addEventListener(ima.AdEvent.Type.MIDPOINT, () => {
              activeRunRef.current.quartilesReached = Math.max(
                activeRunRef.current.quartilesReached,
                50
              );
              setQuartilePct(50);
              onTelemetry({
                type: "vast_quartile_50",
                isDemo,
                watchTimeMs: Math.round(activeRunRef.current.activeWatchMs),
              });
            });

            manager.addEventListener(ima.AdEvent.Type.THIRD_QUARTILE, () => {
              activeRunRef.current.quartilesReached = Math.max(
                activeRunRef.current.quartilesReached,
                75
              );
              setQuartilePct(75);
              onTelemetry({
                type: "vast_quartile_75",
                isDemo,
                watchTimeMs: Math.round(activeRunRef.current.activeWatchMs),
              });
            });

            manager.addEventListener(ima.AdEvent.Type.COMPLETE, () => {
              const run = activeRunRef.current;
              run.quartilesReached = 100;
              run.isPlaying = false;
              setQuartilePct(100);
              setStatus("completed");
              onTelemetry({
                type: "vast_complete",
                isDemo,
                watchTimeMs: Math.round(run.activeWatchMs),
                adDurationMs: run.adDurationMs,
                bonusPointsEarned: 50,
              });
              finalizeRun("completed");
            });

            manager.addEventListener(ima.AdEvent.Type.SKIPPED, () => {
              const run = activeRunRef.current;
              run.isPlaying = false;
              setStatus("skipped");
              onTelemetry({
                type: "vast_skip",
                isDemo,
                watchTimeMs: Math.round(run.activeWatchMs),
                adDurationMs: run.adDurationMs,
              });
              finalizeRun("skipped");
            });

            manager.addEventListener(ima.AdEvent.Type.CLICK, () => {
              onTelemetry({ type: "vast_click", isDemo });
            });

            manager.addEventListener(ima.AdErrorEvent.Type.AD_ERROR, (errEvt) => {
              const errObj = (errEvt as ImaAdErrorEvent).getError?.();
              const baseMsg = errObj?.getMessage?.() ?? "VAST playback error";
              const code = errObj?.getErrorCode?.();
              const vastCode = errObj?.getVastErrorCode?.();
              const innerMsg = errObj?.getInnerError?.()?.message;
              const msg =
                code || vastCode
                  ? `[IMA ${code ?? "?"}${vastCode ? ` / VAST ${vastCode}` : ""}] ${baseMsg}${innerMsg ? ` (${innerMsg})` : ""}`
                  : baseMsg;
              setStatus("error");
              setErrorText(msg);
              onTelemetry({
                type: "vast_error",
                isDemo,
                errorMessage: msg,
              });
              finalizeRun("error", msg);
            });

            try {
              manager.init(width, height, ima.ViewMode.NORMAL);
              manager.start();
            } catch (err) {
              const msg =
                err instanceof Error ? err.message : "Failed to start AdsManager";
              setStatus("error");
              setErrorText(msg);
              onTelemetry({
                type: "vast_error",
                isDemo,
                errorMessage: msg,
              });
              finalizeRun("error", msg);
            }
          }
        );

        let attemptedDirectFetch = false;

        adsLoader.addEventListener(ima.AdErrorEvent.Type.AD_ERROR, (errEvt) => {
          const errObj = (errEvt as ImaAdErrorEvent).getError?.();
          const baseMsg = errObj?.getMessage?.() ?? "VAST tag request failed";
          const code = errObj?.getErrorCode?.();
          const vastCode = errObj?.getVastErrorCode?.();
          const innerMsg = errObj?.getInnerError?.()?.message;
          const msg =
            code || vastCode
              ? `[IMA ${code ?? "?"}${vastCode ? ` / VAST ${vastCode}` : ""}] ${baseMsg}${innerMsg ? ` (${innerMsg})` : ""}`
              : baseMsg;

          // If IMA bridge XHR failed with 1005 (e.g. VAST server rejects bridge preflight),
          // retry once via direct browser GET (retaining end-user IP & cookies) -> adsResponse
          if (!isDemo && code === 1005 && !attemptedDirectFetch) {
            attemptedDirectFetch = true;
            fetch(vastUrl, {
              method: "GET",
              credentials: "include",
              cache: "no-store",
            })
              .then(async (res) => {
                if (!res.ok) {
                  throw new Error(`HTTP ${res.status}`);
                }
                const xml = await res.text();
                if (!xml.includes("<VAST")) {
                  throw new Error("Invalid VAST XML response");
                }
                const retryReq = new ima.AdsRequest();
                retryReq.adsResponse = xml;
                retryReq.linearAdSlotWidth = width;
                retryReq.linearAdSlotHeight = height;
                retryReq.nonLinearAdSlotWidth = width;
                retryReq.nonLinearAdSlotHeight = Math.round(height * 0.3);
                retryReq.vastLoadTimeout = 20000;
                adsLoader.requestAds(retryReq);
              })
              .catch((fetchErr) => {
                const detail =
                  fetchErr instanceof Error ? fetchErr.message : "Direct fetch failed";
                const combined = `${msg} | Direct fetch: ${detail}`;
                setStatus("error");
                setErrorText(combined);
                onTelemetry({
                  type: "vast_error",
                  isDemo,
                  errorMessage: combined,
                });
                finalizeRun("error", combined);
              });
            return;
          }

          setStatus("error");
          setErrorText(msg);
          onTelemetry({
            type: "vast_error",
            isDemo,
            errorMessage: msg,
          });
          finalizeRun("error", msg);
        });

        const adsRequest = new ima.AdsRequest();
        adsRequest.linearAdSlotWidth = width;
        adsRequest.linearAdSlotHeight = height;
        adsRequest.nonLinearAdSlotWidth = width;
        adsRequest.nonLinearAdSlotHeight = Math.round(height * 0.3);
        adsRequest.vastLoadTimeout = 20000;

        onTelemetry({
          type: "vast_request",
          isDemo,
          metadata: { reason: requestReason },
        });

        if (isDemo) {
          fetch(vastUrl, { cache: "no-store" })
            .then(async (res) => {
              if (!res.ok) {
                throw new Error(`Demo VAST HTTP ${res.status}`);
              }
              return res.text();
            })
            .then((xml) => {
              adsRequest.adsResponse = xml;
              adsLoader.requestAds(adsRequest);
            })
            .catch((err) => {
              const msg =
                err instanceof Error ? err.message : "Failed to load demo VAST XML";
              setStatus("error");
              setErrorText(msg);
              onTelemetry({
                type: "vast_error",
                isDemo: true,
                errorMessage: msg,
              });
              finalizeRun("error", msg);
            });
          return;
        }

        adsRequest.adTagUrl = vastUrl;
        adsLoader.requestAds(adsRequest);
      },
      [config, finalizeRun, onTelemetry, visibleRatio]
    );

    const triggerAd = useCallback(
      (requestReason: "boost" | "revive", forceDemo = false) => {
        teardownAds();

        activeRunRef.current = {
          active: true,
          reason: requestReason,
          isDemo: forceDemo || !config.hasLiveVast,
          isPlaying: false,
          isPausedByVisibility: false,
          activeWatchMs: 0,
          adDurationMs: 0,
          quartilesReached: 0,
          viewableFired: false,
          continuousVisibleMs: 0,
          lastTickAt: performance.now(),
          finishedEmitted: false,
        };

        setIsOpen(true);
        setStatus("loading");
        setQuartilePct(0);
        setActiveWatchMs(0);
        setAdDurationMs(0);
        setIsViewable(false);
        setErrorText(null);

        const adContainer = adContainerRef.current;
        const contentVideo = videoRef.current;

        const cachedIma = window.google?.ima ?? imaRef.current;
        if (cachedIma && adContainer && contentVideo) {
          // Initialize synchronously inside click gesture!
          const dc = new cachedIma.AdDisplayContainer(adContainer, contentVideo);
          dc.initialize();
          displayContainerRef.current = dc;
          startImaRequest(cachedIma, dc, requestReason, forceDemo);
          return;
        }

        // Load IMA SDK dynamically if not cached yet
        loadImaSdk()
          .then((ima) => {
            imaRef.current = ima;
            if (!adContainerRef.current || !videoRef.current) return;
            const dc = new ima.AdDisplayContainer(
              adContainerRef.current,
              videoRef.current
            );
            dc.initialize();
            displayContainerRef.current = dc;
            startImaRequest(ima, dc, requestReason, forceDemo);
          })
          .catch((err) => {
            const msg =
              err instanceof Error ? err.message : "IMA_SCRIPT_BLOCKED";
            setStatus("error");
            setErrorText(
              "Google IMA SDK could not load."
            );
            onTelemetry({
              type: "adblock_detected",
              isDemo: forceDemo || !config.hasLiveVast,
              errorMessage: msg,
            });
            finalizeRun("blocked", msg);
          });
      },
      [
        config.hasLiveVast,
        finalizeRun,
        onTelemetry,
        startImaRequest,
        teardownAds,
      ]
    );

    useImperativeHandle(ref, () => ({ triggerAd }), [triggerAd]);

    const handleCloseModal = () => {
      if (status === "playing" || status === "loading") {
        finalizeRun("skipped");
      }
      teardownAds();
      setIsOpen(false);
      setStatus("idle");
    };

    const progressSeconds = (activeWatchMs / 1000).toFixed(1);
    const totalSeconds = adDurationMs > 0 ? (adDurationMs / 1000).toFixed(1) : "--";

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
          <div className="flex items-center justify-between px-5 py-3.5">
            <div className="text-sm font-extrabold text-slate-800">
              {adTitle}
            </div>

            <button
              type="button"
              onClick={handleCloseModal}
              className="neu-btn rounded-xl px-3.5 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
            >
              {status === "completed" ? "Claim & Continue →" : "Close"}
            </button>
          </div>

          {/* Video Player Slot (Always mounted for instant IMA initialization) */}
          <div
            ref={slotWrapperRef}
            className="relative aspect-video w-full bg-slate-900"
          >
            <video
              ref={videoRef}
              playsInline
              className="h-full w-full object-contain"
            />
            <div
              ref={adContainerRef}
              className="absolute inset-0 h-full w-full"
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
                  <strong className="text-emerald-600">{progressSeconds}s</strong> / {totalSeconds}s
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
  }
);
