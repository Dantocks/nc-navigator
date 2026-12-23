// NC Navigator – routes by train: the way along the drawn transit lines from station to station, with changes.
// Nobody has to enter an order of the stations: every line is painted into a small grid, and the way is searched on its cells.
const W = 1200;                      // width of the grid
const cache = new Map();             // line id → {key, edges}
export const clearRail = () => cache.clear();

/** a small priority queue of [cost, item] */
class Queue {
  a = [];
  get size() { return this.a.length; }
  push(cost, item) {
    const a = this.a; let k = a.push([cost, item]) - 1;
    while (k) { const p = (k - 1) >> 1; if (a[p][0] <= cost) break; [a[p], a[k]] = [a[k], a[p]]; k = p; }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      for (let k = 0; ;) { let c = 2 * k + 1; if (c >= a.length) break; if (c + 1 < a.length && a[c + 1][0] < a[c][0]) c++; if (a[c][0] >= a[k][0]) break; [a[c], a[k]] = [a[k], a[c]]; k = c; }
    }
    return top;
  }
}
const around = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].map(([x, y]) => [x, y, Math.hypot(x, y)]);

/** the cells of a line: index → distance to its edge in cells (the way keeps to the middle) */
function cellsOf(line, H) {
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d", {willReadFrequently: true});
  ctx.lineJoin = ctx.lineCap = "round";
  for (const s of line.shapes) {
    const path = new Path2D(), scale = Math.sqrt(Math.abs((s.m[0] * s.m[3] - s.m[1] * s.m[2]) * W * H));
    path.addPath(new Path2D(s.d), new DOMMatrix([s.m[0] * W, s.m[1] * H, s.m[2] * W, s.m[3] * H, s.m[4] * W, s.m[5] * H]));
    if (s.fill) ctx.fill(path);
    ctx.lineWidth = Math.max(2, s.stroke ? s.w * scale : 0);   // thin lines stay in one piece
    ctx.stroke(path);
  }
  const data = ctx.getImageData(0, 0, W, H).data, cells = new Map();
  for (let i = 0; i < W * H; i++) if (data[i * 4 + 3] > 100) cells.set(i, 0);
  let edge = [...cells.keys()].filter(i => around.some(([x, y]) => !cells.has(i + y * W + x)));
  for (let d = 1; edge.length; d++) {
    for (const i of edge) cells.set(i, d);
    const next = new Set();
    for (const i of edge) for (const [x, y] of around) { const j = i + y * W + x; if (cells.get(j) === 0) next.add(j); }
    edge = [...next];
  }
  return cells;
}
function simplify(pts, eps) {
  if (pts.length < 3) return pts;
  const [ax, ay] = pts[0], [bx, by] = pts.at(-1), dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
  let max = 0, at = 0;
  for (let i = 1; i < pts.length - 1; i++) { const [x, y] = pts[i], d = L ? Math.abs(dy * (x - ax) - dx * (y - ay)) / L : Math.hypot(x - ax, y - ay); if (d > max) { max = d; at = i; } }
  return max <= eps ? [pts[0], pts.at(-1)] : [...simplify(pts.slice(0, at + 1), eps).slice(0, -1), ...simplify(pts.slice(at), eps)];
}
/** neighbouring stations of a line: [{a, b, points (0–1), len (in map widths)}] */
function edgesOf(line, stations, ratio) {
  const H = Math.max(1, Math.round(W / ratio)), cells = cellsOf(line, H), max = [...cells.values()].reduce((a, b) => Math.max(a, b), 1);
  const xy = i => [i % W + 0.5, Math.floor(i / W) + 0.5], edges = [];
  const length = pts => pts.reduce((n, p, i) => i ? n + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0, 0) / W;
  const add = (a, b, pts) => edges.push({a: a.id, b: b.id, points: pts.map(([x, y]) => [x / W, y / H]), len: length(pts)});
  const stops = stations.map(p => {
    let cell = null, best = Infinity;
    for (const [i, d] of cells) { const [x, y] = xy(i), v = Math.hypot(x - p.x * W, y - p.y * H) - 0.4 * d; if (v < best) { best = v; cell = i; } }
    return {id: p.id, at: [p.x * W, p.y * H], cell, r: cell === null ? 0 : cells.get(cell) * 1.4 + 1.5};
  });
  // the piece of the line that belongs to a station: a train on its way cannot pass it unnoticed
  const zone = new Map();
  if (cells.size) for (const i of cells.keys()) {
    const [x, y] = xy(i); let best = Infinity;
    for (const s of stops) { const [sx, sy] = xy(s.cell), d = Math.hypot(sx - x, sy - y); if (d <= s.r && d < best) { best = d; zone.set(i, s); } }
  }
  for (const s of stops) {
    if (s.cell === null) break;
    const cost = new Map([[s.cell, 0]]), from = new Map(), done = new Set(), found = new Set([s]), q = new Queue(); q.push(0, s.cell);
    while (q.size) {
      const [c, i] = q.pop(); if (done.has(i)) continue; done.add(i);
      const z = zone.get(i);
      if (z && z !== s && i !== s.cell) {   // the next station: the way ends here
        if (!found.has(z)) {
          found.add(z);
          if (stops.indexOf(z) > stops.indexOf(s)) {
            const pts = []; for (let k = i; k !== undefined; k = from.get(k)) pts.push(xy(k));
            const own = pts.reverse().filter(p => Math.hypot(p[0] - xy(s.cell)[0], p[1] - xy(s.cell)[1]) > s.r);
            add(s, z, simplify([s.at, ...own, z.at], 1.6));
          }
        }
        continue;
      }
      for (const [x, y, l] of around) {
        const j = i + y * W + x, d = cells.get(j); if (d === undefined || done.has(j)) continue;
        const n = c + l * (1 + 3 * (1 - d / max));
        if (n < (cost.get(j) ?? Infinity)) { cost.set(j, n); from.set(j, i); q.push(n, j); }
      }
    }
  }
  // around a sharp corner a way can slip past the station there: the detour over it is hardly longer, so it does stop there
  const lens = new Map(edges.flatMap(e => [[`${e.a} ${e.b}`, e.len], [`${e.b} ${e.a}`, e.len]]));
  const passes = e => stops.some(s => { const x = lens.get(`${e.a} ${s.id}`), y = lens.get(`${s.id} ${e.b}`); return x && y && x < e.len && y < e.len && x + y <= e.len * 1.08 + 0.004; });
  edges.splice(0, edges.length, ...edges.filter(e => !passes(e)));
  // gaps in the drawing: the parts are joined at their closest stations
  const part = new Map(stops.map(s => [s.id, s.id])), join = (a, b) => { const x = part.get(a), y = part.get(b); for (const [k, v] of part) if (v === y) part.set(k, x); };
  for (const e of edges) join(e.a, e.b);
  while (new Set(part.values()).size > 1) {
    let best = null;
    for (const a of stops) for (const b of stops) if (part.get(a.id) !== part.get(b.id)) { const d = Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]); if (!best || d < best.d) best = {a, b, d}; }
    add(best.a, best.b, [best.a.at, best.b.at]); join(best.a.id, best.b.id);
  }
  return edges;
}

