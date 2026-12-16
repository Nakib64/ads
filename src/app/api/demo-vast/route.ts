import { NextResponse } from "next/server";

function buildCorsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("origin") ?? "*";
  const headers: Record<string, string> = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Private-Network": "true",
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
  if (origin !== "*") {
    headers["Access-Control-Allow-Credentials"] = "true";
  }
  return headers;
}

export async function OPTIONS(request: Request) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(request) });
}

/**
 * Local VAST 3.0 XML endpoint for verifying Google IMA SDK integration,
 * macro substitution, and real quartile tracking pixels before pasting a
 * live managed VAST URL from Adsterra customer care.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = url.origin;
  const cb = encodeURIComponent(url.searchParams.get("cb") ?? String(Date.now()));
  const trackBase = `${origin}/api/demo-vast/track`;
  const mediaUrl = `${origin}/media/demo-vast-ad.webm`;

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<VAST version="3.0">
  <Ad id="calcpulse-demo-vast-001">
    <InLine>
      <AdSystem>CalcPulse Demo VAST 3.0</AdSystem>
      <AdTitle>CalcPulse Sponsor Spot (Replace with Adsterra Managed VAST)</AdTitle>
      <Description>Demo VAST linear creative verifying IMA SDK impression and quartile tracking</Description>
      <Error><![CDATA[${trackBase}?event=error&cb=${cb}&err=[ERRORCODE]]]></Error>
      <Impression><![CDATA[${trackBase}?event=impression&cb=${cb}]]></Impression>
      <Creatives>
        <Creative id="creative-001" sequence="1">
          <Linear skipoffset="00:00:05">
            <Duration>00:00:08</Duration>
            <TrackingEvents>
              <Tracking event="start"><![CDATA[${trackBase}?event=start&cb=${cb}]]></Tracking>
              <Tracking event="firstQuartile"><![CDATA[${trackBase}?event=firstQuartile&cb=${cb}]]></Tracking>
              <Tracking event="midpoint"><![CDATA[${trackBase}?event=midpoint&cb=${cb}]]></Tracking>
              <Tracking event="thirdQuartile"><![CDATA[${trackBase}?event=thirdQuartile&cb=${cb}]]></Tracking>
              <Tracking event="complete"><![CDATA[${trackBase}?event=complete&cb=${cb}]]></Tracking>
              <Tracking event="skip"><![CDATA[${trackBase}?event=skip&cb=${cb}]]></Tracking>
              <Tracking event="pause"><![CDATA[${trackBase}?event=pause&cb=${cb}]]></Tracking>
              <Tracking event="resume"><![CDATA[${trackBase}?event=resume&cb=${cb}]]></Tracking>
              <Tracking event="mute"><![CDATA[${trackBase}?event=mute&cb=${cb}]]></Tracking>
              <Tracking event="unmute"><![CDATA[${trackBase}?event=unmute&cb=${cb}]]></Tracking>
            </TrackingEvents>
            <VideoClicks>
              <ClickThrough><![CDATA[${origin}/setup?ref=demo-vast-click]]></ClickThrough>
              <ClickTracking><![CDATA[${trackBase}?event=click&cb=${cb}]]></ClickTracking>
            </VideoClicks>
            <MediaFiles>
              <MediaFile delivery="progressive" type="video/webm" width="640" height="360" scalable="true" maintainAspectRatio="true">
                <![CDATA[${mediaUrl}]]>
              </MediaFile>
            </MediaFiles>
          </Linear>
        </Creative>
      </Creatives>
    </InLine>
  </Ad>
</VAST>`;

  return new NextResponse(xml, {
    status: 200,
    headers: {
      ...buildCorsHeaders(request),
      "Content-Type": "application/xml; charset=utf-8",
    },
  });
}
