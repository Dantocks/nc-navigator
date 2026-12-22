// NC Navigator – transit lines (NCART) from an SVG file: every layer is one line, circles in a layer become stations.
// A station is an ordinary place (POI) that belongs to one or more lines (field "lines"), so it is saved with the POIs.
// The module brings no lines. The file is only read, never put into the page: shapes, colours and names are taken out and checked.
import {ask, choose, say, stamp} from "./files.js";

const MOD = "nc-navigator";
const MAX = {bytes: 5e6, lines: 60, shapes: 300, stations: 300, d: 200000, total: 1.5e6};
const PATH = /^[MLHVCSQTAZE\d\s,.+-]+$/i, HEX = /^#[0-9a-f]{6}$/, KEY = /^[A-Za-z0-9]{1,32}$/;
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const num = v => typeof v === "number" && Number.isFinite(v);
const list = (v, max, fn) => (Array.isArray(v) ? v : []).filter(isObj).slice(0, max).map(fn).filter(Boolean);
const text = v => typeof v === "string" ? v.trim().slice(0, 100) : "";
const round = v => Number(v.toPrecision(9));
/** times of a line for the routes by train: speed (km/h), stop and change (minutes), flat: minutes per district when travel times go by district – only what differs from the module settings */
export const TIMES = {kmh: [1, 1000], stop: [0, 120], change: [0, 240], flat: [1, 600]};
export const timesOf = x => Object.fromEntries(Object.entries(TIMES).filter(([k, [lo, hi]]) => num(x?.[k]) && x[k] >= lo && x[k] <= hi).map(([k]) => [k, x[k]]));

/** the world setting "transit": lines with shapes (path data + matrix onto the map, 0–1 in both directions) and stations (0–1); ratio: width / height of the drawing.
 *  src: name of the layer in the file; name, desc, tint (own colour, empty = as drawn) and ride (routes may use it) can be edited in the map */
export function cleanTransit(v) {
  const ids = new Set(), idOf = (id, i) => { const k = typeof id === "string" && KEY.test(id) && !ids.has(id) ? id : `t${i}`; ids.add(k); return k; };
  return {ratio: num(v?.ratio) && v.ratio > 0.05 && v.ratio < 20 ? v.ratio : 0.647, lines: list(v?.lines, MAX.lines, (x, i) => {
    const shapes = list(x.shapes, MAX.shapes, s => typeof s.d !== "string" || s.d.length > MAX.d || !PATH.test(s.d) || !Array.isArray(s.m) || s.m.length !== 6 || !s.m.every(num) ? null
      : {d: s.d, m: s.m, fill: HEX.test(s.fill) ? s.fill : "", stroke: HEX.test(s.stroke) ? s.stroke : "", w: num(s.w) && s.w > 0 ? s.w : 1});
    return !shapes.length ? null : {id: idOf(x.id, i), name: text(x.name) || `Line ${i + 1}`, src: text(x.src) || text(x.name), desc: typeof x.desc === "string" ? x.desc.slice(0, 20000) : "",
      color: HEX.test(x.color) ? x.color : "#ffffff", tint: HEX.test(x.tint) ? x.tint : "", ride: x.ride !== false, ...timesOf(x), shapes,
      stations: list(x.stations, MAX.stations, s => !num(s.x) || !num(s.y) || s.x < 0 || s.x > 1 || s.y < 0 || s.y > 1 ? null : {name: text(s.name), x: s.x, y: s.y})};
  })};
}

