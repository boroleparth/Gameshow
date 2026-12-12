// Answers never leave the phone: they are kept here, per room and round.
const answerKey = (code: string, roundId: string) => `offscript.answer.${code}.${roundId}`;

export function loadAnswer(code: string, roundId: string): string {
  return localStorage.getItem(answerKey(code, roundId)) ?? "";
}

export function saveAnswer(code: string, roundId: string, text: string) {
  try {
    for (const k of Object.keys(localStorage))
      if (k.startsWith("offscript.answer.") && !k.startsWith(`offscript.answer.${code}.`)) localStorage.removeItem(k);
    localStorage.setItem(answerKey(code, roundId), text);
  } catch { /* storage full or blocked: answer stays on screen */ }
}
