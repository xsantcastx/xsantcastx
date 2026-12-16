// Converts the live app's question banks (src/carnet/q.js, q_en.js) into JSON for v2.
// Ids stay "p" + index, the same as v1, so saved progress keeps pointing at the right question.
// Run again whenever questions are added to v1: node scripts/convert-questions.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../src/carnet/", import.meta.url));
const out = fileURLToPath(new URL("../src/content/", import.meta.url));

const es = {};
runInNewContext(readFileSync(root + "q.js", "utf8") + ";this.T=T;this.Q=Q;", es);
const en = {};
runInNewContext(readFileSync(root + "q_en.js", "utf8") + ";this.TE=TE;this.QE=QE;", en);

const base = es.Q.map((q, i) => ({
  id: "p" + i,
  topic: q[0],
  text: q[1],
  options: q[2],
  answer: q[3],
  explanation: q[4],
  tip: q[5],
  ...(q[6] ? { sign: { kind: q[6][0], label: q[6][1] ?? "" } } : {}),
}));
const english = base.map((q, i) => {
  const t = en.QE[i];
  if (!t) throw new Error(`Missing English translation for ${q.id}`);
  return { ...q, text: t[0], options: t[1], explanation: t[2], tip: t[3] };
});

const write = (name, topics, questions) =>
  writeFileSync(out + name, JSON.stringify({ topics, questions }, null, 1) + "\n");
write("questions.es.json", es.T, base);
write("questions.en.json", { ...es.T, ...en.TE }, english);
console.log(`Wrote ${base.length} questions in ${Object.keys(es.T).length} topics (es + en).`);
