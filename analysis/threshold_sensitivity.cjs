// Threshold sensitivity (technical-method §4): runs the site's own route code (site/app.js) over every
// current → target pair and writes one row per O*NET-linked stepping-stone candidate.
// Usage: OUT=/tmp/cands.csv node analysis/threshold_sensitivity.cjs site && python3 analysis/threshold_sensitivity.py /tmp/cands.csv
const fs = require("fs");
const site = process.argv[2];
class N {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this._text = ""; this.style = { setProperty() {} }; this.className = ""; this.clientWidth = 700; this.hidden = false; this.disabled = false; this.value = ""; this.dataset = {}; this.open = true; }
  get classList() { const self = this; return { add(c) { if (!self.className.split(' ').includes(c)) self.className += ' ' + c; }, remove(...cs) { self.className = self.className.split(' ').filter((x) => !cs.includes(x)).join(' '); }, toggle(c, on) { if (on) this.add(c); else this.remove(c); }, contains(c) { return self.className.split(' ').includes(c); } }; }
  append(...kids) { kids.forEach((k) => this.children.push(typeof k === "string" ? Object.assign(new N("#text"), { _text: k }) : k)); }
  after(k) { (this.afterNodes ||= []).push(k); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k]; }
  addEventListener() {}
  set innerHTML(v) { this.children = []; this._text = ""; }
  get innerHTML() { return ""; }
  set textContent(v) { this.children = []; this._text = String(v); }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(" "); }
  all(pred, out = []) { if (pred(this)) out.push(this); this.children.forEach((c) => c.all(pred, out)); return out; }
}
const nodes = {};
global.document = {
  querySelector: (sel) => (nodes[sel] ||= new N(sel)),
  querySelectorAll: () => [],
  createElement: (t) => new N(t),
  createElementNS: (_, t) => new N(t),
  createTextNode: (t) => Object.assign(new N("#text"), { _text: t }),
};
const src = fs.readFileSync(site + "/app.js", "utf8").replace(/\nstart\(\);\s*$/, "\n");
const harness = `
DATA = JSON.parse(require("fs").readFileSync("${site}/data.json", "utf8"));
OCC = new Map(DATA.occupations.map((d) => [d.onet_soc, d]));
routeEligible = DATA.occupations.filter((d) => d.route_calculation_available); averageGrowth = 4.2;
buildRelatedGraph();
const ids = routeEligible.map((d) => d.onet_soc);
const out = [];
let pairs = 0, pairsWithCand = 0, t0 = Date.now();
const relatedPair = (a, b) => (RELATED.get(a) || new Set()).has(b);
for (const cur of ids) {
  state.current = cur; 
  for (const tgt of ids) { if (tgt === cur) continue;
    pairs++;
    const r = allRoutes(tgt); if (!r[0].skillsNeeded) continue;
    const cands = r.slice(1); if (!cands.length) continue; pairsWithCand++;
    const rel = relatedPair(cur, tgt) ? 1 : 0;
    for (const b of cands) out.push([detourShare(b).toFixed(4), b.stepShares[0].toFixed(4), r[0].skillsNeeded, rel, cur, tgt].join(","));
  }
  gapCache.clear(); routeCache.clear();
}
require("fs").writeFileSync(process.env.OUT, "detour,first,need,related,cur,tgt\\n" + out.join("\\n"));
console.log("pairs", pairs, "pairsWithCand", pairsWithCand, "cands", out.length, "sec", (Date.now()-t0)/1000);
`;
new Function("require", "process", src + harness)(require, process);
