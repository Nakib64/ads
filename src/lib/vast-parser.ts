export interface VastTrackingEvents {
  start: string[];
  firstQuartile: string[];
  midpoint: string[];
  thirdQuartile: string[];
  complete: string[];
  skip: string[];
  pause: string[];
  resume: string[];
}

export interface ParsedVastAd {
  adTitle: string;
  mediaFileUrl: string;
  durationSeconds: number;
  skipOffsetSeconds: number | null;
  clickThroughUrl?: string;
  clickTrackingUrls: string[];
  impressionUrls: string[];
  trackingEvents: VastTrackingEvents;
}

export interface VastParseStepResult {
  ad: ParsedVastAd | null;
  wrapperUrl?: string;
  impressionUrls: string[];
  clickThroughUrl?: string;
  clickTrackingUrls: string[];
  trackingEvents: VastTrackingEvents;
}

const ADULT_PATTERNS = [
  "jkxxx",
  "tsyndicate",
  "category=adult",
  'traffic_category="adult"',
  "traffic_category=adult",
];

export function isAdultVastContent(value: string): boolean {
  const lower = value.toLowerCase();
  return ADULT_PATTERNS.some((pattern) => lower.includes(pattern));
}

export function cleanVastUrl(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .trim();
}

export function isSafeHttpUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function parseDurationToSeconds(raw: string | null | undefined, fallback = 15): number {
  if (!raw) return fallback;
  const cleaned = cleanVastUrl(raw);
  if (cleaned.includes(":")) {
    const parts = cleaned.split(":").map((p) => parseFloat(p) || 0);
    if (parts.length === 3) {
      const secs = Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]);
      if (secs > 0) return secs;
    }
  }
  const num = parseFloat(cleaned);
  if (Number.isFinite(num) && num > 0) {
    return Math.round(num);
  }
  return fallback;
}

function emptyTrackingEvents(): VastTrackingEvents {
  return {
    start: [],
    firstQuartile: [],
    midpoint: [],
    thirdQuartile: [],
    complete: [],
    skip: [],
    pause: [],
    resume: [],
  };
}

function pushUnique(target: string[], candidate: string) {
  if (candidate && isSafeHttpUrl(candidate) && !target.includes(candidate)) {
    target.push(candidate);
  }
}

function mergeUnique(target: string[], source: string[]) {
  for (const item of source) {
    pushUnique(target, item);
  }
}

export function resolveBeaconMacros(url: string): string {
  const cb = String(Math.floor(10000000 + Math.random() * 90000000));
  const ts = encodeURIComponent(new Date().toISOString());
  return url
    .replace(/\[CACHEBUSTING\]/gi, cb)
    .replace(/\[CACHEBUSTER\]/gi, cb)
    .replace(/%%CACHEBUSTER%%/gi, cb)
    .replace(/\[TIMESTAMP\]/gi, ts);
}

/**
 * Fires VAST tracking beacons silently from the client browser (Impression, Quartiles, Click, Skip).
 */
export function fireVastBeacons(urls?: string[]): void {
  if (!urls || !Array.isArray(urls) || typeof window === "undefined") return;
  const seen = new Set<string>();

  for (const raw of urls) {
    if (!raw || typeof raw !== "string") continue;
    const cleaned = cleanVastUrl(raw);
    if (!isSafeHttpUrl(cleaned) || seen.has(cleaned)) continue;
    seen.add(cleaned);

    const finalUrl = resolveBeaconMacros(cleaned);
    try {
      if (typeof fetch === "function") {
        fetch(finalUrl, {
          method: "GET",
          mode: "no-cors",
          credentials: "include",
          keepalive: true,
          cache: "no-store",
          referrerPolicy: "origin-when-cross-origin",
        }).catch(() => {
          const img = new Image();
          img.src = finalUrl;
        });
      } else {
        const img = new Image();
        img.src = finalUrl;
      }
    } catch {
      // Ignore individual beacon errors
    }
  }
}

/**
 * Parses a single VAST 2.0/3.0/4.0 XML payload (isomorphic: works via DOMParser in browser
 * and regex extraction on server or XML quirks).
 */
