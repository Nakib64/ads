export type GameMode = "sprint" | "endless" | "precision";

export interface MathQuestion {
  id: string;
  expression: string;
  answer: number;
  level: number;
  category: "addition" | "subtraction" | "multiplication" | "division" | "combo";
  hint: string;
}

export interface AnswerScoreBreakdown {
  isCorrect: boolean;
  basePoints: number;
  speedBonus: number;
  streakBonus: number;
  multiplierApplied: number;
  totalAwarded: number;
  newStreak: number;
}

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Generates an engaging mental-math calculation problem scaled by the player's
 * current difficulty level (1..5), ensuring exact integer answers.
 */
export function generateQuestion(level: number): MathQuestion {
  const clampedLevel = Math.max(1, Math.min(5, level));
  const id = `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  if (clampedLevel === 1) {
    const op = Math.random() < 0.55 ? "+" : "-";
    if (op === "+") {
      const a = randomInt(3, 24);
      const b = randomInt(2, 21);
      return {
        id,
        expression: `${a} + ${b}`,
        answer: a + b,
        level: clampedLevel,
        category: "addition",
        hint: "Warm-up addition",
      };
    }
    const a = randomInt(10, 35);
    const b = randomInt(2, a - 1);
    return {
      id,
      expression: `${a} - ${b}`,
      answer: a - b,
      level: clampedLevel,
      category: "subtraction",
      hint: "Quick subtraction",
    };
  }

  if (clampedLevel === 2) {
    const roll = Math.random();
    if (roll < 0.45) {
      const a = randomInt(3, 12);
      const b = randomInt(3, 12);
      return {
        id,
        expression: `${a} × ${b}`,
        answer: a * b,
        level: clampedLevel,
        category: "multiplication",
        hint: "Times table sprint",
      };
    }
    if (roll < 0.75) {
      const a = randomInt(24, 98);
      const b = randomInt(13, 64);
      const add = Math.random() < 0.5;
      return {
        id,
        expression: add ? `${a} + ${b}` : `${a} - ${b}`,
        answer: add ? a + b : a - b,
        level: clampedLevel,
        category: add ? "addition" : "subtraction",
        hint: "Two-digit mental math",
      };
    }
    const divisor = randomInt(2, 11);
    const quotient = randomInt(3, 12);
    return {
      id,
      expression: `${divisor * quotient} ÷ ${divisor}`,
      answer: quotient,
      level: clampedLevel,
      category: "division",
      hint: "Exact division",
    };
  }

  if (clampedLevel === 3) {
    const roll = Math.random();
    if (roll < 0.4) {
      const a = randomInt(12, 24);
      const b = randomInt(4, 14);
      return {
        id,
        expression: `${a} × ${b}`,
        answer: a * b,
        level: clampedLevel,
        category: "multiplication",
        hint: "Double-digit multiply",
      };
    }
    if (roll < 0.7) {
      const divisor = randomInt(4, 14);
      const quotient = randomInt(6, 18);
      return {
        id,
        expression: `${divisor * quotient} ÷ ${divisor}`,
        answer: quotient,
        level: clampedLevel,
        category: "division",
        hint: "Clean quotient",
      };
    }
    const a = randomInt(3, 9);
    const b = randomInt(3, 9);
    const c = randomInt(4, 25);
    return {
      id,
      expression: `(${a} × ${b}) + ${c}`,
      answer: a * b + c,
      level: clampedLevel,
      category: "combo",
      hint: "Multiply first, then add",
    };
  }

  if (clampedLevel === 4) {
    const roll = Math.random();
    if (roll < 0.5) {
      const a = randomInt(6, 15);
      const b = randomInt(4, 12);
      const c = randomInt(5, 30);
      return {
        id,
        expression: `(${a} × ${b}) - ${c}`,
        answer: a * b - c,
        level: clampedLevel,
        category: "combo",
        hint: "Two-step arithmetic",
      };
    }
    const divisor = randomInt(6, 16);
    const quotient = randomInt(8, 22);
    const extra = randomInt(3, 15);
    return {
      id,
      expression: `(${divisor * quotient} ÷ ${divisor}) + ${extra}`,
      answer: quotient + extra,
      level: clampedLevel,
      category: "combo",
      hint: "Divide first, then add",
    };
  }

  // Level 5: Grandmaster speed math
  const a = randomInt(11, 25);
  const b = randomInt(6, 14);
  const c = randomInt(12, 48);
  const add = Math.random() < 0.5;
  return {
    id,
    expression: add ? `(${a} × ${b}) + ${c}` : `(${a} × ${b}) - ${c}`,
    answer: add ? a * b + c : a * b - c,
    level: clampedLevel,
    category: "combo",
    hint: "Grandmaster challenge",
  };
}

/**
 * Calculates base points + speed & streak bonus points for an answer.
 * Applies a 2x ad-reward boost multiplier when active.
 */
export function evaluateAnswer(params: {
  question: MathQuestion;
  submittedAnswer: number;
  responseTimeMs: number;
  currentStreak: number;
  adMultiplier: number;
}): AnswerScoreBreakdown {
  const { question, submittedAnswer, responseTimeMs, currentStreak, adMultiplier } =
    params;

  if (submittedAnswer !== question.answer) {
    return {
      isCorrect: false,
      basePoints: 0,
      speedBonus: 0,
      streakBonus: 0,
      multiplierApplied: 1,
      totalAwarded: 0,
      newStreak: 0,
    };
  }

  const newStreak = currentStreak + 1;
  const basePoints = 10 + (question.level - 1) * 5;
  const speedBonus = responseTimeMs <= 2500 ? 8 : responseTimeMs <= 4500 ? 4 : 0;
  const streakBonus = Math.min(30, newStreak * 2);
  const multiplierApplied = adMultiplier > 1 ? adMultiplier : 1;
  const totalAwarded = (basePoints + speedBonus + streakBonus) * multiplierApplied;

  return {
    isCorrect: true,
    basePoints,
    speedBonus,
    streakBonus,
    multiplierApplied,
    totalAwarded,
    newStreak,
  };
}
