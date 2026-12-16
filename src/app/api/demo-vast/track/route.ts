import { NextResponse } from "next/server";

// 1x1 transparent GIF buffer (standard IAB VAST tracking pixel response)
const TRANSPARENT_GIF = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  "base64"
);

export async function GET(request: Request) {
  const url = new URL(request.url);
  const eventName = url.searchParams.get("event") ?? "unknown";
  const cb = url.searchParams.get("cb") ?? "";
  const origin = request.headers.get("origin") ?? "*";

  const headers: Record<string, string> = {
    "Content-Type": "image/gif",
    "Cache-Control": "no-store, no-cache, must-revalidate",
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Private-Network": "true",
    "X-Vast-Track-Event": `${eventName}:${cb}`,
    Vary: "Origin",
  };
  if (origin !== "*") {
    headers["Access-Control-Allow-Credentials"] = "true";
  }

  return new NextResponse(TRANSPARENT_GIF, {
    status: 200,
    headers,
  });
}
