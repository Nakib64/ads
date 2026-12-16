import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type {
  StoredTelemetryEvent,
  TelemetryEventPayload,
  TelemetryEventType,
  TelemetryKPIs,
} from "./telemetry-types";

const MAX_STORED_EVENTS = 1500;

interface TelemetryFileShape {
  events: StoredTelemetryEvent[];
}

let writeChain: Promise<void> = Promise.resolve();
let memoryEvents: StoredTelemetryEvent[] = [];

function resolveDataFile(): string {
  const dir = process.env.VERCEL
    ? path.join(os.tmpdir(), "calcpulse-data")
    : path.join(process.cwd(), ".data");
  return path.join(dir, "telemetry.json");
}

async function ensureDataFile(): Promise<TelemetryFileShape> {
  const filePath = resolveDataFile();
  try {
    await mkdir(path.dirname(filePath), { recursive: true });
    try {
      const raw = await readFile(filePath, "utf8");
      const parsed = JSON.parse(raw) as Partial<TelemetryFileShape>;
      if (Array.isArray(parsed.events)) {
        memoryEvents = parsed.events;
        return { events: parsed.events };
      }
    } catch {
      // File not yet initialized or unreadable
    }
    const initial: TelemetryFileShape = { events: memoryEvents };
    await writeFile(filePath, JSON.stringify(initial, null, 2), "utf8");
    return initial;
  } catch {
    return { events: [...memoryEvents] };
  }
}

async function persistEvents(events: StoredTelemetryEvent[]): Promise<void> {
  memoryEvents = events;
  const filePath = resolveDataFile();
  try {
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, JSON.stringify({ events }, null, 2), "utf8");
  } catch {
    // Keep in-memory telemetry intact if filesystem is read-only
  }
}

export async function recordTelemetryEvent(
  payload: TelemetryEventPayload
): Promise<StoredTelemetryEvent> {
  const stored: StoredTelemetryEvent = {
    ...payload,
    id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    timestamp: new Date().toISOString(),
  };

  writeChain = writeChain
    .catch(() => {})
    .then(async () => {
      const data = await ensureDataFile();
      data.events.push(stored);
      if (data.events.length > MAX_STORED_EVENTS) {
        data.events = data.events.slice(-MAX_STORED_EVENTS);
      }
      await persistEvents(data.events);
    });

  await writeChain;
  return stored;
}

export async function resetTelemetryStore(): Promise<void> {
  writeChain = writeChain
    .catch(() => {})
    .then(async () => {
      await persistEvents([]);
    });
  await writeChain;
}

function countType(events: StoredTelemetryEvent[], type: TelemetryEventType): number {
  let count = 0;
  for (const e of events) {
    if (e.type === type) count += 1;
  }
  return count;
}

export async function getTelemetryKPIs(): Promise<TelemetryKPIs> {
  await writeChain;
  const { events } = await ensureDataFile();

  const answerEvents = events.filter((e) => e.type === "game_answer");
  const totalCalculations = answerEvents.length;
  const correctCalculations = answerEvents.filter((e) => e.isCorrect).length;
  const accuracyPercent =
    totalCalculations > 0
      ? Math.round((correctCalculations / totalCalculations) * 1000) / 10
      : 0;

  let solveSum = 0;
  let solveCount = 0;
  let totalPointsAwarded = 0;
  let totalBonusPointsAwarded = 0;

  for (const e of answerEvents) {
    if (typeof e.responseTimeMs === "number" && e.responseTimeMs >= 0) {
      solveSum += e.responseTimeMs;
      solveCount += 1;
    }
    totalPointsAwarded += e.pointsEarned ?? 0;
    totalBonusPointsAwarded += e.bonusPointsEarned ?? 0;
  }

  for (const e of events) {
    if (e.type === "vast_complete" && typeof e.bonusPointsEarned === "number") {
      totalPointsAwarded += e.bonusPointsEarned;
      totalBonusPointsAwarded += e.bonusPointsEarned;
    }
  }

  const avgSolveTimeMs = solveCount > 0 ? Math.round(solveSum / solveCount) : 0;

  const vastRequests = countType(events, "vast_request");
  const vastImpressions = countType(events, "vast_impression");
  const vastStarts = countType(events, "vast_start");
  const vastQuartile25 = countType(events, "vast_quartile_25");
  const vastQuartile50 = countType(events, "vast_quartile_50");
  const vastQuartile75 = countType(events, "vast_quartile_75");
  const vastCompletes = countType(events, "vast_complete");
  const vastSkips = countType(events, "vast_skip");
  const vastClicks = countType(events, "vast_click");
  const vastErrors = countType(events, "vast_error");
  const vastViewableImpressions = countType(events, "vast_viewable");

  const denominator = vastStarts > 0 ? vastStarts : vastImpressions;
  const completionRatePercent =
    denominator > 0
      ? Math.min(100, Math.round((vastCompletes / denominator) * 1000) / 10)
      : 0;
  const viewabilityRatePercent =
    vastImpressions > 0
      ? Math.min(
          100,
          Math.round((vastViewableImpressions / vastImpressions) * 1000) / 10
        )
      : 0;

  const watchSummaries = events.filter(
    (e) =>
      (e.type === "vast_watch_summary" || e.type === "vast_complete" || e.type === "vast_skip") &&
      typeof e.watchTimeMs === "number" &&
      e.watchTimeMs > 0
  );

  let watchSumMs = 0;
  for (const w of watchSummaries) {
    watchSumMs += w.watchTimeMs ?? 0;
  }
  const avgActiveWatchTimeSec =
    watchSummaries.length > 0
      ? Math.round((watchSumMs / watchSummaries.length / 1000) * 10) / 10
      : 0;

  const popundersArmed = countType(events, "popunder_armed");
  const popunderClickSignals = countType(events, "popunder_click_detected");
  const socialBarsLoaded = countType(events, "social_bar_loaded");
  const adBlockDetections = countType(events, "adblock_detected");

  return {
    totalCalculations,
    correctCalculations,
    accuracyPercent,
    avgSolveTimeMs,
    totalPointsAwarded,
    totalBonusPointsAwarded,
    vastRequests,
    vastImpressions,
    vastStarts,
    vastQuartile25,
    vastQuartile50,
    vastQuartile75,
    vastCompletes,
    vastSkips,
    vastClicks,
    vastErrors,
    vastViewableImpressions,
    completionRatePercent,
    viewabilityRatePercent,
    avgActiveWatchTimeSec,
    popundersArmed,
    popunderClickSignals,
    socialBarsLoaded,
    adBlockDetections,
    recentEvents: [...events].slice(-50).reverse(),
  };
}
