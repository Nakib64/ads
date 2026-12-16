"use client";

import { useEffect, useRef, useState } from "react";
import type { AdsterraBannerUnit, AdsterraConfig } from "@/lib/ad-config";
import type { TelemetryEventPayload } from "@/lib/telemetry-types";

declare global {
  interface Window {
    atOptions?: {
      key: string;
      format: string;
      height: number;
      width: number;
      params: Record<string, unknown>;
    };
  }
}

let bannerMountQueue: Promise<void> = Promise.resolve();

function enqueueBannerMount(task: () => Promise<void>): void {
  bannerMountQueue = bannerMountQueue.then(task).catch(() => {});
}

interface AdsterraBannerSlotProps {
  unit: AdsterraBannerUnit;
  onTelemetry: (payload: Omit<TelemetryEventPayload, "sessionId">) => void;
}

/**
 * Mounts one Adsterra atOptions banner sequentially so multiple banners on the page
 * never overwrite each other's global window.atOptions configuration.
 */
export function AdsterraBannerSlot({
  unit,
  onTelemetry,
}: AdsterraBannerSlotProps) {
  const slotRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const slotEl = slotRef.current;
    if (!slotEl || slotEl.dataset.loaded === "1") return;
    if (document.querySelector(`script[data-adsterra-banner="${unit.id}"]`)) {
      slotEl.dataset.loaded = "1";
      return;
    }

    slotEl.dataset.loaded = "1";

    enqueueBannerMount(
      () =>
        new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timeoutId);
            resolve();
          };
          const timeoutId = window.setTimeout(finish, 4000);

          if (unit.key) {
            window.atOptions = {
              key: unit.key,
              format: unit.format,
              height: unit.height,
              width: unit.width,
              params: {},
            };
          }

          const script = document.createElement("script");
          script.src = unit.scriptUrl;
          script.async = true;
          script.setAttribute("data-cfasync", "false");
          script.dataset.adsterraBanner = unit.id;
          script.onload = () => {
            onTelemetry({
              type: "banner_loaded",
              isDemo: false,
              metadata: {
                slotId: unit.id,
                dedicatedKey: unit.isDedicatedKey,
              },
            });
            window.setTimeout(finish, 150);
          };
          script.onerror = () => {
            onTelemetry({
              type: "adblock_detected",
              isDemo: false,
              errorMessage: `Adsterra ${unit.id} script blocked`,
            });
            finish();
          };
          slotEl.appendChild(script);
        })
    );
  }, [
    onTelemetry,
    unit.format,
    unit.height,
    unit.id,
    unit.isDedicatedKey,
    unit.key,
    unit.scriptUrl,
    unit.width,
  ]);

  return (
    <div className="neu-inset flex w-full justify-center overflow-x-auto rounded-2xl p-2">
      <div
        ref={slotRef}
        id={unit.containerId}
        className="flex items-center justify-center"
        style={{
          minWidth: `${unit.width}px`,
          minHeight: `${unit.height}px`,
        }}
      />
    </div>
  );
}

interface AdsterraPostAdManagerProps {
  config: AdsterraConfig;
  activated: boolean;
  activationCount: number;
  lastVastOutcome: string | null;
  secondaryBanners?: AdsterraBannerUnit[];
  onTelemetry: (payload: Omit<TelemetryEventPayload, "sessionId">) => void;
}

