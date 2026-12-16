"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  evaluateAnswer,
  generateQuestion,
  type AnswerScoreBreakdown,
  type GameMode,
  type MathQuestion,
} from "@/lib/calc-game";

export interface CalculationGameHandle {
  grantAdBonus: (amount: number, shouldRevive: boolean) => void;
}

interface CalculationGameProps {
  bonusMultiplier: number;
  boostSecondsRemaining: number;
  onTriggerVastBonus: (reason: "boost" | "revive") => void;
  onTelemetry: (payload: {
    type: "game_answer";
    isCorrect: boolean;
    pointsEarned: number;
    bonusPointsEarned: number;
    responseTimeMs: number;
    metadata?: Record<string, string | number | boolean>;
  }) => void;
}

const BEST_SCORE_KEY = "calcpulse_best_score";
const BEST_SCORE_EVENT = "calcpulse-best-score";

function subscribeBestScore(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(BEST_SCORE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(BEST_SCORE_EVENT, callback);
  };
}

function getBestScoreSnapshot(): number {
  try {
    const saved = window.localStorage.getItem(BEST_SCORE_KEY);
    const parsed = saved ? Number(saved) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function getBestScoreServerSnapshot(): number {
  return 0;
}

function saveBestScore(nextBest: number) {
  try {
    const current = getBestScoreSnapshot();
    if (nextBest > current) {
      window.localStorage.setItem(BEST_SCORE_KEY, String(nextBest));
      window.dispatchEvent(new Event(BEST_SCORE_EVENT));
    }
  } catch {
    // ignore storage failures
  }
}

const INITIAL_QUESTION: MathQuestion = {
  id: "q_initial",
  expression: "7 + 5",
  answer: 12,
  level: 1,
  category: "addition",
  hint: "",
};

const MODE_LABELS: Record<GameMode, string> = {
  sprint: "60s Sprint",
  endless: "Endless",
  precision: "15-Q Blitz",
};

export const CalculationGame = forwardRef<
  CalculationGameHandle,
  CalculationGameProps
>(function CalculationGame(
  { bonusMultiplier, boostSecondsRemaining, onTriggerVastBonus, onTelemetry },
  ref
) {
  const [mode, setMode] = useState<GameMode>("sprint");
  const [phase, setPhase] = useState<"ready" | "playing" | "gameover">("ready");
  const [question, setQuestion] = useState<MathQuestion>(INITIAL_QUESTION);
  const [inputValue, setInputValue] = useState("");
  const [score, setScore] = useState(0);
  const [totalBonusPoints, setTotalBonusPoints] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [solvedCount, setSolvedCount] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [lives, setLives] = useState(3);
  const [sprintSecondsLeft, setSprintSecondsLeft] = useState(60);
  const [precisionRemaining, setPrecisionRemaining] = useState(15);
  const [feedback, setFeedback] = useState<{
    text: string;
    correct: boolean;
  } | null>(null);

  const storedBestScore = useSyncExternalStore(
    subscribeBestScore,
    getBestScoreSnapshot,
    getBestScoreServerSnapshot
  );
  const bestScore = Math.max(storedBestScore, score);

  const questionStartRef = useRef<number>(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useImperativeHandle(
    ref,
    () => ({
      grantAdBonus(amount: number, shouldRevive: boolean) {
        setScore((prev) => {
          const next = prev + amount;
          saveBestScore(next);
          return next;
        });
        setTotalBonusPoints((prev) => prev + amount);

        if (shouldRevive) {
          setLives(1);
          setPhase("playing");
          questionStartRef.current = performance.now();
          setFeedback({
            text: `+${amount} Bonus & +1 Life`,
            correct: true,
          });
        } else {
          setFeedback({
            text: `+${amount} Bonus Credited`,
            correct: true,
          });
        }
      },
    }),
    []
  );

  useEffect(() => {
    if (phase !== "playing" || mode !== "sprint") return;
    const timer = window.setInterval(() => {
      setSprintSecondsLeft((prev) => {
        if (prev <= 1) {
          setPhase("gameover");
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase, mode]);

  const computeLevel = useCallback((correctTotal: number, currentStreak: number) => {
    const progress = Math.floor(correctTotal / 4) + 1;
    const streakBoost = currentStreak >= 10 ? 1 : 0;
    return Math.max(1, Math.min(5, progress + streakBoost));
  }, []);

  const startNewRound = useCallback(
    (selectedMode: GameMode = mode) => {
      setMode(selectedMode);
      setPhase("playing");
      setScore(0);
      setTotalBonusPoints(0);
      setStreak(0);
      setSolvedCount(0);
      setCorrectCount(0);
      setLives(3);
      setSprintSecondsLeft(60);
      setPrecisionRemaining(15);
      setInputValue("");
      setFeedback(null);
      setQuestion(generateQuestion(1));
      questionStartRef.current = performance.now();
      window.setTimeout(() => inputRef.current?.focus(), 40);
    },
    [mode]
  );

  const submitAnswer = useCallback(() => {
    if (phase !== "playing") return;
    const trimmed = inputValue.trim();
    if (!trimmed || trimmed === "-") return;
    const numeric = Number(trimmed);
    if (!Number.isFinite(numeric)) return;

    const responseTimeMs = Math.max(
      120,
      Math.round(performance.now() - (questionStartRef.current || performance.now()))
    );

    const breakdown: AnswerScoreBreakdown = evaluateAnswer({
      question,
      submittedAnswer: numeric,
      responseTimeMs,
      currentStreak: streak,
      adMultiplier: bonusMultiplier,
    });

    const nextSolved = solvedCount + 1;
    setSolvedCount(nextSolved);
    setInputValue("");

    if (breakdown.isCorrect) {
      const nextCorrect = correctCount + 1;
      const bonusOnly = breakdown.totalAwarded - breakdown.basePoints;
      const nextScore = score + breakdown.totalAwarded;
      saveBestScore(nextScore);

      setCorrectCount(nextCorrect);
      setScore(nextScore);
      setTotalBonusPoints((prev) => prev + bonusOnly);
      setStreak(breakdown.newStreak);
      setBestStreak((prev) => Math.max(prev, breakdown.newStreak));

      setFeedback({
        text: `+${breakdown.totalAwarded} pts!`,
        correct: true,
      });

      onTelemetry({
        type: "game_answer",
        isCorrect: true,
        pointsEarned: breakdown.totalAwarded,
        bonusPointsEarned: bonusOnly,
        responseTimeMs,
        metadata: {
          mode,
          level: question.level,
          streak: breakdown.newStreak,
          multiplier: breakdown.multiplierApplied,
        },
      });

      if (mode === "precision") {
        const left = precisionRemaining - 1;
        setPrecisionRemaining(left);
        if (left <= 0) {
          setPhase("gameover");
          return;
        }
      }

      const nextLevel = computeLevel(nextCorrect, breakdown.newStreak);
      setQuestion(generateQuestion(nextLevel));
      questionStartRef.current = performance.now();
    } else {
      setStreak(0);
      setFeedback({
        text: `${question.expression} = ${question.answer}`,
        correct: false,
      });

      onTelemetry({
        type: "game_answer",
        isCorrect: false,
        pointsEarned: 0,
        bonusPointsEarned: 0,
        responseTimeMs,
        metadata: {
          mode,
          level: question.level,
        },
      });

      if (mode === "endless") {
        const nextLives = lives - 1;
        setLives(nextLives);
        if (nextLives <= 0) {
          setPhase("gameover");
          return;
        }
      } else if (mode === "precision") {
        const left = precisionRemaining - 1;
        setPrecisionRemaining(left);
        if (left <= 0) {
          setPhase("gameover");
          return;
        }
      }

      setQuestion(generateQuestion(question.level));
      questionStartRef.current = performance.now();
    }
  }, [
    phase,
    inputValue,
    question,
    streak,
    bonusMultiplier,
    solvedCount,
    correctCount,
    score,
    onTelemetry,
    mode,
    precisionRemaining,
    computeLevel,
    lives,
  ]);

  const handleKeypadPress = (key: string) => {
    if (phase !== "playing") return;
    if (key === "CLEAR") {
      setInputValue("");
      return;
    }
    if (key === "BACK") {
      setInputValue((prev) => prev.slice(0, -1));
      return;
    }
    if (key === "ENTER") {
      submitAnswer();
      return;
    }
    if (key === "-") {
      setInputValue((prev) => (prev.startsWith("-") ? prev.slice(1) : `-${prev}`));
      return;
    }
    setInputValue((prev) => (prev.length >= 7 ? prev : `${prev}${key}`));
  };

  const accuracy =
    solvedCount > 0 ? Math.round((correctCount / solvedCount) * 100) : 100;

  return (
    <section
      aria-label="Calculation Game Arena"
      className="neu-surface rounded-3xl p-5 sm:p-7"
    >
      {/* Top Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
        <div className="flex flex-wrap items-center gap-2.5">
          {(Object.keys(MODE_LABELS) as GameMode[]).map((m) => {
            const active = mode === m;
            return (
              <button
                key={m}
                type="button"
                onClick={() => startNewRound(m)}
                className={`rounded-xl px-4 py-2 text-xs font-bold transition cursor-pointer ${
                  active
                    ? "neu-btn-pressed text-emerald-700"
                    : "neu-btn text-slate-600 hover:text-slate-900"
                }`}
              >
                {MODE_LABELS[m]}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {bonusMultiplier > 1 ? (
            <span className="neu-inset rounded-xl px-4 py-2 font-mono text-xs font-extrabold text-amber-700">
              {bonusMultiplier}× BONUS ACTIVE ({boostSecondsRemaining}s)
            </span>
          ) : (
            <button
              type="button"
              onClick={() => onTriggerVastBonus("boost")}
              className="neu-btn-amber rounded-xl px-4 py-2 text-xs font-bold cursor-pointer"
            >
              ▶ +50 Bonus &amp; 2× Score
            </button>
          )}
        </div>
      </div>

      {/* Live Stats Strip */}
      <div className="mt-2 grid grid-cols-2 gap-3.5 sm:grid-cols-4">
        <div className="neu-card rounded-2xl p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Score
          </div>
          <div className="mt-1 font-mono text-2xl font-black text-emerald-600">
            {score.toLocaleString()}
          </div>
        </div>
        <div className="neu-card rounded-2xl p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Bonus
          </div>
          <div className="mt-1 font-mono text-2xl font-black text-amber-600">
            +{totalBonusPoints.toLocaleString()}
          </div>
        </div>
        <div className="neu-card rounded-2xl p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Streak
          </div>
          <div className="mt-1 font-mono text-2xl font-black text-sky-600">
            {streak}×{" "}
            <span className="text-xs font-semibold text-slate-400">
              / {bestStreak}×
            </span>
          </div>
        </div>
        <div className="neu-card rounded-2xl p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            {mode === "sprint"
              ? "Time"
              : mode === "endless"
              ? "Lives"
              : "Left"}
          </div>
          <div className="mt-1 font-mono text-2xl font-black text-slate-800">
            {mode === "sprint"
              ? `${sprintSecondsLeft}s`
              : mode === "endless"
              ? "♥ ".repeat(lives).trim() || "0"
              : `${precisionRemaining}`}
          </div>
        </div>
      </div>

      {/* Main Play Stage */}
      {phase === "ready" && (
        <div className="neu-inset mt-6 rounded-2xl p-8 text-center">
          <div className="flex flex-wrap items-center justify-center gap-3.5">
            <button
              type="button"
              onClick={() => startNewRound(mode)}
              className="neu-btn-emerald rounded-2xl px-8 py-4 text-base font-extrabold cursor-pointer"
            >
              Start Calculation Game
            </button>
            <button
              type="button"
              onClick={() => onTriggerVastBonus("boost")}
              className="neu-btn rounded-2xl px-6 py-4 text-sm font-bold text-amber-700 cursor-pointer"
            >
              ▶ Watch Ad (+50 Bonus)
            </button>
          </div>
          {bestScore > 0 && (
            <div className="mt-5 font-mono text-xs font-bold text-slate-500">
              Best: {bestScore.toLocaleString()}
            </div>
          )}
        </div>
      )}

      {phase === "playing" && (
        <div className="mt-6 grid gap-5 lg:grid-cols-[1.25fr_0.95fr]">
          {/* Question & Input Card */}
          <div className="neu-card flex flex-col justify-between rounded-2xl p-6">
            <div className="flex items-center justify-between font-mono text-xs font-bold text-slate-500">
              <span>Level {question.level}</span>
              <span>{accuracy}%</span>
            </div>

            <div className="my-7 text-center">
              <div className="font-mono text-4xl font-black tracking-tight text-slate-800 sm:text-5xl">
                {question.expression}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitAnswer();
              }}
              className="flex gap-3"
            >
              <input
                ref={inputRef}
                type="text"
                inputMode="numeric"
                value={inputValue}
                onChange={(e) => {
                  const val = e.target.value;
                  if (/^-?\d*$/.test(val) && val.length <= 7) {
                    setInputValue(val);
                  }
                }}
                placeholder="?"
                aria-label="Calculation answer"
                className="neu-inset w-full rounded-xl px-4 py-3.5 text-center font-mono text-2xl font-black text-slate-800 outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
              <button
                type="submit"
                className="neu-btn-emerald shrink-0 rounded-xl px-6 py-3.5 font-extrabold cursor-pointer"
              >
                Submit
              </button>
            </form>

            <div className="mt-4 min-h-[44px]">
              {feedback && (
                <div
                  className={`neu-inset rounded-xl px-4 py-2.5 text-sm font-bold ${
                    feedback.correct ? "text-emerald-700" : "text-rose-600"
                  }`}
                >
                  {feedback.text}
                </div>
              )}
            </div>
          </div>

          {/* Tactile Neumorphic Numpad */}
          <div className="neu-card rounded-2xl p-4">
            <div className="mb-3 flex items-center justify-between font-mono text-xs font-bold text-slate-500">
              <span>Keypad</span>
              <span>#{solvedCount + 1}</span>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {["7", "8", "9", "4", "5", "6", "1", "2", "3", "-", "0", "BACK"].map(
                (k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => handleKeypadPress(k)}
                    className="neu-btn rounded-xl py-3 font-mono text-lg font-bold text-slate-700 cursor-pointer"
                  >
                    {k === "BACK" ? "⌫" : k}
                  </button>
                )
              )}
              <button
                type="button"
                onClick={() => handleKeypadPress("CLEAR")}
                className="neu-btn rounded-xl py-3 text-xs font-bold uppercase tracking-wider text-slate-500 cursor-pointer"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => handleKeypadPress("ENTER")}
                className="neu-btn-emerald col-span-2 rounded-xl py-3 text-sm font-extrabold uppercase tracking-wider cursor-pointer"
              >
                Enter ↵
              </button>
            </div>
          </div>
        </div>
      )}

      {phase === "gameover" && (
        <div className="neu-inset mt-6 rounded-2xl p-8 text-center">
          <div className="font-mono text-3xl font-black text-slate-800">
            {score.toLocaleString()} pts
          </div>
          <div className="mt-2 font-mono text-xs font-bold text-slate-500">
            {correctCount}/{solvedCount} ({accuracy}%) • +{totalBonusPoints.toLocaleString()} bonus
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3.5">
            <button
              type="button"
              onClick={() => startNewRound(mode)}
              className="neu-btn-emerald rounded-2xl px-6 py-3 font-extrabold cursor-pointer"
            >
              Play Again
            </button>
            {mode === "endless" && lives <= 0 ? (
              <button
                type="button"
                onClick={() => onTriggerVastBonus("revive")}
                className="neu-btn-amber rounded-2xl px-6 py-3 font-extrabold cursor-pointer"
              >
                ▶ Revive (+1 ♥ &amp; 2×)
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onTriggerVastBonus("boost")}
                className="neu-btn rounded-2xl px-6 py-3 font-bold text-amber-700 cursor-pointer"
              >
                ▶ Watch Ad (+50 Bonus)
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
});
