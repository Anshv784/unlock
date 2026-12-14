// Search over the docs, in the browser. One entry per section; a result points at the line that matched best.
export type Entry = { href: string; page: string; heading: string; lines: string[] };
export type Hit = Entry & { score: number; line: string; terms: string[] };

const STOP = new Set("a an and are as at be by can do does for from get how i if in is it its me my of on or that the this to was what when where which who why will with you your".split(" "));
// what people type, and what the docs call it
const ALSO: Record<string, string[]> = {
  margin: ["collateral"],
  close: ["unwind", "closing"],
  exit: ["unwind"],
  sell: ["unwind"],
  safe: ["risks", "audit"],
  hack: ["bug", "audit"],
  audited: ["audit"],
  cost: ["fee", "fees"],
  install: ["run", "npm"],
  setup: ["run", "npm"],
  demo: ["paper"],
  test: ["paper", "fork"],
  contract: ["program"],
  hedge: ["short"],
  profit: ["make"],
  return: ["make"],
  revert: ["undone", "fails"],
  api: ["endpoints", "coingecko"],
};

const plain = (s: string) =>
  s
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|`/g, "")
    .trim();
const words = (s: string) => s.toLowerCase().match(/[a-z0-9_]+/g) ?? [];

export function index(pages: { title: string; href: string; src: string }[], slug: (s: string) => string): Entry[] {
  const out: Entry[] = [];
  for (const p of pages) {
    let cur: Entry = { href: p.href, page: p.title, heading: p.title, lines: [] };
    let code = false, para = "";
    const flush = () => (para && cur.lines.push(plain(para)), (para = ""));
    const push = () => (flush(), cur.lines.length || cur.heading === p.title ? out.push(cur) : 0);
    for (const raw of p.src.split("\n")) {
      const l = raw.trim();
      if (l.startsWith("```")) {
        flush();
        code = !code;
      } else if (code) {
        if (l) cur.lines.push(l);
      } else if (/^#{2,3} /.test(l)) {
        push();
        const h = plain(l.replace(/^#+ /, ""));
        cur = { href: `${p.href}#${slug(h)}`, page: p.title, heading: h, lines: [] };
      } else if (/^# |^\|[\s:|-]+\|$/.test(l)) {
        flush();
      } else if (l.startsWith("|")) {
        flush();
        cur.lines.push(l.split("|").map(plain).filter(Boolean).join("  ·  "));
      } else if (/^(- |\d+\. )/.test(l)) {
        flush();
        cur.lines.push(plain(l.replace(/^(- |\d+\. )/, "")));
      } else if (!l) flush();
      else para += (para ? " " : "") + l;
    }
    push();
  }
  return out;
}

/** One letter wrong, missing, extra or swapped. */
function near(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i);
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

/** How well one typed word matches a text, 0 to 4. */
function match(t: string, text: string, ws: string[]) {
  if (ws.includes(t)) return 4;
  if (ws.some((w) => w.startsWith(t))) return 3;
  if (t.length > 2 && text.includes(t)) return 2;
  if (t.length > 4 && ws.some((w) => near(t, w) || (w.length > t.length && near(t, w.slice(0, t.length))))) return 1;
  return 0;
}

export function search(entries: Entry[], q: string, max = 9): Hit[] {
  const typed = words(q);
  const keep = typed.filter((t) => !STOP.has(t));
  const terms = keep.length ? keep : typed;
  if (!terms.length) return [];
  // a word on every page ("lock") says little; a rare one ("freeze") says a lot
  const rare = new Map(
    terms.map((t) => {
      const n = entries.filter((e) => match(t, "", words(`${e.heading} ${e.lines.join(" ")}`)) > 2).length;
      return [t, Math.min(1, Math.log(1 + entries.length / (n + 0.5)) / 2.6)] as const;
    }),
  );
  const run = (need: number) => {
    const hits: Hit[] = [];
    for (const e of entries) {
      const head = e.heading.toLowerCase(), page = e.page.toLowerCase(), hw = words(head), pw = words(page);
      const ls = e.lines.map((l) => ({ l, low: l.toLowerCase(), ws: words(l) }));
      let score = 0, found = 0;
      const used: string[] = [];
      const perLine = ls.map(() => 0);
      for (const t of terms) {
        let best = 0;
        [t, ...(ALSO[t] ?? [])].forEach((v, i) => {
          const w = (i ? 0.75 : 1) * rare.get(t)!;
          let body = 0;
          ls.forEach((x, n) => {
            const s = match(v, x.low, x.ws) * w;
            perLine[n] += s;
            body = Math.max(body, s);
          });
          const s = match(v, head, hw) * 3.2 * w + match(v, page, pw) * 0.8 * w + body;
          if (s > 0) used.push(v, ...(v.length > 4 ? [...hw, ...ls.flatMap((x) => x.ws)].filter((w) => near(v, w) || (w.length > v.length && near(v, w.slice(0, v.length)))) : []));
          best = Math.max(best, s);
        });
        if (best) found++;
        score += best;
      }
      if (found < need) continue;
      const top = perLine.length ? perLine.indexOf(Math.max(...perLine)) : -1;
      score += (perLine[top] ?? 0) * 0.8; // all the words in one line beats words scattered over a section
      if (head.includes(q.trim().toLowerCase())) score += 8;
      hits.push({ ...e, score, line: e.lines[top] ?? "", terms: [...new Set(used)] });
    }
    return hits.sort((a, b) => b.score - a.score);
  };
  for (let need = terms.length; need > 0; need--) {
    const r = run(need);
    if (r.length) return r.filter((h) => h.score > r[0].score * 0.22).slice(0, max);
  }
  return [];
}

/** Splits text into plain and matched pieces, starting near the first match. */
export function marked(text: string, terms: string[], room = 130) {
  const re = new RegExp(`(${[...terms].sort((a, b) => b.length - a.length).map((t) => t.replace(/[^a-z0-9_]/g, "")).join("|") || "$^"})`, "gi");
  const at = text.search(re);
  let from = at > room * 0.6 ? text.lastIndexOf(" ", at - room * 0.35) + 1 : 0;
  if (from < 0) from = 0;
  const cut = (from ? "…" : "") + text.slice(from, from + room) + (from + room < text.length ? "…" : "");
  return cut.split(re).map((s, i) => ({ s, hit: i % 2 === 1 }));
}
