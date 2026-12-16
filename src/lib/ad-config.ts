export interface AdsterraConfig {
  vastTagUrl: string;
  popunderScriptUrl: string;
  socialBarScriptUrl: string;
  bannerScriptUrl: string;
  directLinkUrl: string;
  bannerContainerId: string;
  bannerKey: string;
  bannerWidth: number;
  bannerHeight: number;
  bannerFormat: "iframe" | "js";
  enableDemoFallback: boolean;
  hasLiveVast: boolean;
  hasLivePopunder: boolean;
  hasLiveSocialBar: boolean;
  hasLiveBanner: boolean;
  hasDirectLink: boolean;
}

/**
 * Validates that an external ad URL uses HTTPS (or protocol-relative // upgraded to https://)
 * or is a safe local /api/ path. Rejects javascript:, data:, or insecure schemes.
 */
export function sanitizeAdUrl(raw: string | undefined): string {
  const value = (raw ?? "").trim();
  if (!value) return "";

  if (value.startsWith("/api/")) {
    return value;
  }

  const normalized = value.startsWith("//") ? `https:${value}` : value;

  try {
    const parsed = new URL(normalized);
    if (parsed.protocol === "https:") {
      return parsed.toString();
    }
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return parsed.toString();
    }
    return "";
  } catch {
    return "";
  }
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const num = Number((raw ?? "").trim());
  if (Number.isFinite(num) && num > 0 && num <= 2000) {
    return Math.round(num);
  }
  return fallback;
}

function extractBannerKeyFromUrl(url: string): string {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname.split("/").filter(Boolean);
    const last = segments[segments.length - 1] ?? "";
    if (/^[a-f0-9]{24,64}$/i.test(last)) {
      return last;
    }
  } catch {
    // ignore
  }
  return "";
}

export function getAdsterraConfig(): AdsterraConfig {
  const vastTagUrl = sanitizeAdUrl(process.env.NEXT_PUBLIC_ADSTERRA_VAST_TAG_URL);
  const popunderScriptUrl = sanitizeAdUrl(
    process.env.NEXT_PUBLIC_ADSTERRA_POPUNDER_SCRIPT_URL
  );
  const socialBarScriptUrl = sanitizeAdUrl(
    process.env.NEXT_PUBLIC_ADSTERRA_SOCIAL_BAR_SCRIPT_URL
  );
  const bannerScriptUrl = sanitizeAdUrl(
    process.env.NEXT_PUBLIC_ADSTERRA_BANNER_SCRIPT_URL
  );
  const directLinkUrl = sanitizeAdUrl(
    process.env.NEXT_PUBLIC_ADSTERRA_DIRECT_LINK_URL
  );
  const bannerContainerId = (
    process.env.NEXT_PUBLIC_ADSTERRA_BANNER_CONTAINER_ID ?? ""
  )
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "");

  const explicitKey = (process.env.NEXT_PUBLIC_ADSTERRA_BANNER_KEY ?? "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "");
  const bannerKey = explicitKey || extractBannerKeyFromUrl(bannerScriptUrl);
  const bannerWidth = parsePositiveInt(
    process.env.NEXT_PUBLIC_ADSTERRA_BANNER_WIDTH,
    728
  );
  const bannerHeight = parsePositiveInt(
    process.env.NEXT_PUBLIC_ADSTERRA_BANNER_HEIGHT,
    90
  );
  const rawFormat = (process.env.NEXT_PUBLIC_ADSTERRA_BANNER_FORMAT ?? "iframe")
    .trim()
    .toLowerCase();
  const bannerFormat: "iframe" | "js" = rawFormat === "js" ? "js" : "iframe";

  const enableDemoFallback =
    (process.env.NEXT_PUBLIC_ENABLE_DEMO_FALLBACK ?? "true").toLowerCase() !==
    "false";

  return {
    vastTagUrl,
    popunderScriptUrl,
    socialBarScriptUrl,
    bannerScriptUrl,
    directLinkUrl,
    bannerContainerId,
    bannerKey,
    bannerWidth,
    bannerHeight,
    bannerFormat,
    enableDemoFallback,
    hasLiveVast: Boolean(vastTagUrl),
    hasLivePopunder: Boolean(popunderScriptUrl),
    hasLiveSocialBar: Boolean(socialBarScriptUrl),
    hasLiveBanner: Boolean(bannerScriptUrl),
    hasDirectLink: Boolean(directLinkUrl),
  };
}

/**
 * Resolves the active VAST URL (live Adsterra VAST tag or local /api/demo-vast XML endpoint)
 * and replaces standard VAST macros dynamically.
 */
export function buildResolvedVastUrl(
  config: AdsterraConfig,
  slotWidth: number,
  slotHeight: number,
  useDemoOverride = false
): { url: string; isDemo: boolean } {
  const isDemo = useDemoOverride || !config.vastTagUrl;
  if (isDemo && !config.enableDemoFallback && !useDemoOverride) {
    return { url: "", isDemo: false };
  }

  const origin =
    typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
  const pageUrl =
    typeof window !== "undefined" ? window.location.href : origin;
  const referrer = typeof document !== "undefined" ? document.referrer : "";

  const baseUrl = isDemo ? `${origin}/api/demo-vast` : config.vastTagUrl;

  const cacheBuster = `${Date.now()}${Math.floor(Math.random() * 100000)}`;
  const timestamp = String(Math.floor(Date.now() / 1000));

  const replacements: Record<string, string> = {
    "[CACHEBUSTER]": cacheBuster,
    "{CACHEBUSTER}": cacheBuster,
    "[RANDOM]": cacheBuster,
    "{RANDOM}": cacheBuster,
    "[TIMESTAMP]": timestamp,
    "{TIMESTAMP}": timestamp,
    "[WIDTH]": String(Math.round(slotWidth)),
    "{WIDTH}": String(Math.round(slotWidth)),
    "[HEIGHT]": String(Math.round(slotHeight)),
    "{HEIGHT}": String(Math.round(slotHeight)),
    "[PAGE_URL]": encodeURIComponent(pageUrl),
    "{PAGE_URL}": encodeURIComponent(pageUrl),
    "[REFERRER]": encodeURIComponent(referrer),
    "{REFERRER}": encodeURIComponent(referrer),
  };

  let resolved = baseUrl;
  for (const [macro, value] of Object.entries(replacements)) {
    resolved = resolved.split(macro).join(value);
  }

  if (isDemo) {
    const separator = resolved.includes("?") ? "&" : "?";
    resolved = `${resolved}${separator}cb=${cacheBuster}`;
  }

  return { url: resolved, isDemo };
}
