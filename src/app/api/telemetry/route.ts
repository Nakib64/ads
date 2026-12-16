import { NextResponse } from "next/server";
import {
  getTelemetryKPIs,
  recordTelemetryEvent,
  resetTelemetryStore,
} from "@/lib/telemetry-store";
import type {
  TelemetryEventPayload,
  TelemetryEventType,
} from "@/lib/telemetry-types";

const ALLOWED_TYPES = new Set<TelemetryEventType>([
  "game_answer",
  "vast_request",
  "vast_impression",
  "vast_start",
  "vast_quartile_25",
  "vast_quartile_50",
  "vast_quartile_75",
  "vast_complete",
  "vast_skip",
  "vast_viewable",
  "vast_click",
  "vast_error",
  "vast_watch_summary",
  "popunder_armed",
  "popunder_click_detected",
  "social_bar_loaded",
  "banner_loaded",
  "adblock_detected",
]);

function isFiniteNonNegative(val: unknown): val is number {
  return typeof val === "number" && Number.isFinite(val) && val >= 0;
}

export async function GET() {
  const kpis = await getTelemetryKPIs();
  return NextResponse.json(kpis, {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Body must be an object" }, { status: 400 });
  }

  const raw = body as Record<string, unknown>;
  const type = raw.type;
  const sessionId = raw.sessionId;

  if (typeof type !== "string" || !ALLOWED_TYPES.has(type as TelemetryEventType)) {
    return NextResponse.json({ error: "Unsupported event type" }, { status: 400 });
  }

  if (typeof sessionId !== "string" || sessionId.trim().length < 3 || sessionId.length > 80) {
    return NextResponse.json({ error: "Invalid sessionId" }, { status: 400 });
  }

  const sanitizedMetadata: Record<string, string | number | boolean> = {};
  if (raw.metadata && typeof raw.metadata === "object" && !Array.isArray(raw.metadata)) {
    for (const [key, val] of Object.entries(raw.metadata).slice(0, 12)) {
      const safeKey = key.slice(0, 40);
      if (typeof val === "string") sanitizedMetadata[safeKey] = val.slice(0, 160);
      else if (typeof val === "number" && Number.isFinite(val)) sanitizedMetadata[safeKey] = val;
      else if (typeof val === "boolean") sanitizedMetadata[safeKey] = val;
    }
  }

  const payload: TelemetryEventPayload = {
    type: type as TelemetryEventType,
    sessionId: sessionId.trim(),
    isDemo: typeof raw.isDemo === "boolean" ? raw.isDemo : undefined,
    watchTimeMs: isFiniteNonNegative(raw.watchTimeMs) ? raw.watchTimeMs : undefined,
    adDurationMs: isFiniteNonNegative(raw.adDurationMs) ? raw.adDurationMs : undefined,
    visibleRatio:
      typeof raw.visibleRatio === "number" &&
      Number.isFinite(raw.visibleRatio) &&
      raw.visibleRatio >= 0 &&
      raw.visibleRatio <= 1
        ? raw.visibleRatio
        : undefined,
    tabVisible: typeof raw.tabVisible === "boolean" ? raw.tabVisible : undefined,
    isCorrect: typeof raw.isCorrect === "boolean" ? raw.isCorrect : undefined,
    pointsEarned: isFiniteNonNegative(raw.pointsEarned) ? raw.pointsEarned : undefined,
    bonusPointsEarned: isFiniteNonNegative(raw.bonusPointsEarned)
      ? raw.bonusPointsEarned
      : undefined,
    responseTimeMs: isFiniteNonNegative(raw.responseTimeMs) ? raw.responseTimeMs : undefined,
    errorMessage:
      typeof raw.errorMessage === "string" ? raw.errorMessage.slice(0, 240) : undefined,
    metadata: Object.keys(sanitizedMetadata).length > 0 ? sanitizedMetadata : undefined,
  };

  const saved = await recordTelemetryEvent(payload);
  return NextResponse.json({ ok: true, event: saved }, { status: 201 });
}

export async function DELETE() {
  await resetTelemetryStore();
  return NextResponse.json({ ok: true });
}