export function parseVastXml(xmlText: string): VastParseStepResult {
  const trackingEvents = emptyTrackingEvents();
  const impressionUrls: string[] = [];
  const clickTrackingUrls: string[] = [];
  let clickThroughUrl: string | undefined;
  let chosenMediaUrl = "";
  let adTitle = "Sponsored Video";
  let durationSeconds = 15;
  let skipOffsetSeconds: number | null = null;
  let wrapperUrl: string | undefined;

  if (!xmlText || !xmlText.includes("<VAST") || isAdultVastContent(xmlText)) {
    return {
      ad: null,
      impressionUrls,
      clickTrackingUrls,
      trackingEvents,
    };
  }

  // Try DOMParser in browser first
  if (typeof DOMParser !== "undefined") {
    try {
      const parser = new DOMParser();
      const xmlDoc = parser.parseFromString(xmlText, "text/xml");

      const titleEl = xmlDoc.getElementsByTagName("AdTitle")[0];
      if (titleEl?.textContent) {
        const cleanedTitle = cleanVastUrl(titleEl.textContent);
        if (cleanedTitle) adTitle = cleanedTitle;
      }

      const durEl = xmlDoc.getElementsByTagName("Duration")[0];
      if (durEl?.textContent) {
        durationSeconds = parseDurationToSeconds(durEl.textContent, 15);
      }

      const linearEl = xmlDoc.getElementsByTagName("Linear")[0];
      const skipAttr = linearEl?.getAttribute("skipoffset");
      if (skipAttr) {
        skipOffsetSeconds = parseDurationToSeconds(skipAttr, 5);
      }

      const mediaFiles = xmlDoc.getElementsByTagName("MediaFile");
      for (let i = 0; i < mediaFiles.length; i++) {
        const node = mediaFiles[i];
        const type = (node.getAttribute("type") || "").toLowerCase();
        const content = cleanVastUrl(node.textContent || "");
        if (
          content &&
          isSafeHttpUrl(content) &&
          !type.includes("vpaid") &&
          !type.includes("javascript") &&
          !content.endsWith(".js") &&
          (type.includes("mp4") ||
            type.includes("webm") ||
            content.includes(".mp4") ||
            content.includes(".webm"))
        ) {
          chosenMediaUrl = content;
          break;
        }
      }

      const ctEl = xmlDoc.getElementsByTagName("ClickThrough")[0];
      if (ctEl?.textContent) {
        const candidate = cleanVastUrl(ctEl.textContent);
        if (isSafeHttpUrl(candidate)) clickThroughUrl = candidate;
      }

      const ctTrackEls = xmlDoc.getElementsByTagName("ClickTracking");
      for (let i = 0; i < ctTrackEls.length; i++) {
        pushUnique(clickTrackingUrls, cleanVastUrl(ctTrackEls[i].textContent || ""));
      }

      const imprEls = xmlDoc.getElementsByTagName("Impression");
      for (let i = 0; i < imprEls.length; i++) {
        pushUnique(impressionUrls, cleanVastUrl(imprEls[i].textContent || ""));
      }

      const trackEls = xmlDoc.getElementsByTagName("Tracking");
      for (let i = 0; i < trackEls.length; i++) {
        const evt = (trackEls[i].getAttribute("event") || "") as keyof VastTrackingEvents;
        if (evt in trackingEvents) {
          pushUnique(trackingEvents[evt], cleanVastUrl(trackEls[i].textContent || ""));
        }
      }

      const wrapperEl = xmlDoc.getElementsByTagName("VASTAdTagURI")[0];
      if (wrapperEl?.textContent) {
        const candidate = cleanVastUrl(wrapperEl.textContent);
        if (isSafeHttpUrl(candidate)) wrapperUrl = candidate;
      }
    } catch {
      // Fall through to regex fallback
    }
  }

  // Regex fallback / server-side parser
  if (!chosenMediaUrl) {
    const titleMatch = xmlText.match(/<AdTitle[^>]*>([\s\S]*?)<\/AdTitle>/i);
    if (titleMatch) {
      const cleanedTitle = cleanVastUrl(titleMatch[1]);
      if (cleanedTitle) adTitle = cleanedTitle;
    }

    const durMatch = xmlText.match(/<Duration[^>]*>([\s\S]*?)<\/Duration>/i);
    if (durMatch) {
      durationSeconds = parseDurationToSeconds(durMatch[1], 15);
    }

    const skipMatch = xmlText.match(/<Linear[^>]*skipoffset="([^"]+)"/i);
    if (skipMatch) {
      skipOffsetSeconds = parseDurationToSeconds(skipMatch[1], 5);
    }

    const mediaMatches = [
      ...xmlText.matchAll(/<MediaFile\b([^>]*)>([\s\S]*?)<\/MediaFile>/gi),
    ];
    for (const m of mediaMatches) {
      const attrs = m[1].toLowerCase();
      const content = cleanVastUrl(m[2]);
      const urlMatch = content.match(/https?:\/\/[^\s<>"']+/i);
      if (!urlMatch) continue;
      const url = urlMatch[0];
      if (
        attrs.includes("vpaid") ||
        attrs.includes("javascript") ||
        url.endsWith(".js")
      ) {
        continue;
      }
      if (
        attrs.includes("mp4") ||
        attrs.includes("webm") ||
        url.includes(".mp4") ||
        url.includes(".webm")
      ) {
        chosenMediaUrl = url;
        break;
      }
    }

    for (const m of xmlText.matchAll(/<Impression[^>]*>([\s\S]*?)<\/Impression>/gi)) {
      pushUnique(impressionUrls, cleanVastUrl(m[1]));
    }

    const ctMatch = xmlText.match(/<ClickThrough[^>]*>([\s\S]*?)<\/ClickThrough>/i);
    if (ctMatch && !clickThroughUrl) {
      const candidate = cleanVastUrl(ctMatch[1]);
      if (isSafeHttpUrl(candidate)) clickThroughUrl = candidate;
    }

    for (const m of xmlText.matchAll(/<ClickTracking[^>]*>([\s\S]*?)<\/ClickTracking>/gi)) {
      pushUnique(clickTrackingUrls, cleanVastUrl(m[1]));
    }

    for (const m of xmlText.matchAll(/<Tracking[^>]*event="([^"]+)"[^>]*>([\s\S]*?)<\/Tracking>/gi)) {
      const evt = m[1] as keyof VastTrackingEvents;
      if (evt in trackingEvents) {
        pushUnique(trackingEvents[evt], cleanVastUrl(m[2]));
      }
    }

    if (!wrapperUrl) {
      const wrapperMatch = xmlText.match(
        /<VASTAdTagURI[^>]*>([\s\S]*?)<\/VASTAdTagURI>/i
      );
      if (wrapperMatch) {
        let nextUrl = cleanVastUrl(wrapperMatch[1]);
        if (nextUrl.includes("jkxxx.com") && nextUrl.includes("vast=")) {
          const match = nextUrl.match(/[?&]vast=([^&]+)/);
          if (match) nextUrl = decodeURIComponent(match[1]);
        }
        if (isSafeHttpUrl(nextUrl)) wrapperUrl = nextUrl;
      }
    }
  }

  if (!chosenMediaUrl) {
    return {
      ad: null,
      wrapperUrl,
      impressionUrls,
      clickThroughUrl,
      clickTrackingUrls,
      trackingEvents,
    };
  }

  return {
    ad: {
      adTitle,
      mediaFileUrl: chosenMediaUrl,
      durationSeconds,
      skipOffsetSeconds,
      clickThroughUrl,
      clickTrackingUrls,
      impressionUrls,
      trackingEvents,
    },
    impressionUrls,
    clickThroughUrl,
    clickTrackingUrls,
    trackingEvents,
  };
}

