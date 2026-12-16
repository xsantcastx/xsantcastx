// Adds the optional "sign" field to questions that are clearly about one specific sign or place a sign marks.
// Only touches `sign`; ids, order, text, options and answers are never changed. Safe to re-run.
import { readFileSync, writeFileSync } from "node:fs";

const MAP = {
  p28: ["peligro", ""],       // distance of danger signs
  p29: ["autopista", ""],     // speed on motorway or dual carriageway
  p35: ["autopista", ""],     // minimum speed on motorway
  p42: ["autopista", ""],     // bus speed on motorway
  p43: ["max", "70"],         // "señal de velocidad máxima 70"
  p45: ["glorieta", ""],      // roundabout priority
  p53: ["autovia", ""],       // joining a dual carriageway
  p54: ["ceda", ""],          // junction with give way
  p55: ["pasopeat", ""],      // pedestrian crossing
  p56: ["ciclovia", ""],      // cycle track crossing the road
  p57: ["glorieta", ""],      // leaving a roundabout
  p60: ["ciclistas", ""],     // overtaking cyclists
  p61: ["ciclistas", ""],     // overtaking cyclists on conventional road
  p62: ["pasopeat", ""],      // no overtaking at a marked crossing
  p71: ["autopista", ""],     // reversing on a motorway
  p80: ["autopista", ""],     // stopping on a motorway hard shoulder
  p161: ["autovia", ""],      // sudden queue on a dual carriageway
  p165: ["autopista", ""],    // which lane on a motorway
  p166: ["autovia", ""],      // missed the exit
  p169: ["ninos", ""],        // school proximity danger sign
  p170: ["autopista", ""],    // joining a motorway
  p188: ["autovia", ""],      // cyclists on dual carriageways
  p189: ["ciclistas", ""],    // cyclist on the hard shoulder
};

for (const lang of ["es", "en"]) {
  const file = new URL(`../src/content/questions.${lang}.json`, import.meta.url);
  const bank = JSON.parse(readFileSync(file, "utf8"));
  const seen = new Set();
  for (const q of bank.questions) {
    const m = MAP[q.id];
    if (!m) continue;
    seen.add(q.id);
    if (!q.sign) q.sign = { kind: m[0], label: m[1] };
  }
  for (const id of Object.keys(MAP)) if (!seen.has(id)) throw new Error(`${lang}: question ${id} not found`);
  writeFileSync(file, JSON.stringify(bank, null, 1) + "\n");
  console.log(lang, bank.questions.filter((q) => q.sign).length, "questions with a sign");
}
