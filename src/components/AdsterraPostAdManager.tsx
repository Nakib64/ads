"use client";

import { useEffect, useRef, useState } from "react";
import type { AdsterraConfig } from "@/lib/ad-config";
import type { TelemetryEventPayload } from "@/lib/telemetry-types";

interface AdsterraPostAdManagerProps {
  config: AdsterraConfig;
  activated: boolean;
  activationCount: number;
  lastVastOutcome: string | null;
  onTelemetry: (payload: Omit<TelemetryEventPayload, "sessionId">) => void;
}

export function AdsterraPostAdManager({
  config,
  activated,
  activationCount,
  lastVastOutcome,
  onTelemetry,
}: AdsterraPostAdManagerProps) {
  const [popunderScriptStatus, setPopunderScriptStatus] = useState<
    "idle" | "loaded" | "blocked"
  >("idle");
  const [socialBarScriptStatus, setSocialBarScriptStatus] = useState<
    "idle" | "loaded" | "blocked"
  >("idle");
  const [dismissedAtCount, setDismissedAtCount] = useState<number | null>(null);

  const injectedPopunderRef = useRef(false);
  const injectedSocialBarRef = useRef(false);
  const injectedBannerRef = useRef(false);
  const lastTrackedActivationRef = useRef(0);

  const popunderState: "standby" | "armed" | "blocked" | "demo_armed" =
    !activated
      ? "standby"
      : !config.hasLivePopunder
      ? "demo_armed"
      : popunderScriptStatus === "blocked"
      ? "blocked"
      : "armed";

  const socialBarState: "standby" | "loaded" | "blocked" | "demo_visible" =
    !activated
      ? "standby"
      : !config.hasLiveSocialBar
      ? "demo_visible"
      : socialBarScriptStatus === "blocked"
      ? "blocked"
      : "loaded";

  const demoSocialDismissed = dismissedAtCount === activationCount;

  // Inject optional Banner/Native ad slot cleanly if configured
  useEffect(() => {
    if (!config.hasLiveBanner || injectedBannerRef.current) return;
    if (document.querySelector('script[data-adsterra-unit="banner"]')) {
      injectedBannerRef.current = true;
      return;
    }

    injectedBannerRef.current = true;
    const script = document.createElement("script");
    script.src = config.bannerScriptUrl;
    script.async = true;
    script.dataset.adsterraUnit = "banner";
    script.onload = () => {
      onTelemetry({ type: "banner_loaded", isDemo: false });
    };
    script.onerror = () => {
      onTelemetry({
        type: "adblock_detected",
        isDemo: false,
        errorMessage: "Adsterra banner script blocked",
      });
    };
    document.body.appendChild(script);
  }, [config.bannerScriptUrl, config.hasLiveBanner, onTelemetry]);

  // Activate Popunder + Social Bar strictly AFTER VAST video ad completes/exits
  useEffect(() => {
    if (!activated || activationCount === 0) return;

    const isNewActivation = lastTrackedActivationRef.current !== activationCount;
    lastTrackedActivationRef.current = activationCount;

    // 1. Popunder Activation
    if (config.hasLivePopunder) {
      if (
        !injectedPopunderRef.current &&
        !document.querySelector('script[data-adsterra-unit="popunder"]')
      ) {
        injectedPopunderRef.current = true;
        const popScript = document.createElement("script");
        popScript.src = config.popunderScriptUrl;
        popScript.async = true;
        popScript.dataset.adsterraUnit = "popunder";
        popScript.onload = () => {
          setPopunderScriptStatus("loaded");
          onTelemetry({
            type: "popunder_armed",
            isDemo: false,
            metadata: { triggerReason: lastVastOutcome ?? "post_vast" },
          });
        };
        popScript.onerror = () => {
          setPopunderScriptStatus("blocked");
          onTelemetry({
            type: "adblock_detected",
            isDemo: false,
            errorMessage: "Popunder script blocked",
          });
        };
        document.body.appendChild(popScript);
      }
    } else if (isNewActivation) {
      onTelemetry({
        type: "popunder_armed",
        isDemo: true,
        metadata: { triggerReason: lastVastOutcome ?? "post_vast" },
      });
    }

    // 2. Social Bar Activation
    if (config.hasLiveSocialBar) {
      if (
        !injectedSocialBarRef.current &&
        !document.querySelector('script[data-adsterra-unit="social-bar"]')
      ) {
        injectedSocialBarRef.current = true;
        const socialScript = document.createElement("script");
        socialScript.src = config.socialBarScriptUrl;
        socialScript.async = true;
        socialScript.dataset.adsterraUnit = "social-bar";
        socialScript.onload = () => {
          setSocialBarScriptStatus("loaded");
          onTelemetry({
            type: "social_bar_loaded",
            isDemo: false,
            metadata: { triggerReason: lastVastOutcome ?? "post_vast" },
          });
        };
        socialScript.onerror = () => {
          setSocialBarScriptStatus("blocked");
          onTelemetry({
            type: "adblock_detected",
            isDemo: false,
            errorMessage: "Social Bar script blocked",
          });
        };
        document.body.appendChild(socialScript);
      }
    } else if (isNewActivation) {
      onTelemetry({
        type: "social_bar_loaded",
        isDemo: true,
        metadata: { triggerReason: lastVastOutcome ?? "post_vast" },
      });
    }
  }, [
    activated,
    activationCount,
    config.hasLivePopunder,
    config.hasLiveSocialBar,
    config.popunderScriptUrl,
    config.socialBarScriptUrl,
    lastVastOutcome,
    onTelemetry,
  ]);

  // Detect next real user click while Popunder is armed to record telemetry
  useEffect(() => {
    if (popunderState !== "armed" && popunderState !== "demo_armed") return;

    const handleNextClick = () => {
      onTelemetry({
        type: "popunder_click_detected",
        isDemo: popunderState === "demo_armed",
      });
    };

    window.addEventListener("click", handleNextClick, { once: true });
    return () => window.removeEventListener("click", handleNextClick);
  }, [popunderState, activationCount, onTelemetry]);

  return (
    <>
      <div className="neu-surface rounded-3xl p-4 sm:p-5">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="neu-card rounded-2xl px-4 py-3 text-xs">
            <div className="font-bold text-slate-500">VAST</div>
            <div className="mt-1 font-bold text-slate-800">
              {config.hasLiveVast ? "Live" : "Demo Ready"}
            </div>
          </div>

          <div className="neu-card rounded-2xl px-4 py-3 text-xs">
            <div className="font-bold text-slate-500">Popunder</div>
            <div
              className={`mt-1 font-bold ${
                popunderState === "armed" || popunderState === "demo_armed"
                  ? "text-emerald-600"
                  : popunderState === "blocked"
                  ? "text-rose-600"
                  : "text-slate-500"
              }`}
            >
              {popunderState === "standby" && "Standby"}
              {popunderState === "armed" && "Armed"}
              {popunderState === "demo_armed" && "Demo Armed"}
              {popunderState === "blocked" && "Blocked"}
            </div>
          </div>

          <div className="neu-card rounded-2xl px-4 py-3 text-xs">
            <div className="font-bold text-slate-500">Social Bar</div>
            <div
              className={`mt-1 font-bold ${
                socialBarState === "loaded" || socialBarState === "demo_visible"
                  ? "text-emerald-600"
                  : socialBarState === "blocked"
                  ? "text-rose-600"
                  : "text-slate-500"
              }`}
            >
              {socialBarState === "standby" && "Standby"}
              {socialBarState === "loaded" && "Active"}
              {socialBarState === "demo_visible" && "Demo Active"}
              {socialBarState === "blocked" && "Blocked"}
            </div>
          </div>
        </div>

        {config.hasLiveBanner && config.bannerContainerId && (
          <div className="mt-4 flex justify-center pt-2">
            <div id={config.bannerContainerId} />
          </div>
        )}
      </div>

      {socialBarState === "demo_visible" && !demoSocialDismissed && (
        <aside
          aria-label="Demo Social Bar Preview"
          className="neu-surface fixed right-4 bottom-4 z-40 w-64 max-w-[calc(100vw-2rem)] rounded-2xl p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-800">
              Social Bar Active
            </span>
            <button
              type="button"
              onClick={() => setDismissedAtCount(activationCount)}
              aria-label="Dismiss demo social bar"
              className="neu-btn rounded-lg px-2 py-0.5 text-xs font-bold text-slate-600 cursor-pointer"
            >
              ✕
            </button>
          </div>
        </aside>
      )}
    </>
  );
}
