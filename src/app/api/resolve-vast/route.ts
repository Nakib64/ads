import http from "node:http";
import https from "node:https";
import zlib from "node:zlib";
import { NextResponse } from "next/server";
import { getAdsterraConfig } from "@/lib/ad-config";
import {
  isAdultVastContent,
  parseVastXml,
  type ParsedVastAd,
  type VastTrackingEvents,
} from "@/lib/vast-parser";

function mergeTracking(
  target: ParsedVastAd,
  extra: {
    impressionUrls: string[];
    clickThroughUrl?: string;
    clickTrackingUrls: string[];
    trackingEvents: VastTrackingEvents;
  }
) {
  for (const url of extra.impressionUrls) {
    if (!target.impressionUrls.includes(url)) target.impressionUrls.push(url);
  }
  for (const url of extra.clickTrackingUrls) {
    if (!target.clickTrackingUrls.includes(url)) target.clickTrackingUrls.push(url);
  }
  if (!target.clickThroughUrl && extra.clickThroughUrl) {
    target.clickThroughUrl = extra.clickThroughUrl;
  }
  for (const key of Object.keys(extra.trackingEvents) as Array<
    keyof VastTrackingEvents
  >) {
    for (const url of extra.trackingEvents[key]) {
      if (!target.trackingEvents[key].includes(url)) {
        target.trackingEvents[key].push(url);
      }
    }
  }
}

function decodeBody(raw: Buffer, encodingHeader: string | string[] | undefined): string {
  const enc = (Array.isArray(encodingHeader) ? encodingHeader[0] : encodingHeader ?? "").toLowerCase();
  if (enc.includes("gzip")) return zlib.gunzipSync(raw).toString("utf8");
  if (enc.includes("deflate")) return zlib.inflateSync(raw).toString("utf8");
  if (enc.includes("br")) return zlib.brotliDecompressSync(raw).toString("utf8");
  return raw.toString("utf8");
}

function rawHttpGet(
  targetUrl: string,
  headers: Record<string, string>,
  timeoutMs = 12000
): Promise<{
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const transport = parsed.protocol === "https:" ? https : http;
    const req = transport.request(
      parsed,
      {
        method: "GET",
        headers,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          const buf = Buffer.concat(chunks);
          const status = res.statusCode ?? 0;
          let body = "";
          if (status >= 200 && status < 300) {
            try {
              body = decodeBody(buf, res.headers["content-encoding"]);
            } catch {
              body = buf.toString("utf8");
            }
          }
          resolve({ status, headers: res.headers, body });
        });
      }
    );
    req.on("timeout", () => {
      req.destroy(new Error("VAST request timed out"));
    });
    req.on("error", reject);
    req.end();
  });
}

/**
 * Fetches VAST XML via raw Node http/https (avoiding Next.js patched fetch header stripping)
 * while preserving Set-Cookie values and Origin/Referer across 301/302/303/307/308 redirects.
 */
