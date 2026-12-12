// Fails the build if the question bank breaks the rules in the spec.
import { readFileSync } from "node:fs";
import { CATEGORIES, MAX_QUESTION, type QuestionBank } from "../shared/types.js";

const TYPES = ["person-in-room", "number", "object", "place", "action", "food", "time", "animal", "word", "money", "colour"];
const CATS = new Set(CATEGORIES.map((c) => c.id));

export function validateBank(bank: QuestionBank): string[] {
  const errors: string[] = [];
  if (!Array.isArray(bank.pairs)) return ["\"pairs\" must be an array"];
  const ids = new Set<string>();
  bank.pairs.forEach((p, i) => {
    const at = `pair ${i + 1} (${p?.id ?? "no id"})`;
    for (const f of ["id", "category", "answerType", "main", "decoy", "spice"] as const)
      if (p?.[f] === undefined || p[f] === "") errors.push(`${at}: missing "${f}"`);
    if (p.id && ids.has(p.id)) errors.push(`${at}: id repeats`);
    ids.add(p.id);
    if (p.category && !CATS.has(p.category)) errors.push(`${at}: unknown category "${p.category}"`);
    if (p.answerType && !TYPES.includes(p.answerType)) errors.push(`${at}: unknown answerType "${p.answerType}"`);
    if (p.spice !== undefined && ![1, 2, 3].includes(p.spice)) errors.push(`${at}: spice must be 1, 2 or 3`);
    for (const f of ["main", "decoy"] as const)
      if (typeof p[f] === "string" && [...p[f]].length > MAX_QUESTION) errors.push(`${at}: ${f} is over ${MAX_QUESTION} characters`);
    if (p.main && p.decoy && p.main.trim().toLowerCase() === p.decoy.trim().toLowerCase()) errors.push(`${at}: the two questions are identical`);
  });
  return errors;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const bank = JSON.parse(readFileSync(new URL("../shared/questions.json", import.meta.url), "utf8")) as QuestionBank;
  const errors = validateBank(bank);
  if (errors.length) {
    console.error(`Question bank has ${errors.length} problem(s):\n- ` + errors.join("\n- "));
    process.exit(1);
  }
  console.log(`Question bank OK: ${bank.pairs.length} pairs.`);
}
