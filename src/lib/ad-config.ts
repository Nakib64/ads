export interface AdsterraBannerUnit {
  id: string;
  label: string;
  scriptUrl: string;
  key: string;
  width: number;
  height: number;
  format: "iframe" | "js";
  containerId: string;
  isDedicatedKey: boolean;
}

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
  banners: AdsterraBannerUnit[];
  bannerSlotsCount: number;
  enableDemoFallback: boolean;
  hasLiveVast: boolean;
  hasLivePopunder: boolean;
  hasLiveSocialBar: boolean;
  hasLiveBanner: boolean;
  hasLiveBanner2: boolean;
  hasLiveBanner3: boolean;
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

interface RawBannerEnvInput {
  id: string;
  label: string;
  rawScriptUrl: string | undefined;
  rawKey: string | undefined;
  rawWidth: string | undefined;
  rawHeight: string | undefined;
  rawFormat: string | undefined;
  rawContainerId: string | undefined;
}

function buildBannerUnit(input: RawBannerEnvInput): AdsterraBannerUnit | null {
  const scriptUrl = sanitizeAdUrl(input.rawScriptUrl);
  if (!scriptUrl) return null;

  const containerId = (input.rawContainerId ?? "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "");
  const explicitKey = (input.rawKey ?? "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "");
  const key = explicitKey || extractBannerKeyFromUrl(scriptUrl);
  const width = parsePositiveInt(input.rawWidth, 728);
  const height = parsePositiveInt(input.rawHeight, 90);
  const rawFormat = (input.rawFormat ?? "iframe").trim().toLowerCase();
  const format: "iframe" | "js" = rawFormat === "js" ? "js" : "iframe";

  return {
    id: input.id,
    label: input.label,
    scriptUrl,
    key,
    width,
    height,
    format,
    containerId: containerId || `adsterra-${input.id}`,
    isDedicatedKey: true,
  };
}

export function getAdsterraConfig(): AdsterraConfig {
  const vastTagUrl = sanitizeAdUrl(process.env.NEXT_PUBLIC_ADSTERRA_VAST_TAG_URL);
  const popunderScriptUrl = sanitizeAdUrl(
    process.env.NEXT_PUBLIC_ADSTERRA_POPUNDER_SCRIPT_URL
  );
  const socialBarScriptUrl = sanitizeAdUrl(
    process.env.NEXT_PUBLIC_ADSTERRA_SOCIAL_BAR_SCRIPT_URL
  );
  const directLinkUrl = sanitizeAdUrl(
    process.env.NEXT_PUBLIC_ADSTERRA_DIRECT_LINK_URL
  );

  // Explicit static property reads required so Next.js inlines NEXT_PUBLIC_* in client bundles
  const primaryBanner = buildBannerUnit({
    id: "banner-1",
    label: "Top Banner",
    rawScriptUrl: process.env.NEXT_PUBLIC_ADSTERRA_BANNER_SCRIPT_URL,
    rawKey: process.env.NEXT_PUBLIC_ADSTERRA_BANNER_KEY,
    rawWidth: process.env.NEXT_PUBLIC_ADSTERRA_BANNER_WIDTH,
    rawHeight: process.env.NEXT_PUBLIC_ADSTERRA_BANNER_HEIGHT,
    rawFormat: process.env.NEXT_PUBLIC_ADSTERRA_BANNER_FORMAT,
    rawContainerId: process.env.NEXT_PUBLIC_ADSTERRA_BANNER_CONTAINER_ID,
  });

  const banner2 = buildBannerUnit({
    id: "banner-2",
    label: "Mid Banner",
    rawScriptUrl: process.env.NEXT_PUBLIC_ADSTERRA_BANNER_2_SCRIPT_URL,
    rawKey: process.env.NEXT_PUBLIC_ADSTERRA_BANNER_2_KEY,
    rawWidth: process.env.NEXT_PUBLIC_ADSTERRA_BANNER_2_WIDTH,
    rawHeight: process.env.NEXT_PUBLIC_ADSTERRA_BANNER_2_HEIGHT,
    rawFormat: process.env.NEXT_PUBLIC_ADSTERRA_BANNER_2_FORMAT,
    rawContainerId: process.env.NEXT_PUBLIC_ADSTERRA_BANNER_2_CONTAINER_ID,
  });

  const banner3 = buildBannerUnit({
    id: "banner-3",
    label: "Bottom Banner",
    rawScriptUrl: process.env.NEXT_PUBLIC_ADSTERRA_BANNER_3_SCRIPT_URL,
    rawKey: process.env.NEXT_PUBLIC_ADSTERRA_BANNER_3_KEY,
    rawWidth: process.env.NEXT_PUBLIC_ADSTERRA_BANNER_3_WIDTH,
    rawHeight: process.env.NEXT_PUBLIC_ADSTERRA_BANNER_3_HEIGHT,
    rawFormat: process.env.NEXT_PUBLIC_ADSTERRA_BANNER_3_FORMAT,
    rawContainerId: process.env.NEXT_PUBLIC_ADSTERRA_BANNER_3_CONTAINER_ID,
  });

  const rawSlotsCount = Number(
    (process.env.NEXT_PUBLIC_ADSTERRA_BANNER_COUNT ?? "3").trim()
  );
  const bannerSlotsCount =
    Number.isFinite(rawSlotsCount) && rawSlotsCount >= 1
      ? Math.min(4, Math.round(rawSlotsCount))
      : 3;

  const banners: AdsterraBannerUnit[] = [];
  if (primaryBanner) {
    banners.push(primaryBanner);

    const slotDefs: Array<{
      dedicated: AdsterraBannerUnit | null;
      id: string;
      label: string;
    }> = [
      { dedicated: banner2, id: "banner-2", label: "Mid Banner" },
      { dedicated: banner3, id: "banner-3", label: "Bottom Banner" },
    ];

    for (let i = 0; i < slotDefs.length && banners.length < bannerSlotsCount; i++) {
      const def = slotDefs[i];
      if (def.dedicated) {
        banners.push(def.dedicated);
      } else {
        banners.push({
          ...primaryBanner,
          id: def.id,
          label: def.label,
          containerId: `adsterra-${def.id}`,
          isDedicatedKey: false,
        });
      }
    }
  } else {
    if (banner2) banners.push(banner2);
    if (banner3) banners.push(banner3);
  }

  const bannerScriptUrl = primaryBanner?.scriptUrl ?? "";
  const bannerContainerId = primaryBanner?.containerId ?? "";
  const bannerKey = primaryBanner?.key ?? "";
  const bannerWidth = primaryBanner?.width ?? 728;
  const bannerHeight = primaryBanner?.height ?? 90;
  const bannerFormat = primaryBanner?.format ?? "iframe";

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
    banners,
    bannerSlotsCount,
    enableDemoFallback,
    hasLiveVast: Boolean(vastTagUrl),
    hasLivePopunder: Boolean(popunderScriptUrl),
    hasLiveSocialBar: Boolean(socialBarScriptUrl),
    hasLiveBanner: banners.length > 0,
    hasLiveBanner2: Boolean(banner2),
    hasLiveBanner3: Boolean(banner3),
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