// ------------------------------------------------------------------ reading an SVG
const SKIP = "defs, clipPath, mask, symbol, marker, pattern, metadata";
const SHAPES = "path, polyline, polygon, line, rect";
const inside = el => !el.closest(SKIP);
const all = (el, sel) => [...(el.matches(sel) ? [el] : []), ...el.querySelectorAll(sel)].filter(inside);
const val = (el, n) => Number.parseFloat(el.getAttribute(n)) || 0;
/** the matrix from an element up to the drawing */
function matrixOf(el, root) {
  let m = new DOMMatrix();
  for (let e = el; e && e !== root; e = e.parentElement) {
    const t = e.transform?.baseVal?.consolidate?.()?.matrix;
    if (t) m = new DOMMatrix([t.a, t.b, t.c, t.d, t.e, t.f]).multiply(m);
  }
  return m;
}
/** simple class rules of a <style> element (Illustrator and others write colours that way) */
function classRules(svg) {
  const out = {};
  for (const s of svg.querySelectorAll("style")) for (const [, sel, body] of s.textContent.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^}]*)\}/g))
    for (const c of sel.split(",")) { const m = /^\s*\.([\w-]+)\s*$/.exec(c); if (m) out[m[1]] = `${out[m[1]] ?? ""};${body}`; }
  return out;
}
/** a property that may come from the style, a class, an attribute or a parent */
function prop(el, name, rules, root) {
  const find = css => new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`, "i").exec(css ?? "")?.[1].replace("!important", "").trim();
  for (let e = el; e; e = e === root ? null : e.parentElement) {
    const v = find(e.getAttribute("style")) ?? [...e.classList].map(c => find(rules[c])).find(Boolean) ?? e.getAttribute(name);
    if (v && v !== "inherit") return v;
  }
  return "";
}
let ctx = null;
/** any CSS colour → #rrggbb, "" for none, gradients and unknown ones */
function hex(v) {
  if (!v || /^(none|transparent|url|currentcolor|context)/i.test(v)) return "";
  ctx ??= document.createElement("canvas").getContext("2d");
  ctx.fillStyle = "#010203"; ctx.fillStyle = v;
  const c = ctx.fillStyle;
  if (c === "#010203") return "";
  if (HEX.test(c)) return c;
  const n = /^rgba\((\d+), (\d+), (\d+)/.exec(c);
  return n ? `#${n.slice(1).map(x => Number(x).toString(16).padStart(2, "0")).join("")}` : "";
}
/** the colour that names a line: the most vivid one of its shapes, otherwise the brightest */
function mainColor(shapes) {
  const score = c => { const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), hi = Math.max(r, g, b), lo = Math.min(r, g, b); return hi - lo > 60 ? 1000 + hi - lo : hi; };
  return shapes.flatMap(s => [s.fill, s.stroke]).filter(Boolean).sort((a, b) => score(b) - score(a))[0] ?? "#ffffff";
}
const AUTO = /^(g|layer|path|line|polyline|polygon|rect|circle|ellipse|svg|use|text)?[-_]?\d*(-\d+)*$/i;   // ids a program made up
const childText = (el, n) => [...el.children].find(c => c.localName === n)?.textContent;
const titleOf = el => childText(el, "title");
function nameOf(el) {
  const named = text(el.getAttribute("inkscape:label")) || text(titleOf(el)) || text(el.getAttribute("serif:id")) || text(el.getAttribute("data-name"));
  const id = text(el.id).replace(/_x([0-9A-F]{2})_/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/_/g, " ");
  return named || (AUTO.test(text(el.id)) ? "" : id);
}
/** a shape as path data */
function pathData(el) {
  const n = el.localName;
  if (n === "path") return (el.getAttribute("d") ?? "").trim();
  if (n === "line") return `M${val(el, "x1")},${val(el, "y1")} L${val(el, "x2")},${val(el, "y2")}`;
  if (n === "rect") { const [x, y, w, h] = ["x", "y", "width", "height"].map(a => val(el, a)); return w > 0 && h > 0 ? `M${x},${y} h${w} v${h} h${-w} Z` : ""; }
  const p = (el.getAttribute("points") ?? "").trim();
  return p ? `M${p}${n === "polygon" ? " Z" : ""}` : "";
}
const isArc = el => el.localName !== "path" || el.getAttribute("sodipodi:type") === "arc";
const STATIONS = "circle, ellipse, path";
const stationsIn = el => all(el, STATIONS).filter(e => isArc(e));
/** SVG text → transit data. The frame of the map is the large picture in the drawing, without one the page itself. */
export function parseTransit(source) {
  const doc = new DOMParser().parseFromString(source, "image/svg+xml"), svg = doc.documentElement;
  if (svg.localName !== "svg" || doc.querySelector("parsererror")) throw new Error("it is not a readable SVG file");
  const rules = classRules(svg);
  const vb = (svg.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  let box = vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0 ? {x: vb[0], y: vb[1], w: vb[2], h: vb[3]} : {x: 0, y: 0, w: val(svg, "width"), h: val(svg, "height")};
  const page = box.w * box.h;
  let picture = null;
  for (const img of all(svg, "image")) {
    const m = matrixOf(img, svg), a = m.transformPoint({x: val(img, "x"), y: val(img, "y")}), b = m.transformPoint({x: val(img, "x") + val(img, "width"), y: val(img, "y") + val(img, "height")});
    const r = {x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y)}, size = r.w * r.h;
    if (size > page * 0.4 && size > (picture?.size ?? 0)) picture = {el: img, box: r, size};
  }
  if (picture) box = picture.box;
  if (!(box.w > 0 && box.h > 0)) throw new Error("the drawing has no size (viewBox)");
  // every child of the drawing is a line; one group around everything is opened
  const has = el => !!(all(el, SHAPES).length || stationsIn(el).length);
  const parts = el => [...el.children].filter(e => inside(e) && has(e));
  let layers = parts(svg);
  while (layers.length === 1 && layers[0].localName === "g" && parts(layers[0]).filter(e => e.localName === "g").length > 1) layers = parts(layers[0]);
  const norm = new DOMMatrix([1 / box.w, 0, 0, 1 / box.h, -box.x / box.w, -box.y / box.h]);
  const lines = layers.filter(l => !(picture && l.contains(picture.el))).map(l => {
    const shapes = all(l, SHAPES).filter(e => !(e.localName === "path" && isArc(e))).map(e => {
      const m = norm.multiply(matrixOf(e, svg)), fill = prop(e, "fill", rules, svg);
      return {d: pathData(e), m: [m.a, m.b, m.c, m.d, m.e, m.f].map(round), fill: fill ? hex(fill) : "#000000", stroke: hex(prop(e, "stroke", rules, svg)), w: Number.parseFloat(prop(e, "stroke-width", rules, svg)) || 1};
    }).filter(s => s.d && (s.fill || s.stroke));
    const stations = stationsIn(l).map(e => {
      const c = e.localName === "path" ? ["sodipodi:cx", "sodipodi:cy"] : ["cx", "cy"], p = norm.multiply(matrixOf(e, svg)).transformPoint({x: val(e, c[0]), y: val(e, c[1])});
      return {name: nameOf(e), x: round(p.x), y: round(p.y)};
    });
    return {name: nameOf(l), desc: (childText(l, "desc") ?? "").trim(), color: mainColor(shapes), shapes, stations};
  });
  return cleanTransit({lines, ratio: box.w / box.h});
}