/** a line as a network of its stations; remembered until its drawing or its stations change */
function network(l, st, ratio) {
  const key = `${ratio}|${st.map(p => `${p.id},${p.x},${p.y}`).join(";")}`;
  if (cache.get(l.id)?.key !== key) cache.set(l.id, {key, edges: edgesOf(l, st, ratio)});
  return cache.get(l.id).edges;
}
/** build it ahead of the first route */
export const prepareLine = (line, stations, ratio) => { network(line, stations, ratio); };

/** from, to: a station (id) or several with the hours it takes to walk there, [{id, h}] – the best pair is taken, hours then contains both walks.
 *  the fastest connection between two stations: {legs: [{line, name, color, to, stops, at}], points, changes: [[x, y]], km, hours, from, to (ids of the stations)} – null when there is none.
 *  lines: [{id, name, color, shapes, kmh?, stop?, change?}], stationsOf(id): places on a line, km: width of the map; kmh, stop and change (minutes)
 *  count for lines without own values. The change time is the one of the line you change to. */
export function railRoute(from, to, {lines, stationsOf, ratio, km, kmh, stop, change}) {
  const list = x => Array.isArray(x) ? x : x ? [{id: x, h: 0}] : [], END = "end";
  let starts = list(from), ends = list(to);
  if (!starts.length || !ends.length || (starts.length === 1 && ends.length === 1 && starts[0].id === ends[0].id)) return null;
  const nodes = new Map(), names = new Map(), node = (id, line, out = false) => `${line}/${id}${out ? "/out" : ""}`;   // out: on the train that leaves the station
  const own = new Map(lines.map(l => [l.id, {kmh: l.kmh ?? kmh, stop: l.stop ?? stop, change: l.change ?? change}]));
  const link = (a, b, e) => { if (!nodes.has(a)) nodes.set(a, []); nodes.get(a).push({to: b, ...e}); };
  const at = new Map();   // station → its lines
  for (const l of lines) {
    const st = stationsOf(l.id);
    for (const p of st) { names.set(p.id, p); at.set(p.id, [...(at.get(p.id) ?? []), l]); }
    for (const e of network(l, st, ratio)) {
      const h = e.len * km / own.get(l.id).kmh;
      link(node(e.a, l.id, true), node(e.b, l.id), {h, km: e.len * km, line: l, id: e.b, points: e.points});
      link(node(e.b, l.id, true), node(e.a, l.id), {h, km: e.len * km, line: l, id: e.a, points: [...e.points].reverse()});
    }
  }
  starts = starts.filter(s => at.has(s.id)); ends = ends.filter(s => at.has(s.id));
  if (!starts.length || !ends.length) return null;
  for (const [id, ls] of at) for (const a of ls) for (const b of ls) link(node(id, a.id), node(id, b.id, true), {h: (a === b ? own.get(a.id).stop : own.get(b.id).change) / 60, wait: true});
  const first = new Map(), cost = new Map(), back = new Map(), done = new Set(), q = new Queue();
  for (const s of ends) for (const l of at.get(s.id)) link(node(s.id, l.id), END, {h: s.h, wait: true, id: s.id});
  for (const s of starts) for (const l of at.get(s.id)) { const n = node(s.id, l.id, true); cost.set(n, s.h); q.push(s.h, n); first.set(n, s.id); }
  let end = null;
  while (q.size) {
    const [c, n] = q.pop(); if (done.has(n)) continue; done.add(n);
    if (n === END) { end = n; break; }
    for (const e of nodes.get(n) ?? []) if (c + e.h < (cost.get(e.to) ?? Infinity)) { cost.set(e.to, c + e.h); back.set(e.to, {n, e}); q.push(c + e.h, e.to); }
  }
  if (!end) return null;
  const steps = []; let start = null; for (let n = end; n; n = back.get(n)?.n) { if (back.has(n)) steps.push(back.get(n).e); else start = first.get(n); }
  if (start === steps[0].id) return null;   // out and back to the same station
  const legs = [], points = [], changes = []; let sum = 0;
  for (const e of steps.reverse()) {
    if (e.wait) continue;
    let leg = legs.at(-1);
    if (leg?.line !== e.line.id) { if (leg) changes.push(e.points[0]); legs.push(leg = {line: e.line.id, name: e.line.name, color: e.line.color, stops: 0, at: Math.max(0, points.length - 1)}); }
    leg.stops++; leg.to = names.get(e.id).name; sum += e.km;
    points.push(...(points.length ? e.points.slice(1) : e.points));
  }
  return {legs, points, changes, km: sum, hours: cost.get(end), from: start, to: steps.at(-1).id};
}