/**
 * Fetches and resolves a VAST XML feed directly from the browser (no Google IMA bridge),
 * following up to `maxRedirects` VAST wrappers cleanly.
 */
export async function fetchAndParseVastClient(
  vastTagUrl: string,
  maxRedirects = 4
): Promise<{ ad: ParsedVastAd | null; statusCode?: number; error?: string }> {
  if (!vastTagUrl) {
    return { ad: null, error: "No VAST tag URL" };
  }

  try {
    let response: Response;
    try {
      response = await fetch(vastTagUrl, {
        method: "GET",
        credentials: "include",
        referrerPolicy: "origin-when-cross-origin",
        headers: {
          Accept: "application/xml, text/xml, */*",
        },
      });
    } catch {
      response = await fetch(vastTagUrl, {
        method: "GET",
        credentials: "omit",
        referrerPolicy: "origin-when-cross-origin",
        headers: {
          Accept: "application/xml, text/xml, */*",
        },
      });
    }

    if (!response.ok) {
      return {
        ad: null,
        statusCode: response.status,
        error: `HTTP ${response.status}`,
      };
    }

    const xmlText = await response.text();
    const parsed = parseVastXml(xmlText);

    if (parsed.ad) {
      return { ad: parsed.ad, statusCode: response.status };
    }

    if (parsed.wrapperUrl && maxRedirects > 0 && !isAdultVastContent(parsed.wrapperUrl)) {
      const nested = await fetchAndParseVastClient(parsed.wrapperUrl, maxRedirects - 1);
      if (nested.ad) {
        mergeUnique(nested.ad.impressionUrls, parsed.impressionUrls);
        mergeUnique(nested.ad.clickTrackingUrls, parsed.clickTrackingUrls);
        if (!nested.ad.clickThroughUrl && parsed.clickThroughUrl) {
          nested.ad.clickThroughUrl = parsed.clickThroughUrl;
        }
        for (const evt of Object.keys(parsed.trackingEvents) as Array<
          keyof VastTrackingEvents
        >) {
          mergeUnique(nested.ad.trackingEvents[evt], parsed.trackingEvents[evt]);
        }
      }
      return nested;
    }

    return {
      ad: null,
      statusCode: response.status,
      error: xmlText.includes("<VAST") ? "No playable MediaFile (no fill)" : "Invalid VAST XML",
    };
  } catch (err) {
    return {
      ad: null,
      error: err instanceof Error ? err.message : "Failed to fetch VAST",
    };
  }
}