// ------------------------------------------------------------------ load / save / edit
/** the colour of a line, and of its shapes: what is drawn in the line's colour takes the GM's own one */
export const lineColor = l => l.tint || l.color;
export const shapeColor = (l, c) => c && c === l.color ? lineColor(l) : c;
const current = () => cleanTransit(game.settings.get(MOD, "transit"));
/** the circles of a drawing → places: a station that is there already only gets the line, the same one in two lines becomes one place. Returns the number of new ones */
async function addStations(lines, districtAt) {
  if (!lines.some(l => l.stations.length)) return 0;
  const c = game.settings.get(MOD, "custom") ?? {}, places = (Array.isArray(c.places) ? c.places : []).map(p => ({...p}));
  const same = (p, s) => { const d = Math.hypot(p.x - s.x, p.y - s.y); return d < 0.0015 || (d < 0.02 && !!s.name && p.name?.trim().toLowerCase() === s.name.toLowerCase()); };
  let n = 0;
  for (const l of lines) for (const s of l.stations) {
    const p = places.find(x => x.lines?.length && same(x, s));
    if (p) { p.lines = [...new Set([...p.lines, l.id])]; continue; }
    places.push({id: foundry.utils.randomID(), name: s.name, desc: "", notes: "", hidden: false, icon: "train-subway", color: lineColor(l), cats: ["ncart"], district: districtAt(s.x, s.y) ?? "", lines: [l.id], x: s.x, y: s.y});
    n++;
  }
  await game.settings.set(MOD, "custom", {...c, places});
  return n;
}
/** transit lines from a POI file: a line with the same layer name keeps its id here, the file's texts win; map: id in the file → id here */
export function mergeTransit(old, add, keep) {
  const map = {}, used = new Set(), lines = add.lines.map(l => {
    const o = old.lines.find(x => x.src === l.src && !used.has(x.id));
    const id = o ? o.id : used.has(l.id) || old.lines.some(x => x.id === l.id) ? foundry.utils.randomID(12) : l.id;
    used.add(id); map[l.id] = id;
    return {...l, id, desc: l.desc || o?.desc || "", stations: []};
  });
  return {transit: cleanTransit({ratio: add.ratio, lines: [...(keep ? old.lines.filter(l => !used.has(l.id)) : []), ...lines]}), map};
}
/** GM: load the lines from an SVG file; ratio: the proportions of the map (0: none yet), to warn about another section */
export async function loadTransit(file = null, ratio = 0, districtAt = () => null) {
  if (!game.user.isGM) return;
  file ??= await choose(".svg,image/svg+xml"); if (!file) return;
  try {
    if (file.size > MAX.bytes) throw new Error("the file is too large");
    const t = parseTransit(await file.text());
    if (!t.lines.length) throw new Error("it contains no lines – every line has to be a layer with paths");
    if (JSON.stringify(t.lines).length > MAX.total) throw new Error("the drawing is too detailed");
    if (current().lines.length && await ask("Load Transit Lines", `<p>Replace the current transit lines with the <b>${t.lines.length} lines</b> of this file? Lines with the same layer name keep your name, description, colour and links.</p>`,
      {replace: ["fa-rotate", "Replace"], cancel: ["fa-times", "Cancel"]}) !== "replace") return;
    // the same line again (for example with new stations): it keeps what the GM wrote
    const old = current().lines;
    t.lines = t.lines.map(l => {
      const o = old.find(x => x.src === l.src);
      return o ? {...l, id: o.id, name: o.name, desc: o.desc || l.desc, tint: o.tint, ride: o.ride, ...timesOf(o)} : {...l, id: foundry.utils.randomID(12)};
    });
    const n = await addStations(t.lines, districtAt);
    await game.settings.set(MOD, "transit", {...t, lines: t.lines.map(l => ({...l, stations: []}))});
    say(`${t.lines.length} transit lines${n ? ` with ${n} new stations` : ""} loaded.`);
    if (ratio && Math.abs(t.ratio / ratio - 1) > 0.03) say("the proportions of the SVG differ from your map – the lines may be in the wrong places.", "warn");
  } catch (e) { console.error(MOD, e); say(`the transit lines could not be loaded: ${e.message}.`, "error"); }
}
const esc = v => String(v).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
/** the lines as an SVG again: the page is the map, every line a layer – can be loaded and edited in Inkscape */
export function transitSVG(t) {
  const W = 4000, H = Math.round(W / t.ratio);
  const mat = m => [m[0] * W, m[1] * H, m[2] * W, m[3] * H, m[4] * W, m[5] * H].map(round).join(",");
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
${t.lines.map((l, i) => `<g id="line-${i + 1}" inkscape:groupmode="layer" inkscape:label="${esc(l.name)}">${l.desc ? `<desc>${esc(l.desc)}</desc>` : ""}
${l.shapes.map(s => `<path d="${s.d}" transform="matrix(${mat(s.m)})" style="fill:${shapeColor(l, s.fill) || "none"};stroke:${shapeColor(l, s.stroke) || "none"};stroke-width:${s.w}"/>`).join("\n")}
${l.stations.map(s => `<circle cx="${round(s.x * W)}" cy="${round(s.y * H)}" r="16"${s.name ? ` inkscape:label="${esc(s.name)}"` : ""} style="fill:#ffffff;stroke:${lineColor(l)};stroke-width:6"/>`).join("\n")}
</g>`).join("\n")}
</svg>`;
}
export function saveTransit() {
  if (!game.user.isGM) return false;
  const t = current(), c = game.settings.get(MOD, "custom") ?? {};
  t.lines = t.lines.map(l => ({...l, stations: (c.places ?? []).filter(p => !p.hidden && p.lines?.includes(l.id)).map(p => ({name: p.name, x: p.x, y: p.y}))}));
  if (!t.lines.length) { say("there are no transit lines to save yet.", "warn"); return false; }
  foundry.utils.saveDataToFile(transitSVG(t), "image/svg+xml", `nc-navigator_Transit_${stamp()}.svg`);
  say(`${t.lines.length} transit lines saved.`);
  return true;
}
/** the own times of several lines at once: {id: {kmh, stop, change, flat}} – what is missing follows the module settings again */
export async function changeTimes(times) {
  if (!game.user.isGM) return;
  const t = current();
  await game.settings.set(MOD, "transit", {...t, lines: t.lines.map(l => { if (!times[l.id]) return l; const {kmh, stop, change, flat, ...rest} = l; return {...rest, ...timesOf(times[l.id])}; })});
}
/** change name, description or colour of a line */
export async function changeLine(id, patch) {
  if (!game.user.isGM) return;
  const t = current();
  await game.settings.set(MOD, "transit", {...t, lines: t.lines.map(l => l.id === id ? {...l, ...patch} : l)});
}
