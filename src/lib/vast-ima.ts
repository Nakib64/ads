"use client";

export interface ImaAd {
  getAdId(): string;
  getTitle(): string;
  getDuration(): number;
  isSkippable(): boolean;
  getSkipTimeOffset(): number;
  getContentType(): string;
}

export interface ImaAdEvent {
  getAd(): ImaAd | null;
  type: string;
}

export interface ImaAdError {
  getMessage(): string;
  getErrorCode(): number;
  getVastErrorCode?(): number;
  getInnerError?(): Error | null;
}

export interface ImaAdErrorEvent {
  getError(): ImaAdError;
}

export interface ImaAdsManager {
  init(width: number, height: number, viewMode: string): void;
  start(): void;
  pause(): void;
  resume(): void;
  resize(width: number, height: number, viewMode: string): void;
  destroy(): void;
  getRemainingTime(): number;
  addEventListener(
    type: string,
    listener: (event: unknown) => void,
    useCapture?: boolean
  ): void;
}

export interface ImaAdsLoader {
  addEventListener(
    type: string,
    listener: (event: unknown) => void,
    useCapture?: boolean
  ): void;
  requestAds(adsRequest: ImaAdsRequest): void;
  contentComplete(): void;
  destroy(): void;
}

export interface ImaAdsRequest {
  adTagUrl?: string;
  adsResponse?: string;
  linearAdSlotWidth: number;
  linearAdSlotHeight: number;
  nonLinearAdSlotWidth: number;
  nonLinearAdSlotHeight: number;
  vastLoadTimeout?: number;
  forceNonLinearFullSlot?: boolean;
}

export interface ImaAdDisplayContainer {
  initialize(): void;
  destroy(): void;
}

export interface ImaAdsRenderingSettings {
  restoreCustomPlaybackStateOnAdBreakComplete: boolean;
  enablePreloading: boolean;
  loadVideoTimeout: number;
}

export interface GoogleImaNamespace {
  AdDisplayContainer: new (
    container: HTMLElement,
    videoElement?: HTMLVideoElement
  ) => ImaAdDisplayContainer;
  AdsLoader: new (container: ImaAdDisplayContainer) => ImaAdsLoader;
  AdsRequest: new () => ImaAdsRequest;
  AdsRenderingSettings: new () => ImaAdsRenderingSettings;
  AdsManagerLoadedEvent: {
    Type: {
      ADS_MANAGER_LOADED: string;
    };
  };
  AdErrorEvent: {
    Type: {
      AD_ERROR: string;
    };
  };
  AdEvent: {
    Type: {
      LOADED: string;
      IMPRESSION: string;
      STARTED: string;
      FIRST_QUARTILE: string;
      MIDPOINT: string;
      THIRD_QUARTILE: string;
      COMPLETE: string;
      SKIPPED: string;
      PAUSED: string;
      RESUMED: string;
      CLICK: string;
      USER_CLOSE: string;
      ALL_ADS_COMPLETED: string;
      VOLUME_CHANGED: string;
      VOLUME_MUTED: string;
    };
  };
  ViewMode: {
    NORMAL: string;
    FULLSCREEN: string;
  };
  settings?: {
    setVpaidMode(mode: number): void;
    setLocale(locale: string): void;
  };
  ImaSdkSettings?: {
    VpaidMode: {
      ENABLED: number;
      INSECURE: number;
      DISABLED: number;
    };
  };
}

declare global {
  interface Window {
    google?: {
      ima?: GoogleImaNamespace;
    };
  }
}

const IMA_SDK_URL = "https://imasdk.googleapis.com/js/sdkloader/ima3.js";
let imaLoadPromise: Promise<GoogleImaNamespace> | null = null;

/**
 * Loads the Google IMA HTML5 SDK once and returns window.google.ima.
 * Rejects cleanly if blocked by an ad blocker or network failure.
 */
export function loadImaSdk(timeoutMs = 12000): Promise<GoogleImaNamespace> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("IMA SDK requires browser environment"));
  }

  if (window.google?.ima) {
    return Promise.resolve(window.google.ima);
  }

  if (imaLoadPromise) {
    return imaLoadPromise;
  }

  imaLoadPromise = new Promise<GoogleImaNamespace>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${IMA_SDK_URL}"]`
    );

    const timer = window.setTimeout(() => {
      imaLoadPromise = null;
      reject(new Error("IMA_SDK_TIMEOUT"));
    }, timeoutMs);

    const finishSuccess = () => {
      window.clearTimeout(timer);
      if (window.google?.ima) {
        resolve(window.google.ima);
      } else {
        imaLoadPromise = null;
        reject(new Error("IMA_SDK_UNAVAILABLE"));
      }
    };

    const finishError = () => {
      window.clearTimeout(timer);
      imaLoadPromise = null;
      reject(new Error("IMA_SCRIPT_BLOCKED"));
    };

    if (existing) {
      existing.addEventListener("load", finishSuccess, { once: true });
      existing.addEventListener("error", finishError, { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = IMA_SDK_URL;
    script.async = true;
    script.addEventListener("load", finishSuccess, { once: true });
    script.addEventListener("error", finishError, { once: true });
    document.head.appendChild(script);
  });

  return imaLoadPromise;
}