async function fetchVastWithRedirects(
  initialUrl: string,
  baseHeaders: Record<string, string>,
  maxHops = 5
): Promise<{ status: number; text: string; hopTrace: number[] }> {
  const cookieJar = new Map<string, string>();
  let currentUrl = initialUrl;

  const hopTrace: number[] = [];
  for (let hop = 0; hop <= maxHops; hop++) {
    const cookieHeader = Array.from(cookieJar.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");

    const headers: Record<string, string> = {
      ...baseHeaders,
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    };

    const res = await rawHttpGet(currentUrl, headers, 12000);
    hopTrace.push(res.status);

    const rawSetCookies = res.headers["set-cookie"] ?? [];
    for (const rawCookie of rawSetCookies) {
      const pair = rawCookie.split(";")[0]?.trim();
      if (!pair) continue;
      const eqIdx = pair.indexOf("=");
      if (eqIdx > 0) {
        cookieJar.set(pair.slice(0, eqIdx), pair.slice(eqIdx + 1));
      }
    }

    if (
      res.status === 301 ||
      res.status === 302 ||
      res.status === 303 ||
      res.status === 307 ||
      res.status === 308
    ) {
      const locationHeader = res.headers.location;
      const location = Array.isArray(locationHeader)
        ? locationHeader[0]
        : locationHeader;
      if (!location) {
        return { status: res.status, text: "", hopTrace };
      }
      currentUrl = new URL(location, currentUrl).toString();
      if (isAdultVastContent(currentUrl)) {
        return { status: 451, text: "", hopTrace };
      }
      continue;
    }

    return { status: res.status, text: res.body, hopTrace };
  }

  return { status: 310, text: "", hopTrace };
}

/**
 * Server-side VAST resolver fallback when browser ad-blockers or CORS preflights
 * interrupt direct client-side fetching of the configured Adsterra VAST tag.
 * Only resolves the configured NEXT_PUBLIC_ADSTERRA_VAST_TAG_URL (no open SSRF).
 */
export async function GET(request: Request) {
  const config = getAdsterraConfig();
  if (!config.vastTagUrl) {
    return NextResponse.json(
      { ok: false, reason: "no_vast_configured" },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const reqHeaders = request.headers;
  const clientIp =
    reqHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    reqHeaders.get("x-real-ip") ||
    "";
  const userAgent =
    reqHeaders.get("user-agent") ||
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

  const rawOrigin = reqHeaders.get("origin") || "";
  const rawReferer = reqHeaders.get("referer") || "";
  const isLocalOrigin =
    rawOrigin.includes("localhost") ||
    rawOrigin.includes("127.0.0.1") ||
    rawReferer.includes("localhost") ||
    rawReferer.includes("127.0.0.1");

  const effectiveOrigin =
    rawOrigin && !isLocalOrigin ? rawOrigin : new URL(request.url).origin;
  const effectiveReferer =
    rawReferer && !isLocalOrigin ? rawReferer : `${effectiveOrigin}/`;

  let currentUrl = config.vastTagUrl;
  const collectedWrappers: Array<{
    impressionUrls: string[];
    clickThroughUrl?: string;
    clickTrackingUrls: string[];
    trackingEvents: VastTrackingEvents;
  }> = [];

  let lastStatus = 0;
  let lastError = "no_fill";

  for (let depth = 0; depth < 5; depth++) {
    if (!currentUrl || isAdultVastContent(currentUrl)) {
      lastError = "filtered_or_empty";
      break;
    }

    try {
      const headers: Record<string, string> = {
        "User-Agent": userAgent,
        Accept: "application/xml, text/xml, */*",
        Origin: effectiveOrigin,
        Referer: effectiveReferer,
      };
      if (clientIp) {
        headers["X-Forwarded-For"] = clientIp;
        headers["X-Real-IP"] = clientIp;
      }

      const { status, text: xml } = await fetchVastWithRedirects(currentUrl, headers);
      lastStatus = status;

      if (status < 200 || status >= 300) {
        lastError = `HTTP ${status}`;
        break;
      }

      const parsed = parseVastXml(xml);

      if (parsed.ad) {
        for (const wrapper of collectedWrappers) {
          mergeTracking(parsed.ad, wrapper);
        }
        return NextResponse.json(
          { ok: true, ad: parsed.ad },
          { status: 200, headers: { "Cache-Control": "no-store" } }
        );
      }

      if (parsed.wrapperUrl) {
        collectedWrappers.push({
          impressionUrls: parsed.impressionUrls,
          clickThroughUrl: parsed.clickThroughUrl,
          clickTrackingUrls: parsed.clickTrackingUrls,
          trackingEvents: parsed.trackingEvents,
        });
        currentUrl = parsed.wrapperUrl;
        continue;
      }

      lastError = !xml.trim()
        ? "no_fill"
        : xml.includes("<VAST")
        ? "no_playable_media"
        : "invalid_vast";
      break;
    } catch (err) {
      lastError = err instanceof Error ? err.message : "resolver_fetch_error";
      break;
    }
  }

  return NextResponse.json(
    { ok: false, statusCode: lastStatus, reason: lastError },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