export function AdsterraPostAdManager({
  config,
  activated,
  activationCount,
  lastVastOutcome,
  secondaryBanners,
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
  const lastTrackedActivationRef = useRef(0);

  const bannersToRender = secondaryBanners ?? config.banners;

  const popunderState: "standby" | "arming" | "armed" | "blocked" | "demo_armed" =
    !activated
      ? "standby"
      : !config.hasLivePopunder
      ? "demo_armed"
      : popunderScriptStatus === "blocked"
      ? "blocked"
      : popunderScriptStatus === "loaded"
      ? "armed"
      : "arming";

  const socialBarState:
    | "standby"
    | "loading"
    | "loaded"
    | "blocked"
    | "demo_visible" = !activated
    ? "standby"
    : !config.hasLiveSocialBar
    ? "demo_visible"
    : socialBarScriptStatus === "blocked"
    ? "blocked"
    : socialBarScriptStatus === "loaded"
    ? "loaded"
    : "loading";

  const demoSocialDismissed = dismissedAtCount === activationCount;

  // Activate Popunder + Social Bar immediately on load (and keep telemetry synced across VAST runs)
  useEffect(() => {
    if (!activated || activationCount === 0) return;

    const isNewActivation = lastTrackedActivationRef.current !== activationCount;
    lastTrackedActivationRef.current = activationCount;

    // 1. Popunder Activation (All-Time)
    if (config.hasLivePopunder) {
      const existingPop = document.querySelector<HTMLScriptElement>(
        'script[data-adsterra-unit="popunder"]'
      );
      if (existingPop) {
        injectedPopunderRef.current = true;
        const state = existingPop.dataset.loadState;
        if (state === "loaded" || state === "blocked") {
          queueMicrotask(() => setPopunderScriptStatus(state));
        }
      } else if (!injectedPopunderRef.current) {
        injectedPopunderRef.current = true;
        const popScript = document.createElement("script");
        popScript.src = config.popunderScriptUrl;
        popScript.async = true;
        popScript.setAttribute("data-cfasync", "false");
        popScript.dataset.adsterraUnit = "popunder";
        popScript.onload = () => {
          popScript.dataset.loadState = "loaded";
          setPopunderScriptStatus("loaded");
          onTelemetry({
            type: "popunder_armed",
            isDemo: false,
            metadata: { triggerReason: lastVastOutcome ?? "page_load" },
          });
        };
        popScript.onerror = () => {
          popScript.dataset.loadState = "blocked";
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
        metadata: { triggerReason: lastVastOutcome ?? "page_load" },
      });
    }

    // 2. Social Bar Activation
    if (config.hasLiveSocialBar) {
      const existingSocial = document.querySelector<HTMLScriptElement>(
        'script[data-adsterra-unit="social-bar"]'
      );
      if (existingSocial) {
        injectedSocialBarRef.current = true;
        const state = existingSocial.dataset.loadState;
        if (state === "loaded" || state === "blocked") {
          queueMicrotask(() => setSocialBarScriptStatus(state));
        }
      } else if (!injectedSocialBarRef.current) {
        injectedSocialBarRef.current = true;
        const socialScript = document.createElement("script");
        socialScript.src = config.socialBarScriptUrl;
        socialScript.async = true;
        socialScript.setAttribute("data-cfasync", "false");
        socialScript.dataset.adsterraUnit = "social-bar";
        socialScript.onload = () => {
          socialScript.dataset.loadState = "loaded";
          setSocialBarScriptStatus("loaded");
          onTelemetry({
            type: "social_bar_loaded",
            isDemo: false,
            metadata: { triggerReason: lastVastOutcome ?? "page_load" },
          });
        };
        socialScript.onerror = () => {
          socialScript.dataset.loadState = "blocked";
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
        metadata: { triggerReason: lastVastOutcome ?? "page_load" },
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
              {popunderState === "arming" && "Arming..."}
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
              {socialBarState === "loading" && "Loading..."}
              {socialBarState === "loaded" && "Active"}
              {socialBarState === "demo_visible" && "Demo Active"}
              {socialBarState === "blocked" && "Blocked"}
            </div>
          </div>
        </div>

        {bannersToRender.length > 0 && (
          <div className="mt-4 flex flex-col gap-3">
            {bannersToRender.map((unit) => (
              <AdsterraBannerSlot
                key={unit.id}
                unit={unit}
                onTelemetry={onTelemetry}
              />
            ))}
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
