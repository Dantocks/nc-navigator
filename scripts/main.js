// NC Navigator – Foundry VTT V13
// Interactive city map on the GM's OWN map image: own places by category, player markers, routes with
// travel times and "Show to Players". Opens from the Token Controls. Ships without map image and locations.
import {CATEGORIES as DEFAULT_CATEGORIES} from "./data.js";
import {Dialog} from "./dialog.js";
import {imagePath, isOutside, PLACE_SIZES, cleanTags, tagKey, cleanTagDefs, tagDefList, cleanAreas, saveArea, deleteArea, cleanLevels, LEVELS, LEVEL_NAMES, cleanData, categoriesOf, savePois, loadPois, deletePoi, removePois, changeCategories, changeDistrict, changeLevel, changeDistrictColors, moduleColor, clearDistrict, districtsOf, saveMap, loadMap, saveStreetMap, loadStreetMap, removeMap, saveBackup, loadBackup} from "./files.js";
import {cleanTransit, loadTransit, saveTransit, changeLine, changeTimes, TIMES, lineColor, shapeColor} from "./transit.js";
import {railRoute, clearRail, prepareLine} from "./rail.js";

const MOD = "nc-navigator";
const VERSION = "0.9.0";
// the map in map units: always 4000 wide, the height follows the proportions of the GM's image (see setMapSize)
const IMG = {w: 4000, h: 3000};
// numbered places, categories and the names of the districts come from a POI file or the GM (world setting "data")
let PLACES = [], DISTRICTS = {}, DISTRICT_PATHS = {}, CATEGORIES = DEFAULT_CATEGORIES;
const hasDistricts = () => Object.keys(DISTRICTS).length > 0;
function readData() {
  const d = cleanData(game.settings.get(MOD, "data"));
  PLACES = d.places; ({districts: DISTRICTS, districtPaths: DISTRICT_PATHS} = districtsOf(d)); CATEGORIES = categoriesOf(d);
  districtShapes = null;
}
const districtSVG = () => Object.entries(DISTRICT_PATHS).map(([k, d]) => `<path data-d="${k}" style="--dc:${DISTRICTS[k].color}" d="${d}" data-w="3"/>`).join("");
// transit lines (NCART): from the GM's SVG file (world setting "transit"), shapes relative to the map; their stations are places
let TRANSIT = [], transitShapes = null;
function readTransit() { TRANSIT = cleanTransit(game.settings.get(MOD, "transit")).lines; transitShapes = null; clearRail(); }
const lineById = id => TRANSIT.find(l => l.id === id);
/** the lines a place is a station of, and the stations of a line */
const linesOf = p => (Array.isArray(p?.lines) ? p.lines : []).map(lineById).filter(Boolean);
const stationsOf = id => allPlaces().filter(p => p.lines?.includes?.(id));
/** the colours of the lines side by side */
const lineFill = ls => ls.length < 2 ? lineColor(ls[0]) : `linear-gradient(90deg, ${ls.map((l, i) => `${lineColor(l)} ${Math.round(i / ls.length * 100)}% ${Math.round((i + 1) / ls.length * 100)}%`).join(", ")})`;
// territories (e.g. of gangs): areas of the GM with a logo and an opacity of their own (world setting "areas"), a layer below the places
let AREAS = [];
const readAreas = () => { AREAS = cleanAreas(game.settings.get(MOD, "areas")); };
const allAreas = () => isGM() ? AREAS : AREAS.filter(a => !a.hidden);
const areaById = id => allAreas().find(a => a.id === id);
const areaName = a => a.name || "Unnamed territory";
/** the territories at a point of the map: ellipses, their size in % of the map width */
const areasAt = (x, y) => allAreas().filter(a => ((x - a.x) * IMG.w / (a.w * IMG.w / 200)) ** 2 + ((y - a.y) * IMG.h / (a.h * IMG.w / 200)) ** 2 <= 1);
const mapRatio = () => mapReady ? IMG.w / IMG.h : 0;
/** which colours of a drawing belong to the line itself: dark or grey outlines around a coloured line do not */
function ownColors(main) {
  const of = c => { const v = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), hi = Math.max(...v); return {vivid: hi - Math.min(...v) > 60, bright: hi > 90}; }, m = of(main);
  return c => !!c && (c === main || (m.vivid ? of(c).vivid : m.bright ? of(c).bright : true));
}
/** the settings of this user for the lines: width (1 = as drawn) and hit area (1 small, 2 the coloured part, 3 the whole line) */
const lineSetting = (key, d) => { try { const v = Number(game.settings.get(MOD, key)); return Number.isFinite(v) && v > 0 ? v : d; } catch { return d; } };
const lineScale = () => Math.min(2, Math.max(0.3, lineSetting("lineWidth", 100) / 100));
/** the shapes of line i on the map. band: a filled area (or the outline around one), its edges move when the width changes; otherwise a simple stroke */
function shapesOf(i) {
  transitShapes ??= TRANSIT.map(l => { const own = ownColors(l.color), filled = l.shapes.some(s => s.fill); return l.shapes.map(s => {
    const path = new Path2D(), scale = Math.sqrt(Math.abs((s.m[0] * s.m[3] - s.m[1] * s.m[2]) * IMG.w * IMG.h));
    path.addPath(new Path2D(s.d), new DOMMatrix([s.m[0] * IMG.w, s.m[1] * IMG.h, s.m[2] * IMG.w, s.m[3] * IMG.h, s.m[4] * IMG.w, s.m[5] * IMG.h]));
    return {s, path, scale, fill: own(s.fill), stroke: own(s.stroke), width: s.stroke ? s.w * scale : 0, band: !!s.fill || (filled && /z\s*$/i.test(s.d))};
  }); });
  return transitShapes[i];
}
/** half the width of a band in map px: its area divided by the length of its edge */
function halfOf(sh) {
  if (sh.half === undefined) {
    const k = 0.25, cv = document.createElement("canvas"); cv.width = IMG.w * k; cv.height = Math.ceil(IMG.h * k);
    const ctx = cv.getContext("2d", {willReadFrequently: true}); ctx.scale(k, k); ctx.fill(sh.path);
    const data = ctx.getImageData(0, 0, cv.width, cv.height).data; let area = 0;
    for (let j = 3; j < data.length; j += 4) area += data[j];
    const el = document.createElementNS("http://www.w3.org/2000/svg", "path"); el.setAttribute("d", sh.s.d);
    sh.half = area / 255 / k / k / (el.getTotalLength() * sh.scale || 1);
  }
  return sh.half;
}
/** how far the edge of the area (in) and of its outline (out) are from the drawn edge, for lines f times as wide; negative: inside */
function edgesAt(sh, f) {
  const o = sh.width / 2; if (f === 1) return {in: -o, out: o};
  const h = halfOf(sh); return {in: (h - o) * f - h, out: (h + o) * f - h};
}
/** line i under a map point; px: one pixel of the screen in map px */
function onLine(i, x, y, px) {
  districtCtx ??= document.createElement("canvas").getContext("2d");
  const f = lineScale(), size = lineSetting("lineHit", 2);
  const near = (path, width) => { districtCtx.lineWidth = width; return districtCtx.isPointInStroke(path, x, y); };
  const within = (path, t) => { const inside = districtCtx.isPointInPath(path, x, y); return t > 0 ? inside || near(path, 2 * t) : inside && !(t < 0 && near(path, -2 * t)); };   // the area with its edge moved by t
  return shapesOf(i).some(sh => {
    const {path, fill, stroke, width, band} = sh;
    if (size >= 3) return band ? within(path, edgesAt(sh, f).out + px) : width > 0 && near(path, width * f + 2 * px);   // with the outline and one pixel more
    if (!band) return stroke && near(path, size < 2 ? Math.max(width * f / 2, 1.5 * px) : Math.max(width * f, 3 * px));
    if (!fill && !stroke) return false;
    const e = edgesAt(sh, f);
    if (size < 2) { const h = halfOf(sh), edge = stroke ? e.out : e.in; return within(path, Math.max((h + edge) / 2, 0.75 * px) - h); }   // the inner half
    const edge = e.in < 0 ? Math.min(0, e.in + px / 2) : e.in, mid = (e.in + e.out) / 2, half = Math.max((e.out - e.in) / 2, 1.5 * px);
    return (fill && within(path, f < 1 ? Math.max(edge, 1.5 * px - halfOf(sh)) : edge)) || (stroke && within(path, mid + half) && !within(path, mid - half));   // at least 3 pixels when lines are made narrower
  });
}
/** the shapes of line i as SVG, f times as wide as drawn. Edges move outwards with a stroke in the same colour, inwards with a mask */
function lineSVG(l, i) {
  const f = lineScale(), at = m => `transform="matrix(${m.join(" ")})"`;
  return shapesOf(i).map((sh, n) => {
    const {s} = sh, d = esc(s.d), fill = shapeColor(l, s.fill), stroke = shapeColor(l, s.stroke);
    if (f === 1 || !sh.band) return `<path d="${d}" ${at(s.m)} fill="${fill || "none"}" stroke="${stroke || "none"}" stroke-width="${s.w * f}"/>`;
    const e = edgesAt(sh, f), w = t => (2 * Math.abs(t) / sh.scale).toPrecision(6), inv = new DOMMatrix(s.m).inverse();
    const c = [[-0.1, -0.1], [1.1, -0.1], [-0.1, 1.1], [1.1, 1.1]].map(([x, y]) => inv.transformPoint({x, y})), xs = c.map(p => p.x), ys = c.map(p => p.y), x = Math.min(...xs), y = Math.min(...ys);
    const frame = `x="${x}" y="${y}" width="${Math.max(...xs) - x}" height="${Math.max(...ys) - y}"`;
    const area = (t, inner, outer) => `<path d="${d}" fill="${inner}" stroke="${t < 0 ? outer : inner}" stroke-width="${w(t)}"/>`;   // the area with its edge moved by t
    const draw = (t, color, hole = null) => {
      const id = `nca-${l.id}-${n}${hole === null ? "" : "h"}${color === fill && hole === null ? "f" : ""}`, cut = t < 0 || hole !== null;
      const mask = !cut ? "" : `<mask id="${id}" maskUnits="userSpaceOnUse" ${frame}>${area(t, "#fff", "#000")}${hole === null ? "" : `${area(hole, "#000", "#fff")}${t < 0 ? `<path d="${d}" fill="none" stroke="#000" stroke-width="${w(t)}"/>` : ""}`}</mask>`;
      return `<g ${at(s.m)}>${mask}<path d="${d}" fill="${color}" ${t > 0 ? `stroke="${color}" stroke-width="${w(t)}"` : ""}${cut ? ` mask="url(#${id})"` : ""}/></g>`;
    };
    return (stroke ? draw(e.out, stroke, fill ? null : e.in) : "") + (fill ? draw(e.in, fill) : "");
  }).join("");
}
const HIT = {w: 30, h: 32};          // size of a location box on the image (map px)
const SPEEDS = [                      // km/h in city traffic
  {key: "foot", label: "On foot", icon: "fa-person-walking", kmh: 5},
  {key: "bike", label: "Motorcycle", icon: "fa-motorcycle", kmh: 40},
  {key: "car", label: "Car", icon: "fa-car-side", kmh: 30},
  {key: "av", label: "AV (direct)", icon: "fa-plane", kmh: 250, direct: true},
];
const NO_ICON = "none";               // a place without an icon: only its name on the map, e.g. "Outskirts"
const ICONS = ["location-dot", "train-subway", "star", "skull", "house", "shop", "flag", "crosshairs", "user-secret", "briefcase", "martini-glass", "kit-medical", "gun"];
const CAT_ICONS = [...new Set([...Object.values(DEFAULT_CATEGORIES).map(c => c.icon), ...ICONS, "circle", "car", "plane", "ship", "train", "wrench", "microchip", "users", "church", "school", "industry", "tree"])];
const iconSelect = (list, current, labels = {}) => `<select name="icon">${(list.includes(current) ? list : [current, ...list]).map(i => `<option value="${esc(i)}"${i === current ? " selected" : ""}>${esc(labels[i] ?? i)}</option>`).join("")}</select>`;
let mapReady = false;                 // map image AND street map are loaded: only then the district zones react

const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const isGM = () => !!game.user?.isGM;
/** the GM's map image and (optional) street map from the module settings – "" if none is chosen */
const mapSrc = () => { try { return String(game.settings.get(MOD, "mapImage") || "").trim(); } catch { return ""; } };
const maskSrc = () => { try { return String(game.settings.get(MOD, "streetMask") || "").trim(); } catch { return ""; } };
/** a small button that empties a field of a dialog */
const clearButton = n => `<button type="button" class="nca-clear" data-clear="${n}" title="Delete this text"><i class="fas fa-eraser"></i></button>`;
/** the folder buttons next to "Own icon" and "Picture" */
const pickImage = html => (html[0] ?? html).querySelectorAll("[data-pickimg]").forEach(b => b.addEventListener("click", () => {
  const input = b.closest("form").elements[b.dataset.pickimg];
  new foundry.applications.apps.FilePicker.implementation({type: "image", current: input.value, callback: path => { input.value = path; }}).render({force: true});
}));
const clearButtons = html => (html[0] ?? html).querySelectorAll("[data-clear]").forEach(b => b.addEventListener("click", ev => {
  ev.preventDefault(); const f = b.closest("form").elements[b.dataset.clear]; f.value = ""; f.focus();
}));
/** a colour: the picker of the browser and next to it its hex code, to type or to copy */
const colorField = (name, value, extra = "") => `<input type="color" name="${esc(name)}" value="${esc(value)}"${extra}><input type="text" class="nca-hex" value="${esc(value)}" maxlength="7" spellcheck="false" autocomplete="off" title="Hex code of the colour, e.g. #ff8800" aria-label="Hex code">`;
const hexColor = v => { const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v.trim()); return m ? `#${m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1]}`.toLowerCase() : null; };
const hexFields = html => (html[0] ?? html).querySelectorAll(".nca-hex").forEach(text => {
  const color = text.previousElementSibling;
  color.addEventListener("input", () => { if (hexColor(text.value) !== color.value) text.value = color.value; text.classList.remove("is-bad"); });
  text.addEventListener("input", () => {
    const c = hexColor(text.value); text.classList.toggle("is-bad", !c);
    if (c) { color.value = c; color.dispatchEvent(new Event("input", {bubbles: true})); }
  });
  text.addEventListener("change", () => { text.value = color.value; text.classList.remove("is-bad"); });   // not a colour: back to the last one
});
/** a section of a large dialog that opens and closes; what is open is remembered per user. force: open in any case */
const editOpen = () => { let v = {}; try { v = game.settings.get(MOD, "editOpen") ?? {}; } catch { /* not registered */ } return v; };
const section = (id, icon, title, body, force = false) => `<details class="nca-sec" data-sec="${id}"${force || (editOpen()[id] ?? id !== "lines") ? " open" : ""}><summary><i class="fas ${icon}"></i><strong>${title}</strong><small></small><i class="fas fa-chevron-down nca-sec-arrow"></i></summary><div class="nca-sec-body">${body}</div></details>`;
const check = (name, on, text, hint = "") => `<label class="nca-check-row"${hint ? ` title="${esc(hint)}"` : ""}><input type="checkbox" name="${name}"${on ? " checked" : ""}> ${text}</label>`;
/** one window per place, territory or list: a second click brings the open one to the front, with everything typed in it */
const openDialogs = new Map();
const isOpen = key => { const d = openDialogs.get(key); if (!d?.rendered) return false; d.bringToTop(); return true; };
const SECTION_DIALOG = {width: 480, classes: ["dialog", "nca-edit-dialog"]};
const sections = (html, dialog) => (html[0] ?? html).querySelectorAll(".nca-sec").forEach(d => {
  const head = d.querySelector("summary");
  head.addEventListener("click", () => game.settings.set(MOD, "editOpen", {...editOpen(), [d.dataset.sec]: !d.open}).catch(() => {}));   // the state is still the old one
  head.addEventListener("keydown", ev => { if (ev.key === "Enter") ev.stopPropagation(); });   // opens the section and does not save
  d.addEventListener("toggle", () => { if (dialog.rendered) dialog.setPosition({top: dialog.position.top, height: "auto"}); });   // stays on the screen
});
/** what is chosen, in the heads of the sections, and what "Always show" offers: only what the place has */
const placeSections = html => {
  const form = (html[0] ?? html).querySelector("form"), note = (id, text) => { const e = form.querySelector(`[data-sec="${id}"] summary small`); if (e) e.textContent = text; };
  const chosen = name => [...form.querySelectorAll(`[name=${name}]:checked`)], names = list => list.map(i => i.dataset.name).join(", ") || "none";
  const mode = form.showmode, fix = form.showfix, tags = form.querySelector(".nca-taglist");
  if (mode) { const s = fix.dataset.show; mode.value = s === "dyn" ? "dyn" : "fix"; }
  const follow = () => {
    note("cats", names(chosen("cat"))); note("lines", names(chosen("line")));
    if (!mode) return;
    const want = fix.value || fix.dataset.show, options = [["icon", form.img.value.trim() ? "Own icon" : form.icon.value === NO_ICON ? "Only the name" : "Chosen icon"], ...chosen("cat").map(i => [`cat:${i.value}`, `Category: ${i.dataset.name}`]), ...(chosen("line").length ? [["line", "Transit line (dot, with its line)"]] : [])];
    fix.replaceChildren(...options.map(([v, t]) => new Option(t, v))); fix.value = options.some(([v]) => v === want) ? want : "icon";
    fix.closest(".form-group").hidden = mode.value === "dyn";
  };
  const count = () => note("tags", String(tags.children.length || "none"));
  form.addEventListener("change", follow); form.addEventListener("input", ev => { if (ev.target.name === "img") follow(); }); form.addEventListener("click", ev => { if (ev.target.closest("[data-clear=img]")) follow(); });
  new MutationObserver(count).observe(tags, {childList: true}); count(); follow();
};
/** black or white, whatever is easier to read on this colour */
const textOn = c => { const [a, b, d] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)); return a * 0.299 + b * 0.587 + d * 0.114 > 130 ? "#000" : "#fff"; };
const tagVars = c => `--tag:${esc(c)};--tagt:${textOn(c)}`;
/** a random colour for a tag, as different as possible from the ones in use */
const freeColor = used => {
  const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), taken = used.map(rgb), hex = (h, s, l) => `#${[0, 8, 4].map(n => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0"); }).join("")}`;
  const gap = c => { const [r, g, b] = rgb(c); return Math.min(...taken.map(t => 2 * (r - t[0]) ** 2 + 4 * (g - t[1]) ** 2 + 3 * (b - t[2]) ** 2), Infinity); };
  return Array.from({length: 60}, () => { const c = hex(Math.random() * 360, 0.5 + Math.random() * 0.4, 0.4 + Math.random() * 0.32); return [c, gap(c)]; }).reduce((a, b) => b[1] > a[1] ? b : a)[0];
};
/** the tags of a place in its dialog: a field to choose from a coloured list or to type a new one, below the chosen ones; a click on one opens its name and colour */
const tagField = tags => `<div class="nca-tagedit" data-tags="${esc(JSON.stringify(tags))}"><div class="nca-tagpick"><div class="nca-tagrow"><div class="nca-tagbox"><input type="text" data-newtag maxlength="200" autocomplete="off" spellcheck="false" placeholder="Choose or type a tag …" title="Several new ones at once: separated by commas">
    <button type="button" class="nca-tagbtn" data-tagsopen tabindex="-1" title="Show all tags"><i class="fas fa-caret-down"></i></button></div><button type="button" class="nca-clear" data-addtag title="Add the typed tag"><i class="fas fa-plus"></i></button></div>
  <div class="nca-taglist"></div><div class="nca-tagmenu" hidden></div></div><div class="nca-tagpanel" hidden></div></div>`;
const placeCount = n => n ? `${n} place${n === 1 ? "" : "s"}` : "not used yet";
const tagEditor = html => {
  const root = (html[0] ?? html).querySelector(".nca-tagedit"), box = root.querySelector(".nca-tagpick"), cells = root.querySelector(".nca-taglist"), field = root.querySelector("[data-newtag]"), menu = root.querySelector(".nca-tagmenu"), panel = root.querySelector(".nca-tagpanel");
  /* every tag there is; from: its key before this dialog, null for a new one. The place in the list identifies a tag, since names can change here */
  const known = knownTags().map(([from, v]) => ({from, label: v.label, count: v.count, color: TAG_COLORS.get(from) ?? TAG_COLOR})), chosen = new Set();
  const named = label => known.find(t => tagKey(t.label) === tagKey(label)), create = (label, color) => known[known.push({from: null, label, count: 0, color}) - 1];
  let at = -1, current = null;   // the marked line of the list, the tag whose name and colour are open
  const chip = (t, more = "", inner = "") => `<span class="nca-chip nca-tag has-color" style="${tagVars(t.color)}"${more}><span class="nca-tagname">${esc(t.label)}</span>${inner}</span>`;
  const drawChips = () => {
    cells.innerHTML = [...chosen].map(t => chip(t, ` role="button" tabindex="0" data-chip="${known.indexOf(t)}"${t === current ? " data-current" : ""} title="${esc(t.label)} – click to change name and colour"`, `<button type="button" class="nca-tagx" data-deltag tabindex="-1" title="Remove from this place"><i class="fas fa-xmark"></i></button>`)).join("");
  };
  const edit = t => {
    current = t && t !== current ? t : null; if (current) open(false); drawChips(); panel.hidden = !current; if (!current) return void (panel.innerHTML = "");
    const now = current;
    panel.innerHTML = `<div class="nca-tagrow"><input type="text" data-tagname maxlength="30" value="${esc(now.label)}" title="Name of the tag">${colorField("tagcolor", now.color)}<button type="button" class="nca-clear" data-tagdone title="Close"><i class="fas fa-check"></i></button></div><p class="notes">Used so far: ${now.count ? placeCount(now.count) : "nowhere"}. Name and colour change everywhere when you save.</p>`;
    hexFields(panel); panel.querySelector("input[type=color]").addEventListener("input", ev => { now.color = ev.target.value; now.changed = true; drawChips(); });
    panel.querySelector("[data-tagname]").addEventListener("change", ev => rename(now, ev.target)); panel.scrollIntoView({block: "nearest"});
  };
  const rename = (t, input) => { t.label = newTagName(input.value, t.label, known.filter(o => o !== t).map(o => o.label)); t.changed = true; input.value = t.label; drawChips(); };
  /** a name that is typed but not confirmed yet counts as well */
  const settle = () => { const input = panel.querySelector("[data-tagname]"); if (current && input && input.value !== current.label) rename(current, input); };
  const add = t => { if (chosen.size < 20) chosen.add(t); drawChips(); };
  const options = () => { const q = tagKey(field.value.trim()); return known.filter(t => !chosen.has(t) && tagKey(t.label).includes(q)); };
  const drawMenu = () => {
    const list = options(), typed = cleanTags(field.value)[0], isNew = typed && !named(typed); at = Math.min(at, list.length - 1);
    menu.innerHTML = list.map((t, i) => `<div class="nca-tagopt${i === at ? " is-at" : ""}" data-pick="${known.indexOf(t)}">${chip(t)}</div>`).join("") + (isNew ? `<div class="nca-tagopt" data-addtag><i class="fas fa-plus"></i> Create "${esc(typed)}"</div>` : "") || `<div class="nca-tagnone">${known.length ? "No other tags" : "No tags yet – type one"}</div>`;
    menu.querySelector(".is-at")?.scrollIntoView({block: "nearest"});
  };
  const open = on => { if (on) { drawMenu(); if (menu.hidden) { menu.hidden = false; menu.scrollIntoView({block: "nearest"}); } } else { menu.hidden = true; at = -1; } };
  const changed = () => { field.value = ""; at = -1; if (!menu.hidden) open(true); };   // an open list stays open for the next one; it lies below the chosen ones
  /** what was typed: known tags keep their spelling and colour, new ones are created with a random colour */
  const typed = () => { for (const label of cleanTags(field.value)) add(named(label) ?? create(label, freeColor(known.map(t => t.color)))); changed(); };
  JSON.parse(root.dataset.tags).forEach(t => add(named(t) ?? create(t, TAG_COLOR)));
  menu.addEventListener("mousedown", ev => ev.preventDefault());   // the field keeps the focus
  root.addEventListener("click", ev => {
    const on = s => ev.target.closest(s), del = on("[data-deltag]"), option = on("[data-pick]"), tag = on("[data-chip]");
    if (del) { const t = known[del.closest("[data-chip]").dataset.chip]; chosen.delete(t); if (t === current) { settle(); edit(null); } else drawChips(); if (!menu.hidden) drawMenu(); }
    else if (tag) { settle(); edit(known[tag.dataset.chip]); }
    else if (on("[data-tagdone]")) { settle(); edit(null); }
    else if (option) { add(known[option.dataset.pick]); changed(); }
    else if (on("[data-addtag]")) { typed(); field.focus(); }
    else if (on("[data-tagsopen]")) { const show = menu.hidden; field.focus(); open(show); }
    else if (ev.target === field) open(true);
  });
  root.addEventListener("focusout", ev => { if (!box.contains(ev.relatedTarget)) open(false); });
  root.addEventListener("keydown", ev => {   // Enter works here and does not save the dialog
    if (ev.key !== "Enter" || ev.target === field) return;
    const tag = ev.target.matches("[data-chip]"); if (!tag && !ev.target.matches("[data-tagname]")) return;
    ev.preventDefault(); ev.stopPropagation(); settle(); edit(tag ? known[ev.target.dataset.chip] : null);
  });
  field.addEventListener("input", () => { if (field.value.includes(",")) typed(); at = field.value.trim() ? 0 : -1; open(true); });
  field.addEventListener("keydown", ev => {
    const list = options(), stop = () => { ev.preventDefault(); ev.stopPropagation(); };
    if (ev.key === "Enter") {
      stop(); const label = cleanTags(field.value)[0], exact = label && named(label);
      if (!exact && !menu.hidden && list[at] && (at > 0 || tagKey(list[at].label).startsWith(tagKey(field.value.trim())))) { add(list[at]); changed(); } else typed();
    }
    else if (ev.key === "ArrowDown" || ev.key === "ArrowUp") { stop(); at = Math.max(0, Math.min(list.length - 1, at + (ev.key === "ArrowDown" ? 1 : -1))); open(true); }
    else if (ev.key === "Escape" && !menu.hidden) { stop(); open(false); }
  });
  /* tags: those of the place; all: also the ones that were only changed */
  root.read = () => { settle(); typed(); return {tags: [...chosen].map(t => t.label), all: known.filter(t => chosen.has(t) || t.changed)}; };
};
/** the new name of a tag as it may be; empty or already taken by another one: the old name stays */
const newTagName = (value, old, others) => {
  const label = cleanTags([value])[0]; if (!label) return old;
  if (others.some(o => tagKey(o) === tagKey(label))) { notify(`NC Navigator: there is already a tag "${label}".`, "warn"); return old; }
  return label;
};
/** the tags of the dialog: {tags: the names for the place, all: [{from, label, color}] to save}; what was typed but not added yet counts as well */
const readTags = form => form.querySelector(".nca-tagedit").read();
/** GM: remember these tags with names and colours; from: the key a tag had before, so a new name reaches all its places. remove: keys of tags that leave the list and all places */
async function saveTags(tags, remove = []) {
  const old = cleanTagDefs(game.settings.get(MOD, "tagStyles")), defs = new Map(old), names = new Map(tags.filter(t => t.from).map(t => [t.from, t.label]));
  for (const k of remove) defs.delete(k);
  for (const [k, label] of names) if (tagKey(label) !== k) defs.delete(k);
  for (const {from, label, color} of tags) { const c = color.toLowerCase(); defs.set(tagKey(label), {label, color: c === TAG_COLOR && !old.get(from)?.color ? "" : c}); }   // the normal colour, never changed: stays without one
  const now = t => names.get(tagKey(t)) ?? (remove.includes(tagKey(t)) ? null : t), c = custom(); let touched = false;
  const renew = x => { if (!Array.isArray(x.tags)) return x; const list = cleanTags(x.tags.map(now).filter(Boolean)); if (JSON.stringify(list) === JSON.stringify(x.tags)) return x; touched = true; return {...x, tags: list}; };
  const next = {places: c.places.map(renew), edits: Object.fromEntries(Object.entries(c.edits).map(([k, x]) => [k, renew(x)]))};
  if (touched) await saveCustom(next);
  if (JSON.stringify(tagDefList(defs)) !== JSON.stringify(tagDefList(old))) await game.settings.set(MOD, "tagStyles", tagDefList(defs));
}
const dialogFields = html => { clearButtons(html); hexFields(html); };
const notify = (msg, type = "info") => ui.notifications?.[type]?.(msg);

// ------------------------------------------------------------------ data
function custom() {
  const c = game.settings.get(MOD, "custom") ?? {};
  return {places: Array.isArray(c.places) ? c.places : [], edits: c.edits && typeof c.edits === "object" ? c.edits : {}};
}
async function saveCustom(c) {
  if (!isGM()) return;
  await game.settings.set(MOD, "custom", {places: c.places, edits: c.edits});
}
/** all places (built-in with the GM's edits + own places); players do not get hidden ones */
function allPlaces({withHidden = isGM()} = {}) {
  const c = custom();
  const list = PLACES.map(p => ({...p, id: p.code, builtin: true, notes: "", hidden: false, ...(c.edits[p.code] ?? {})}))
    .concat(c.places.map(p => ({...p, builtin: false, district: p.district ?? "", cats: p.cats ?? []})))
    .map(p => ({...p, rawName: p.name ?? "", name: p.name || "Unnamed place"}));   // the GM may delete the name
  return withHidden ? list : list.filter(p => !p.hidden);
}
const placeById = id => allPlaces().find(p => p.id === id);
const districtName = d => DISTRICTS[d] ? DISTRICTS[d].name || `District ${d}` : "";
const catsOf = p => (p.cats ?? []).filter(c => CATEGORIES[c]);
/** the symbol of an own place: its image, the icon of its first category, or the chosen icon */
const BY_CAT = "by-category";
const isText = x => !x.builtin && x.icon === NO_ICON && !x.img;
const placeIcon = x => x.icon === NO_ICON ? "font" : x.icon === BY_CAT ? CATEGORIES[catsOf(x)[0]]?.icon ?? "location-dot" : x.icon || "location-dot";
const ownImage = x => `<img class="nca-ico" src="${esc(x.img)}" alt="" draggable="false" data-icon="${esc(placeIcon(x))}" data-color="${esc(x.color || "#ffd400")}"${x.tint ? ' crossorigin="anonymous"' : ""}>`;
/** tinted: the shape of the image filled with the colour of the place (the image itself lies invisible in it and reports when it cannot be loaded) */
const cssUrl = v => `url('${String(v).replace(/[\\'"()\s]/g, c => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`)}')`;
/** icons with a tip at the bottom stand on the point, all others have their centre on it */
const hasTip = icon => /(^|\s|fa-)(location-dot|location-pin|map-pin|thumbtack)$/.test(String(icon ?? ""));
const placeTip = x => !x.img && hasTip(placeIcon(x));
const placeSymbol = x => x.img ? x.tint ? `<span class="nca-ico is-tint" style="background-color:${esc(x.color || "#ffd400")};-webkit-mask-image:${esc(cssUrl(x.img))};mask-image:${esc(cssUrl(x.img))}">${ownImage(x)}</span>` : ownImage(x)
  : `<i class="fas fa-${esc(placeIcon(x))}" style="color:${esc(x.color || "#ffd400")}"></i>`;
/** an own image that cannot be loaded: the icon instead */
const iconInstead = ev => {
  const img = ev.target;
  if (img?.matches?.(".nca-pic img")) return img.closest(".nca-pic").remove();   // a picture that cannot be loaded
  if (img?.matches?.(".nca-area img")) return img.remove();   // a logo that cannot be loaded: the area stays
  if (!img?.matches?.("img.nca-ico")) return;
  const i = img.ownerDocument.createElement("i"); i.className = `fas fa-${img.dataset.icon}`; i.style.color = img.dataset.color; if (hasTip(img.dataset.icon)) img.closest(".nca-pin")?.classList.add("is-tip");
  (img.closest(".is-tint") ?? img).replaceWith(i);
};
/** which icon the map shows for a place: "dyn" the chosen one, but the one of its category or line while that is shown; "icon" always the chosen one;
 *  "cat:<key>" always the one of this category; "line" the dot of a station, which comes and goes with its line. Stations from older versions and SVG files have nothing set: "line" */
const showOf = x => {
  const s = x.builtin ? "icon" : x.show ?? "", line = linesOf(x).length > 0;
  if (s === "dyn" || s === "icon") return s;
  if (s === "line") return line ? s : "icon";
  if (s.startsWith("cat:")) return catsOf(x).includes(s.slice(4)) ? s : "icon";
  return line ? "line" : "dyn";
};
/** the size of one place on top of the icon size of the user */
const placeScale = x => PLACE_SIZES[x.size] ?? 1;
const byName = new Intl.Collator(undefined, {numeric: true, sensitivity: "base"}).compare;
/** favourites of this user (user flag "favs"): first in every list */
const favsOf = () => { const f = game.user?.getFlag?.(MOD, "favs"); return new Set(Array.isArray(f) ? f : []); };
const toggleFav = id => { const f = favsOf(); if (!f.delete(id)) f.add(id); return game.user.setFlag(MOD, "favs", [...f]); };
/** the places of a list: favourites, then the numbered ones in their order, then the others from A to Z */
const sorted = list => { const f = favsOf(); return [...list].sort((a, b) => f.has(b.id) - f.has(a.id) || b.builtin - a.builtin || (a.builtin ? 0 : byName(a.name, b.name))); };
const tagsOf = x => Array.isArray(x?.tags) ? x.tags : [];
const hasTag = (x, key) => tagsOf(x).some(t => tagKey(t) === key);
/** all tags of these places from A to Z: [key, {label, count}] */
function tagList(places) {
  const out = new Map();
  for (const x of places) for (const t of tagsOf(x)) { const k = tagKey(t), v = out.get(k); if (v) v.count++; else out.set(k, {label: t, count: 1}); }
  return [...out].sort((a, b) => byName(a[1].label, b[1].label));
}
/** the tags the GM created or used, and the colours of those that have one; a tag without one looks like the other chips */
let TAGS = new Map(), TAG_COLORS = new Map();
const TAG_COLOR = "#c4a062";
const readTagColors = () => { TAGS = cleanTagDefs(game.settings.get(MOD, "tagStyles")); TAG_COLORS = new Map([...TAGS].filter(([, t]) => t.color).map(([k, t]) => [k, t.color])); };
/** every tag there is, also those no place has yet: [key, {label, count}] from A to Z */
const knownTags = () => [...new Map([...[...TAGS].map(([k, t]) => [k, {label: t.label, count: 0}]), ...tagList(allPlaces())])].sort((a, b) => byName(a[1].label, b[1].label));
const tagStyle = k => TAG_COLORS.has(k) ? ` style="${tagVars(TAG_COLORS.get(k))}"` : "";
const tagChip = (k, label, count = null) => `<button type="button" class="nca-chip nca-tag${TAG_COLORS.has(k) ? " has-color" : ""}"${tagStyle(k)} data-tag="${esc(k)}" title="${esc(`All places with the tag "${label}"`)}"><i class="fas fa-tag"></i> ${esc(label)}${count === null ? "" : ` <b>${count}</b>`}</button>`;
const catIcon = c => `<i class="fas fa-${esc(CATEGORIES[c]?.icon ?? "circle")}"></i>`;
// district areas: hit test with Path2D in map pixels
let districtCtx = null, districtShapes = null;
function districtAt(x, y) {
  if (!districtShapes) {
    districtCtx = document.createElement("canvas").getContext("2d");
    districtShapes = Object.entries(DISTRICT_PATHS).map(([k, d]) => [k, new Path2D(d)]);
  }
  const px = x * IMG.w, py = y * IMG.h;
  for (const [k, p] of districtShapes) if (districtCtx.isPointInPath(p, px, py, "evenodd")) return k;
  return null;
}
const zoneAt = (x, y) => mapReady ? districtAt(x, y) : null;   // for the mouse
// shared district marks: every user marks districts in their own user flag – everybody sees them live
const marksOf = u => (Array.isArray(u?.getFlag?.(MOD, "marks")) ? u.getFlag(MOD, "marks") : []).filter(k => DISTRICTS[k]);
const userColor = u => u?.color?.css ?? (typeof u?.color === "string" ? u.color : u?.color?.toString?.()) ?? "#888";
/** district → users who marked it, in the order of the users list */
function allMarks() {
  const out = {};
  for (const u of game.users) for (const k of marksOf(u)) (out[k] ??= []).push(u);
  return out;
}
// shared POI marks (a click on a POI): user flag "pmarks" – like the district marks
const pmarksOf = u => Array.isArray(u?.getFlag?.(MOD, "pmarks")) ? u.getFlag(MOD, "pmarks") : [];
function allPMarks() {
  const out = {};
  for (const u of game.users) for (const id of pmarksOf(u)) (out[id] ??= []).push(u);
  return out;
}
async function togglePMark(id) {
  const mine = pmarksOf(game.user);
  await game.user.setFlag(MOD, "pmarks", mine.includes(id) ? mine.filter(x => x !== id) : [...mine, id]);
}
// shared line marks (a click on a transit line): user flag "lmarks" – like the district marks
const lmarksOf = u => (Array.isArray(u?.getFlag?.(MOD, "lmarks")) ? u.getFlag(MOD, "lmarks") : []).filter(id => lineById(id));
function allLMarks() {
  const out = {};
  for (const u of game.users) for (const id of lmarksOf(u)) (out[id] ??= []).push(u);
  return out;
}
async function toggleLMark(id) {
  const mine = lmarksOf(game.user);
  await game.user.setFlag(MOD, "lmarks", mine.includes(id) ? mine.filter(x => x !== id) : [...mine, id]);
}
async function toggleMark(k) {
  const mine = marksOf(game.user);
  await game.user.setFlag(MOD, "marks", mine.includes(k) ? mine.filter(x => x !== k) : [...mine, k]);
}
/** remove a mark for EVERYBODY: a district's marks of all users, or all pins on a place.
 *  Only the GM may change other users' data – players send the request to the active GM. */
async function unmarkAll(kind, id) {
  if (!isGM()) {
    if (kind === "district" && marksOf(game.user).includes(id)) await toggleMark(id);
    if (kind === "pmark" && pmarksOf(game.user).includes(id)) await togglePMark(id);
    if (kind === "lmark" && lmarksOf(game.user).includes(id)) await toggleLMark(id);
    if (kind === "place") for (const p of pointsOf(game.user)) if (p.type === "pin" && pinPlace(p)?.id === id) await removePoint(p.id);
    if (kind === "dpin") for (const p of pointsOf(game.user)) if (pinDistrict(p) === id) await removePoint(p.id);
    const others = kind === "district" ? game.users.some(u => u.id !== game.user.id && marksOf(u).includes(id))
      : kind === "pmark" ? game.users.some(u => u.id !== game.user.id && pmarksOf(u).includes(id))
      : kind === "lmark" ? game.users.some(u => u.id !== game.user.id && lmarksOf(u).includes(id))
      : kind === "dpin" ? game.users.some(u => u.id !== game.user.id && pointsOf(u).some(p => pinDistrict(p) === id))
      : game.users.some(u => u.id !== game.user.id && pointsOf(u).some(p => p.type === "pin" && pinPlace(p)?.id === id));
    if (others) {
      if (!game.users.some(u => u.isGM && u.active)) return notify("The marks of the other players can only be removed while a GM is online.", "warn");
      game.socket.emit(`module.${MOD}`, {action: "unmark", kind, id});
    }
    return;
  }
  for (const u of game.users) {
    if (kind === "district") {
      const m = marksOf(u);
      if (m.includes(id)) await u.setFlag(MOD, "marks", m.filter(x => x !== id));
    } else if (kind === "pmark") {
      const m = pmarksOf(u);
      if (m.includes(id)) await u.setFlag(MOD, "pmarks", m.filter(x => x !== id));
    } else if (kind === "lmark") {
      const m = lmarksOf(u);
      if (m.includes(id)) await u.setFlag(MOD, "lmarks", m.filter(x => x !== id));
    } else {
      const list = pointsOf(u), keep = list.filter(p => kind === "dpin" ? pinDistrict(p) !== id : !(p.type === "pin" && pinPlace(p)?.id === id));
      if (keep.length !== list.length) await u.setFlag(MOD, "points", keep);
    }
  }
}
// ---------- journals: every district and every place can link its own journal (entry or page) ----------
const journalLinks = () => { const j = game.settings.get(MOD, "journals"); return j && typeof j === "object" ? j : {}; };
const journalOf = key => journalLinks()[key] ?? null;
const journalDoc = key => { const u = journalOf(key); return u ? (globalThis.fromUuidSync?.(u) ?? null) : null; };
const journalLabel = doc => !doc ? "" : doc.documentName === "JournalEntryPage" ? `${doc.parent?.name} › ${doc.name}` : doc.name;
async function setJournal(key, uuid) {
  if (!isGM()) return;
  const j = {...journalLinks()};
  if (uuid) j[key] = uuid; else delete j[key];
  await game.settings.set(MOD, "journals", j);
}
/** left-click: open the linked journal (a page opens on that page) */
async function openJournal(key, what) {
  const uuid = journalOf(key);
  if (!uuid) return notify(`No journal linked to ${what}${isGM() ? " – right-click the Journal button to link one." : "."}`, "warn");
  const doc = await fromUuid(uuid);
  if (!doc) return notify(`The journal linked to ${what} was not found${isGM() ? " – right-click the Journal button to link another one." : "."}`, "warn");
  const isPage = doc.documentName === "JournalEntryPage", entry = isPage ? doc.parent : doc;
  const level = CONST.DOCUMENT_OWNERSHIP_LEVELS?.OBSERVER ?? 2;
  if (!doc.testUserPermission(game.user, level) && !entry?.testUserPermission(game.user, level))
    return notify("You may not view this journal – the GM must give players Observer permission.", "warn");
  entry.sheet.render(true, isPage ? {pageId: doc.id} : {});
}
/** right-click (GM): link a journal or one of its pages – from the list or by dropping it from the sidebar */
function chooseJournal(key, what) {
  if (!isGM()) return;
  const current = journalOf(key);
  const folderPath = f => f ? [folderPath(f.folder), f.name].filter(Boolean).join(" › ") : "";
  const entries = [...game.journal].sort((a, b) => a.name.localeCompare(b.name));
  const options = entries.map(e => {
    const where = folderPath(e.folder);
    const pages = [...e.pages].sort((a, b) => a.sort - b.sort)
      .map(p => `<option value="${esc(p.uuid)}"${p.uuid === current ? " selected" : ""}>\u00a0\u00a0\u00a0› ${esc(p.name)}</option>`).join("");
    return `<option value="${esc(e.uuid)}"${e.uuid === current ? " selected" : ""} style="font-weight:bold">${esc(e.name)}${where ? ` (${esc(where)})` : ""}</option>${pages}`;
  }).join("");
  const content = `<form class="nca-journal-pick">
    <p class="notes" style="margin:0 0 6px">Journal for <b>${esc(what)}</b>: choose a journal or one of its pages – or drop one from the sidebar here.</p>
    <input type="text" name="search" placeholder="Search …" style="margin-bottom:4px">
    <select name="journal" size="14" style="width:100%;height:auto">${options}</select>
    <p class="notes" style="margin:6px 0 0">Linked now: <b data-current>${esc(journalLabel(journalDoc(key)) || "—")}</b></p>
  </form>`;
  new Dialog({
    title: `Journal: ${what}`,
    content,
    buttons: {
      link: {icon: '<i class="fas fa-link"></i>', label: "Link", callback: html => {
        const uuid = (html[0] ?? html).querySelector("[name=journal]").value;
        if (uuid) setJournal(key, uuid);
      }},
      unlink: {icon: '<i class="fas fa-link-slash"></i>', label: "Unlink", callback: () => setJournal(key, null)},
      cancel: {icon: '<i class="fas fa-times"></i>', label: "Cancel"},
    },
    default: "link",
    render: html => {
      const root = html[0] ?? html, select = root.querySelector("[name=journal]");
      const all = [...select.options].map(o => ({o, text: o.textContent.toLowerCase(), entry: o.value.split(".").slice(0, 2).join(".")}));
      root.querySelector("[name=search]").addEventListener("input", ev => {
        const q = ev.target.value.trim().toLowerCase();
        const hit = new Set(all.filter(x => !q || x.text.includes(q)).map(x => x.o.value));
        const entriesShown = new Set(all.filter(x => hit.has(x.o.value)).map(x => x.entry));
        for (const x of all) x.o.hidden = !(hit.has(x.o.value) || hit.has(x.entry) || (x.o.value === x.entry && entriesShown.has(x.entry)));
      });
      select.addEventListener("dblclick", () => root.closest(".app")?.querySelector(".dialog-button.link")?.click());
      root.addEventListener("dragover", ev => ev.preventDefault());
      root.addEventListener("drop", ev => {
        ev.preventDefault();
        let data; try { data = JSON.parse(ev.dataTransfer?.getData("text/plain") ?? ""); } catch { return; }
        if (!["JournalEntry", "JournalEntryPage"].includes(data?.type) || !data.uuid) return notify("Drop a journal or a journal page here.", "warn");
        if (![...select.options].some(o => o.value === data.uuid)) return notify("That journal is not in this world (compendium journals cannot be linked).", "warn");
        select.value = data.uuid;
        root.querySelector("[data-current]").textContent = select.selectedOptions[0]?.textContent?.trim() ?? "";
      });
      select.selectedOptions[0]?.scrollIntoView({block: "center"});
    },
  }, {width: 460}).render(true);
}
/** the Journal button of a card */
function journalButton(key, what) {
  const doc = journalDoc(key), linked = !!journalOf(key);
  if (!linked && !isGM()) return `<button type="button" class="nca-journal" disabled title="No journal linked"><i class="fas fa-book"></i> Journal</button>`;
  const title = linked ? `Open the journal${doc ? ` "${journalLabel(doc)}"` : ""}` : "No journal linked yet";
  return `<button type="button" class="nca-journal ${linked ? "is-linked" : "is-empty"}" data-journal="${esc(key)}" data-what="${esc(what)}"
    title="${esc(title + (isGM() ? " – right-click: link a journal" : ""))}"><i class="fas fa-book${linked ? "-open" : ""}"></i> Journal</button>`;
}
// ---------- position markers: every user has "I am here", "We are here" and any number of arrows, in the user colour ----------
const POINT_TYPES = {
  me: {label: "I am here", icon: "fa-street-view", single: true, deflt: u => u.name},
  we: {label: "We are here", icon: "fa-people-group", single: true, deflt: u => `${u.name}'s crew`},
  pin: {label: "Marked location", icon: "fa-thumbtack", single: false, deflt: () => "Marked location"},
};
const pointsOf = u => (Array.isArray(u?.getFlag?.(MOD, "points")) ? u.getFlag(MOD, "points") : []).filter(p => POINT_TYPES[p?.type]);
/** the place a pin stands on: stored when it was set from a place card, else a place box right under it */
function pinPlace(p) {
  if (p?.type !== "pin" || pinDistrict(p)) return null;
  if (p.placeId) { const x = placeById(p.placeId); if (x) return x; }
  return allPlaces().find(x => (x.builtin || !linesOf(x).length) && Math.abs(x.x - p.x) * IMG.w <= HIT.w / 2 + 2 && Math.abs(x.y - p.y) * IMG.h <= HIT.h / 2 + 2) ?? null;
}
/** the district a pin belongs to (set with "Mark Location" in a district card) */
const pinDistrict = p => {
  if (p?.type !== "pin") return null;
  if (p.districtId) return DISTRICTS[p.districtId] ? p.districtId : null;
  return null;
};
function pinsOnDistrict(k) {
  const out = [];
  for (const u of game.users) for (const p of pointsOf(u)) if (pinDistrict(p) === k) out.push({u, p});
  return out;
}
/** a marker's symbol: own choice for free markers, else the type's */
const MARKER_ICONS = ["thumbtack", "location-dot", "star", "flag", "crosshairs", "bullseye", "skull", "triangle-exclamation", "house", "car", "motorcycle", "briefcase", "user-secret", "people-group", "street-view", "eye"];
const pointIcon = p => (p.icon && MARKER_ICONS.includes(p.icon) && !pinPlace(p) && !pinDistrict(p)) ? `fa-${p.icon}` : POINT_TYPES[p.type].icon;
const pointName = (u, p) => p.name || (pinPlace(p)?.name) || (pinDistrict(p) && districtName(pinDistrict(p))) || POINT_TYPES[p.type].deflt(u);
/** all pins on a place (any user) */
function pinsOnPlace(place) {
  const out = [];
  for (const u of game.users) for (const p of pointsOf(u)) if (pinPlace(p)?.id === place.id) out.push({u, p});
  return out;
}
function findPoint(uid, pid) { const u = game.users.get(uid); const p = u && pointsOf(u).find(x => x.id === pid); return p ? {u, p} : null; }
/** place one of my markers (I am here / We are here move, arrows are added) – returns the point */
async function setPoint(type, pt) {
  let list = pointsOf(game.user), point;
  if (POINT_TYPES[type].single && (point = list.find(p => p.type === type))) {
    point = {...point, x: pt.x, y: pt.y};
    list = list.map(p => p.id === point.id ? point : p);
  } else {
    point = {id: foundry.utils.randomID(), type, x: pt.x, y: pt.y, name: "",
      ...(type === "pin" && pt.placeId ? {placeId: pt.placeId} : {}), ...(type === "pin" && pt.districtId ? {districtId: pt.districtId} : {})};
    list = [...list, point];
  }
  await game.user.setFlag(MOD, "points", list);
  return point;
}
async function patchPoint(pid, patch) {
  await game.user.setFlag(MOD, "points", pointsOf(game.user).map(p => p.id === pid ? {...p, ...patch} : p));
}
async function removePoint(pid) {
  await game.user.setFlag(MOD, "points", pointsOf(game.user).filter(p => p.id !== pid));
}
// ---------- battlemaps: every district and every place can link its own scene ----------
const sceneLinks = () => { const j = game.settings.get(MOD, "scenes"); return j && typeof j === "object" ? j : {}; };
const sceneOf = key => sceneLinks()[key] ?? null;
const sceneDoc = key => { const u = sceneOf(key); return u ? (globalThis.fromUuidSync?.(u) ?? null) : null; };
async function setScene(key, uuid) {
  if (!isGM()) return;
  const j = {...sceneLinks()};
  if (uuid) j[key] = uuid; else delete j[key];
  await game.settings.set(MOD, "scenes", j);
}
/** left-click: view the linked scene */
async function openScene(key, what) {
  const uuid = sceneOf(key);
  if (!uuid) return notify(`No battlemap linked to ${what}${isGM() ? " – right-click the Battlemap button to link a scene." : "."}`, "warn");
  const scene = await fromUuid(uuid);
  if (!scene) return notify(`The battlemap linked to ${what} was not found${isGM() ? " – right-click the Battlemap button to link another scene." : "."}`, "warn");
  const level = CONST.DOCUMENT_OWNERSHIP_LEVELS?.LIMITED ?? 1;
  if (!isGM() && !scene.testUserPermission(game.user, level))
    return notify("You may not view this battlemap – the GM must give players at least Limited permission for the scene.", "warn");
  await scene.view();
}
/** right-click (GM): link a scene – from the list or by dropping it from the Scenes directory */
function chooseScene(key, what) {
  if (!isGM()) return;
  const current = sceneOf(key);
  const folderPath = f => f ? [folderPath(f.folder), f.name].filter(Boolean).join(" › ") : "";
  const scenes = [...game.scenes].sort((a, b) => a.name.localeCompare(b.name));
  const options = scenes.map(sc => `<option value="${esc(sc.uuid)}"${sc.uuid === current ? " selected" : ""}>${esc(sc.navName || sc.name)}${sc.folder ? ` (${esc(folderPath(sc.folder))})` : ""}</option>`).join("");
  const content = `<form class="nca-journal-pick">
    <p class="notes" style="margin:0 0 6px">Battlemap for <b>${esc(what)}</b>: choose a scene – or drop one from the Scenes directory here.</p>
    <input type="text" name="search" placeholder="Search …" style="margin-bottom:4px">
    <select name="scene" size="14" style="width:100%;height:auto">${options}</select>
    <p class="notes" style="margin:6px 0 0">Linked now: <b data-current>${esc(sceneDoc(key)?.name ?? "—")}</b></p>
  </form>`;
  new Dialog({
    title: `Battlemap: ${what}`,
    content,
    buttons: {
      link: {icon: '<i class="fas fa-link"></i>', label: "Link", callback: html => {
        const uuid = (html[0] ?? html).querySelector("[name=scene]").value;
        if (uuid) setScene(key, uuid);
      }},
      unlink: {icon: '<i class="fas fa-link-slash"></i>', label: "Unlink", callback: () => setScene(key, null)},
      cancel: {icon: '<i class="fas fa-times"></i>', label: "Cancel"},
    },
    default: "link",
    render: html => {
      const root = html[0] ?? html, select = root.querySelector("[name=scene]");
      root.querySelector("[name=search]").addEventListener("input", ev => {
        const q = ev.target.value.trim().toLowerCase();
        for (const o of select.options) o.hidden = !!q && !o.textContent.toLowerCase().includes(q);
      });
      select.addEventListener("dblclick", () => root.closest(".app")?.querySelector(".dialog-button.link")?.click());
      root.addEventListener("dragover", ev => ev.preventDefault());
      root.addEventListener("drop", ev => {
        ev.preventDefault();
        let data; try { data = JSON.parse(ev.dataTransfer?.getData("text/plain") ?? ""); } catch { return; }
        if (data?.type !== "Scene" || !data.uuid) return notify("Drop a scene here.", "warn");
        if (![...select.options].some(o => o.value === data.uuid)) return notify("That scene is not in this world (compendium scenes cannot be linked).", "warn");
        select.value = data.uuid;
        root.querySelector("[data-current]").textContent = select.selectedOptions[0]?.textContent?.trim() ?? "";
      });
      select.selectedOptions[0]?.scrollIntoView({block: "center"});
    },
  }, {width: 420}).render(true);
}
/** the Battlemap button of a card */
function sceneButton(key, what) {
  const doc = sceneDoc(key), linked = !!sceneOf(key);
  if (!linked && !isGM()) return `<button type="button" class="nca-scene" disabled title="No battlemap linked"><i class="fas fa-map"></i> Battlemap</button>`;
  const title = linked ? `Open the battlemap${doc ? ` "${doc.name}"` : ""}` : "No battlemap linked yet";
  return `<button type="button" class="nca-scene ${linked ? "is-linked" : "is-empty"}" data-scene="${esc(key)}" data-what="${esc(what)}"
    title="${esc(title + (isGM() ? " – right-click: link a scene" : ""))}"><i class="fas fa-map${linked ? "-location-dot" : ""}"></i> Battlemap</button>`;
}
const kmPerMapWidth = () => Number(game.settings.get(MOD, "mapWidthKm")) || 10;

// ------------------------------------------------------------------ routing on the street map
/** the pixels of an image. Hosts like The Forge keep the files on another server: the browser only lets us read those
 *  when they were asked for with crossOrigin – and a copy in its cache may still be one without that permission. */
async function readableImage(src) {
  const load = (url, cors) => new Promise((resolve, reject) => {
    const img = new Image(), timer = setTimeout(() => { reject(new Error("the street map does not load")); img.src = ""; }, 30000);
    if (cors) img.crossOrigin = "anonymous";
    img.onload = () => { clearTimeout(timer); resolve(img); };
    img.onerror = () => { clearTimeout(timer); reject(new Error("the street map could not be loaded")); };
    img.src = url;
  });
  const read = img => {
    const cv = document.createElement("canvas"), k = Math.min(1, 2000 / Math.max(img.width, img.height));   // large masks are scaled down
    const w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k));
    cv.width = w; cv.height = h;
    const ctx = cv.getContext("2d", {willReadFrequently: true});
    ctx.drawImage(img, 0, 0, w, h);
    return {data: ctx.getImageData(0, 0, w, h).data, w, h};
  };
  try { return read(await load(src, true)); }
  catch (first) {
    console.warn(MOD, "street map: second try without the browser cache", first);
    let url = "";
    try {
      const res = await fetch(src, {cache: "reload", signal: AbortSignal.timeout(30000)}); if (!res.ok) throw new Error(`status ${res.status}`);
      url = URL.createObjectURL(await res.blob());
      return read(await load(url, false));
    } catch (e) { console.error(MOD, "street map:", src, e); throw new Error("the street map cannot be read"); }
    finally { if (url) URL.revokeObjectURL(url); }
  }
}
/** the search on the street map. Uses nothing from outside this class: its source also runs in a worker. */
class StreetGrid {
  constructor(W, H, grid) { this.W = W; this.H = H; this.grid = grid; }   // grid: 0 water, 1 land, 2 street
  /** nearest passable cell (street preferred) around a grid point */
  snap(gx, gy) {
    const {W, H, grid} = this;
    gx = Math.min(W - 1, Math.max(0, Math.round(gx))); gy = Math.min(H - 1, Math.max(0, Math.round(gy)));
    let land = null;
    for (let r = 0; r < 80; r++) {
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = gx + dx, y = gy + dy;
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const v = grid[y * W + x];
        if (v === 2) return y * W + x;
        if (v === 1 && land === null) land = y * W + x;
      }
      if (land !== null && r > 6) return land;
    }
    return land;
  }
  /** A* over streets (cost 1) and open land (cost 6); water is blocked. a, b: normalized points */
  route(a, b) {
    const {W, H, grid} = this;
    const s = this.snap(a.x * W, a.y * H), t = this.snap(b.x * W, b.y * H);
    if (s === null || t === null) return null;
    const N = W * H, g = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
    const tx = t % W, ty = (t / W) | 0;
    const h = i => { const dx = (i % W) - tx, dy = ((i / W) | 0) - ty; return Math.sqrt(dx * dx + dy * dy); };
    // binary heap of [f, index]
    let heapI = new Int32Array(1 << 16), heapF = new Float64Array(1 << 16), size = 0;
    const push = (i, f) => {
      if (size >= heapI.length) { const ni = new Int32Array(heapI.length * 2), nf = new Float64Array(heapI.length * 2); ni.set(heapI); nf.set(heapF); heapI = ni; heapF = nf; }
      let k = size++;
      while (k > 0) { const p = (k - 1) >> 1; if (heapF[p] <= f) break; heapI[k] = heapI[p]; heapF[k] = heapF[p]; k = p; }
      heapI[k] = i; heapF[k] = f;
    };
    const pop = () => {
      const top = heapI[0], li = heapI[--size], lf = heapF[size];
      let k = 0;
      for (;;) {
        let c = 2 * k + 1; if (c >= size) break;
        if (c + 1 < size && heapF[c + 1] < heapF[c]) c++;
        if (heapF[c] >= lf) break;
        heapI[k] = heapI[c]; heapF[k] = heapF[c]; k = c;
      }
      heapI[k] = li; heapF[k] = lf;
      return top;
    };
    const DX = [1, -1, 0, 0, 1, 1, -1, -1], DY = [0, 0, 1, -1, 1, -1, 1, -1], DC = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];
    g[s] = 0; push(s, h(s));
    let found = false;
    while (size) {
      const i = pop();
      if (closed[i]) continue;
      if (i === t) { found = true; break; }
      closed[i] = 1;
      const x = i % W, y = (i / W) | 0;
      for (let d = 0; d < 8; d++) {
        const nx = x + DX[d], ny = y + DY[d];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx, v = grid[j];
        if (!v || closed[j]) continue;
        const step = DC[d] * (v === 2 ? 1 : 6);
        const ng = g[i] + step;
        if (ng < g[j]) { g[j] = ng; from[j] = i; push(j, ng + h(j)); }
      }
    }
    if (!found) return null;
    const cells = [];
    for (let i = t; i !== -1; i = from[i]) cells.push(i);
    cells.reverse();
    let len = 0;
    const pts = cells.map(i => [(i % W + 0.5) / W, (((i / W) | 0) + 0.5) / H]);
    for (let k = 1; k < cells.length; k++) {
      const dx = (cells[k] % W) - (cells[k - 1] % W), dy = ((cells[k] / W) | 0) - ((cells[k - 1] / W) | 0);
      len += Math.sqrt(dx * dx + dy * dy);
    }
    // the stretch from the clicked points to the street
    const lead = (p, c) => Math.hypot(p.x * W - (c % W + 0.5), p.y * H - (((c / W) | 0) + 0.5));
    len += lead(a, s) + lead(b, t);
    return {points: [[a.x, a.y], ...this.simplify(pts, 1.2 / W), [b.x, b.y]], len: len / W};
  }
  /** Ramer–Douglas–Peucker on normalized points */
  simplify(pts, eps) {
    if (pts.length < 3) return pts;
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop(); let max = 0, idx = -1;
      const [ax, ay] = pts[a], [bx, by] = pts[b], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-9;
      for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / L; if (d > max) { max = d; idx = i; } }
      if (max > eps && idx > 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
    }
    return pts.filter((_, i) => keep[i]);
  }
}
/** the street map and its routes. The search runs in the background (worker), so that Foundry goes on meanwhile; where a browser or host does not allow that, it runs here. */
class Router {
  constructor() { this.ready = null; this.streets = null; this.jobs = new Map(); this.count = 0; }
  load() {
    this.ready ??= readableImage(maskSrc()).then(({data, w, h}) => {
      const grid = new Uint8Array(w * h);
      for (let i = 0; i < grid.length; i++) { const v = data[i * 4]; grid[i] = v > 190 ? 2 : v > 60 ? 1 : 0; }
      this.streets = new StreetGrid(w, h, grid);
      this.startWorker();
      return this;
    }).catch(e => { this.ready = null; throw e; });   // the next route tries again
    return this.ready;
  }
  startWorker() {
    if (this.closed) return;
    let url = "";
    try {
      url = URL.createObjectURL(new Blob([`const Grid = (${StreetGrid}); let g; onmessage = ({data: d}) => { if (d.grid) g = new Grid(d.W, d.H, d.grid); else postMessage({id: d.id, way: g.route(d.a, d.b)}); };`], {type: "text/javascript"}));
      const worker = this.worker = new Worker(url), {W, H, grid} = this.streets;
      worker.onmessage = ({data: {id, way}}) => { this.jobs.get(id)?.done(way); this.jobs.delete(id); };
      worker.onerror = ev => { ev.preventDefault?.(); this.stopWorker(); };
      worker.postMessage({W, H, grid});
    } catch (e) { this.stopWorker(); }
    finally { if (url) setTimeout(() => URL.revokeObjectURL(url), 10000); }
  }
  /** no worker (any more): what is still open is searched here */
  stopWorker() {
    this.worker?.terminate(); this.worker = null;
    const open = [...this.jobs.values()]; this.jobs.clear();
    for (const {a, b, done} of open) done(this.streets.route(a, b));
  }
  /** the street map was replaced */
  close() { this.closed = true; if (this.streets) this.stopWorker(); }
  /** the way over the streets between two normalized points → {points, km} or null */
  async route(a, b) {
    const p = {x: a.x, y: a.y}, q = {x: b.x, y: b.y};
    const way = !this.worker ? this.streets.route(p, q) : await new Promise(done => {
      const id = ++this.count, timer = setTimeout(() => { if (this.jobs.has(id)) this.stopWorker(); }, 15000);
      this.jobs.set(id, {a: p, b: q, done: w => { clearTimeout(timer); done(w); }});
      this.worker.postMessage({id, a: p, b: q});
    });
    return way && {points: way.points, km: way.len * kmPerMapWidth()};
  }
}
let router = new Router();   // replaced when the GM chooses another street map
const fmtTime = h => { const m = Math.max(1, Math.round(h * 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`; };
const fmtKm = km => km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`;

// ------------------------------------------------------------------ the map window
/** v0.10: a window of the V13 kind (ApplicationV2) – title bar with ⋮ menu and Close like every V13 window.
 *  A window lives from openMap() to close(); reopening makes a new one, which waits until the old one is gone (same id) */
class NavigatorMap extends foundry.applications.api.ApplicationV2 {
  static instance = null;
  static closing = Promise.resolve();
  static DEFAULT_OPTIONS = {
    id: "nc-navigator",
    classes: ["nc-navigator", "themed", "theme-dark"],
    position: {width: 1180, height: 820},
    window: {
      title: "NC Navigator", resizable: true, minimizable: true,
      // the ⋮ menu (GM only – without entries V13 hides the button). Action names and icons of Combat HUD dX, so its
      // window button settings ("Show Players", "Close for players") also cover the map
      controls: [
        {action: "showPlayers", icon: "fa-solid fa-eye", label: "Show to Players", visible: () => isGM()},
        {action: "dxCloseForPlayers", icon: "fa-solid fa-eye-slash", label: "Close for Players", visible: () => isGM()},
        {action: "mapSettings", icon: "fa-solid fa-gear", label: "Map Settings", visible: () => isGM()},
      ],
    },
    actions: {
      showPlayers() { this.showToPlayers(); },
      dxCloseForPlayers() { this.closeForPlayers(); },
      mapSettings() { openSettings(); },
    },
  };
  constructor(options) {
    super(options);
    this.view = null; this.route = null; this.mode = null; this.query = ""; this.loadShown();
    this.nav = [{type: "home"}];    // home → district (with category filter) / category → place
  }
  /** Districts and NCART: what this user switched on last is there again when the window opens */
  loadShown() {
    let v = {}; try { v = game.settings.get(MOD, "shown") ?? {}; } catch { /* not registered */ }
    this.showAll = !!v.districts; this.showTransit = !!v.transit; this.transitOff = new Set(Array.isArray(v.off) ? v.off : []); this.showAreas = v.areas !== false;   // territories are visible until they are switched off
  }
  saveShown() { game.settings.set(MOD, "shown", {districts: this.showAll, transit: this.showTransit, off: [...this.transitOff], areas: this.showAreas}).catch(e => console.warn(MOD, e)); }
  get cur() { return this.nav[this.nav.length - 1]; }
  /** the district shown as context (the district view, or the one a place was opened from) */
  get ctxDistrict() {
    for (let i = this.nav.length - 1; i >= 0; i--) { const n = this.nav[i]; if (n.type === "district") return n; if (n.type === "home" || n.type === "cat") return null; }
    return null;
  }
  /** the line whose card is open, or the one a station was opened from */
  get ctxLine() { return this.nav.findLast(n => n.type === "line")?.id ?? null; }
  get ctxCat() {
    for (let i = this.nav.length - 1; i >= 0; i--) { const n = this.nav[i]; if (n.type === "cat") return n.id; if (n.type === "district") return n.cat ?? null; if (n.type === "home") return null; }
    return null;
  }

  get ctxTag() { return this.nav.findLast(n => n.type === "tag" || n.type === "district" || n.type === "cat")?.type === "tag" ? this.nav.findLast(n => n.type === "tag").id : null; }

  async _renderHTML() {
    const gm = isGM();
    const paths = districtSVG();
    const html = `<aside class="nca-side">
        <div class="nca-search"><button type="button" class="nca-tab-home" data-tab="home" title="Overview: all districts and categories"><i class="fas fa-house"></i><span class="nca-tab-name">Overview</span></button><i class="fas fa-magnifying-glass nca-search-icon" title="Search"></i><input type="text" name="q" placeholder="Search …" title="Search places, codes, districts, gangs" value="${esc(this.query)}"></div>
        <div class="nca-tabs">
          <button type="button" class="nca-tab-arrow" data-tabscroll="-1" title="Scroll left" hidden><i class="fas fa-chevron-left"></i></button>
          <div class="nca-tabs-scroll"></div>
          <button type="button" class="nca-tab-arrow" data-tabscroll="1" title="Scroll right" hidden><i class="fas fa-chevron-right"></i></button>
        </div>
        <div class="nca-panel"></div>
      </aside>
      <section class="nca-map">
        <div class="nca-viewport">
          <div class="nca-stage" style="width:${IMG.w}px;height:${IMG.h}px">
            <img class="nca-mapimg" width="${IMG.w}" height="${IMG.h}" draggable="false" alt="" hidden>
            <div class="nca-areas"></div>
            <svg class="nca-districts" viewBox="0 0 ${IMG.w} ${IMG.h}" width="${IMG.w}" height="${IMG.h}">${paths}</svg>
            <svg class="nca-transit" viewBox="0 0 ${IMG.w} ${IMG.h}" width="${IMG.w}" height="${IMG.h}"></svg>
            <svg class="nca-route" viewBox="0 0 ${IMG.w} ${IMG.h}" width="${IMG.w}" height="${IMG.h}"></svg>
            <div class="nca-layer"></div>
          </div>
        </div>
        <button type="button" class="nca-collapse"><i class="fas fa-caret-left"></i></button>
        <div class="nca-setup" hidden></div>
        <div class="nca-tools">
          <div class="nca-group">
            <button type="button" data-act="reset" class="nca-reset" title="${gm ? "Reset Player Markings&#10;Removes the marks and markers of all players (districts, places, lines, I am here, We are here, pins) – not your own. Also clears selection, route and filter, and updates the players' open maps." : "Reset My Markings&#10;Removes your own marks and markers (districts, places, lines, I am here, We are here, pins) and clears selection, route and filter."}"><i class="fas fa-rotate-left"></i><span>Reset</span></button>
            ${gm ? `<button type="button" data-act="resetall" class="nca-reset" title="Reset Player and GM Markings&#10;Like Reset, and also removes your own marks and markers as GM."><i class="fas fa-broom"></i><span>Reset All</span></button>` : ""}
          </div>
          ${gm ? `<div class="nca-group"><button type="button" data-act="show" class="nca-show" title="Open the map for all players – with this view, selection, filter and route"><i class="fas fa-users"></i><span>Show to Players</span></button><button type="button" data-act="closeall" class="nca-show" title="Close the map for all players – your own stays open"><i class="fas fa-users-slash"></i><span>Close for Players</span></button></div>` : ""}
          <div class="nca-group">
            <button type="button" data-act="route" title="Plan a route: click the start, then the destination (or use the right-click menu)"><i class="fas fa-route"></i><span>Route</span></button>
            <button type="button" data-act="me" title="I am here: click on the map (in your colour)"><i class="fas fa-street-view"></i><span>I am here</span></button>
            <button type="button" data-act="we" title="We are here: click on the map (in your colour)"><i class="fas fa-people-group"></i><span>We are here</span></button>
            <button type="button" data-act="pin" title="Mark Location: click on the map to set a pin (in your colour)"><i class="fas fa-thumbtack"></i><span>Mark</span></button>
            ${gm ? `<button type="button" data-act="add" title="Add a place: click on the map"><i class="fas fa-location-dot"></i><span>New place</span></button>` : ""}
            <button type="button" data-act="districts" title="Show all districts in colour"${hasDistricts() ? "" : " hidden"}><i class="fas fa-draw-polygon"></i><span>Districts</span></button>
            <button type="button" data-act="transit" title="Show all transit lines (a single one appears when the mouse is on it)" hidden><i class="fas fa-train-subway"></i><span>NCART</span></button>
            <button type="button" data-act="areas" title="Show / hide the territories" hidden><i class="fas fa-flag"></i><span>Territories</span></button>
          </div>
        </div>
        <div class="nca-tools nca-zoom"><div class="nca-group">
          <button type="button" data-act="zoomin" title="Zoom in"><i class="fas fa-plus"></i></button>
          <button type="button" data-act="zoomout" title="Zoom out"><i class="fas fa-minus"></i></button>
          <button type="button" data-act="fit" title="Whole map"><i class="fas fa-expand"></i></button>
        </div></div>
        <div class="nca-hover" hidden></div>
        <div class="nca-hint" hidden></div>
        <div class="nca-routebox" hidden></div>
        <div class="nca-menu" hidden></div>
      </section>`;
    const root = document.createElement("div");
    root.className = "nca"; root.innerHTML = html;
    return root;
  }
  _replaceHTML(root, content) { content.replaceChildren(root); }
  /** runs at every render: the content is new each time, so its listeners never double */
  async _onRender(context, options) {
    await super._onRender(context, options);
    const root = this.element.querySelector(".nca");
    this.hoverD = null; this.tipSig = ""; this.previewSig = ""; this.tabCtx = null; this.areaSig = "";
    applyZones(root);
    root.addEventListener("error", iconInstead, true);
    this.el = {
      root, vp: root.querySelector(".nca-viewport"), stage: root.querySelector(".nca-stage"), layer: root.querySelector(".nca-layer"),
      svg: root.querySelector(".nca-route"), dsvg: root.querySelector(".nca-districts"), tsvg: root.querySelector(".nca-transit"), areas: root.querySelector(".nca-areas"), panel: root.querySelector(".nca-panel"),
      hint: root.querySelector(".nca-hint"), hover: root.querySelector(".nca-hover"),
      routebox: root.querySelector(".nca-routebox"), menu: root.querySelector(".nca-menu"), q: root.querySelector("[name=q]"),
    };
    this.bindViewport();
    this.watchImage();
    root.querySelector(".nca-setup").addEventListener("click", ev => {
      const key = ev.target.closest("[data-setup]")?.dataset.setup; if (!key || !isGM()) return;
      if (key === "loadMap") return loadMap();
      if (key === "loadStreetMap") return loadStreetMap();
      if (key === "loadBackup") return loadBackup();
      new foundry.applications.apps.FilePicker.implementation({type: "image", current: game.settings.get(MOD, key), callback: path => game.settings.set(MOD, key, path)}).render(true);
    });
    root.querySelectorAll(".nca-tools [data-act]").forEach(b => b.addEventListener("click", () => this.tool(b.dataset.act)));
    this.el.q.addEventListener("input", foundry.utils.debounce(() => { this.query = this.el.q.value.trim(); this.drawPanel(); }, 120));
    this.el.panel.addEventListener("click", ev => this.panelClick(ev));
    // hovering a row / tab in the side panel makes its place, district or marker blink on the map
    const aside = root.querySelector(".nca-side");
    aside.addEventListener("mousemove", ev => { this.lastPointer = {clientX: ev.clientX, clientY: ev.clientY}; this.panelHover(ev.target); const row = ev.target.closest("[data-tline]"); this.hoverLines(row ? [row.dataset.tline] : []); });
    aside.addEventListener("mouseleave", () => { this.hoverLines([]); this.lastPointer = null; this.setPreview(null); this.setHoverKey(null); });
    this.el.panel.addEventListener("keydown", ev => {
      if (ev.key !== "Enter" || ev.target.name !== "pname") return;
      ev.preventDefault(); patchPoint(ev.target.dataset.pid, {name: ev.target.value.trim()});
    });
    this.el.panel.addEventListener("contextmenu", ev => {
      const b = ev.target.closest("[data-journal], [data-scene]"); if (!b) return;
      ev.preventDefault();
      if (b.dataset.journal) chooseJournal(b.dataset.journal, b.dataset.what);
      else chooseScene(b.dataset.scene, b.dataset.what);
    });
    this.el.tabs = root.querySelector(".nca-tabs-scroll");
    // collapsible side panel (remembered per browser)
    const nca = root, setCollapsed = on => {
      nca.classList.toggle("is-collapsed", on);
      const b = root.querySelector(".nca-collapse"); b.title = on ? "Expand the side panel" : "Collapse the side panel to icons";
      b.querySelector("i").className = `fas ${on ? "fa-caret-right" : "fa-caret-left"}`;
      try { localStorage.setItem(`${MOD}.collapsed`, on ? "1" : ""); } catch { /* no storage */ }
      requestAnimationFrame(() => this.tabArrows());
    };
    let collapsed = false; try { collapsed = localStorage.getItem(`${MOD}.collapsed`) === "1"; } catch { /* no storage */ }
    setCollapsed(collapsed);
    root.querySelector(".nca-collapse").addEventListener("click", () => setCollapsed(!nca.classList.contains("is-collapsed")));
    root.querySelector(".nca-search-icon").addEventListener("click", () => { if (nca.classList.contains("is-collapsed")) { setCollapsed(false); this.el.q.focus(); } });
    root.querySelector(".nca-tabs").addEventListener("click", ev => this.tabClick(ev));
    root.querySelector(".nca-tab-home").addEventListener("click", ev => this.tabClick(ev));
    root.querySelector(".nca-tabs").addEventListener("contextmenu", ev => this.tabClose(ev));
    this.tabWatch?.disconnect();
    this.tabWatch = new ResizeObserver(() => this.tabArrows());
    this.tabWatch.observe(this.el.tabs);
    this.el.tabs.addEventListener("scroll", () => this.tabArrows());
    this.watchEscape(document);
    setTimeout(() => {   // the window has its size now (no animation frame: those wait while the browser tab is in the background)
      if (this.el?.root !== root) return;   // closed or rendered again in the meantime
      if (this.view) this.applyView(); else this.fit();
      this.drawAll();
      this.flushPending();
    });
    if (maskSrc()) router.load().catch(e => console.warn(MOD, e));
  }
  /** the map has a size and a view (not while it opens, is minimized or unfolds again) */
  get usable() { return !!(this.el && this.view && this.el.vp.clientWidth); }
  /** what arrived before the map was usable (Show to Players, a shared route) */
  flushPending() {
    if (!this.usable) return;
    const d = this.pending, route = this.pendingRoute;
    this.pending = this.pendingRoute = null;
    if (d) this.receive(d);
    if (route) this.receiveRoute(route);
  }
  /** Escape first ends the mode / closes the menu of the map. Foundry listens on the window and closes everything –
   *  so this listens before it (capture), wherever the focus is. Ends with the window */
  watchEscape(doc) {
    this.escDocs ??= new Map();
    if (this.escDocs.has(doc)) return;
    const onKey = ev => { if (ev.key === "Escape" && !this.minimized && this.cancelMode()) { ev.preventDefault(); ev.stopPropagation(); } };
    doc.addEventListener("keydown", onKey, true);
    this.escDocs.set(doc, onKey);
  }
  /** end the mode and close the right-click menu – true if there was something to end */
  cancelMode() {
    if (!this.el || (!this.mode && this.el.menu.hidden)) return false;
    this.setMode(null); this.closeMenu();
    return true;
  }
  _onPosition(position) {
    super._onPosition(position);
    if (this.el && this.view) this.applyView();
  }
  async maximize() {
    await super.maximize();
    this.flushPending();
  }
  /** closed before it was drawn (the GM opens and closes quickly): do not draw it any more */
  _canRender(options) { return this.discarded ? false : super._canRender(options); }
  async close(options) {
    if (options?.closeKey && this.cancelMode()) return this;
    this.discarded = true;
    clearTimeout(this.blinkSend); clearTimeout(this.blinkWait); clearInterval(this.blinkBeat);
    if (this.blinkActive) { this.blinkActive = false; game.socket.emit(`module.${MOD}`, {action: "blink", uid: game.user.id, key: null}); }
    if (NavigatorMap.instance === this) NavigatorMap.instance = null;
    const closed = super.close(options);
    NavigatorMap.closing = closed.catch(() => {});
    return closed;
  }
  _onClose(options) {
    super._onClose(options);
    this.tabWatch?.disconnect();
    for (const [doc, onKey] of this.escDocs ?? []) doc.removeEventListener("keydown", onKey, true);
    this.escDocs = null;
    for (const {timer} of this.blinks?.values() ?? []) clearTimeout(timer);
    this.blinks = null;
    this.el = null;
  }

  // ---------- pan & zoom ----------
  bindViewport() {
    const vp = this.el.vp;
    let drag = null;
    vp.addEventListener("wheel", ev => {
      ev.preventDefault();
      const r = vp.getBoundingClientRect();
      this.zoomAt(ev.clientX - r.left, ev.clientY - r.top, Math.pow(1.0015, -ev.deltaY));
    }, {passive: false});
    // left-click selects (district / place), right-click opens the menu; both buttons drag the map
    // middle mouse: ping for everybody – with Shift also centre everybody's map on that point
    vp.addEventListener("mousedown", ev => { if (ev.button === 1) ev.preventDefault(); });   // no browser auto-scroll
    vp.addEventListener("auxclick", ev => { if (ev.button === 1) ev.preventDefault(); });
    vp.addEventListener("pointerdown", ev => {
      if (ev.button === 1) {
        ev.preventDefault();
        const p = this.toMap(ev);
        return this.ping({uid: game.user.id, x: p.x, y: p.y, center: ev.shiftKey}, true);
      }
      if (ev.button !== 0 && ev.button !== 2) return;
      this.closeMenu();
      drag = {x: ev.clientX, y: ev.clientY, tx: this.view.tx, ty: this.view.ty, moved: false, target: ev.target, button: ev.button};
      vp.setPointerCapture(ev.pointerId);
    });
    vp.addEventListener("pointermove", ev => {
      if (!drag) return this.hoverAt(ev);
      const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag.moved = true; vp.classList.add("is-dragging");
      this.view.tx = drag.tx + dx; this.view.ty = drag.ty + dy; this.applyView();
    });
    const up = ev => {
      if (!drag) return;
      const d = drag; drag = null; vp.classList.remove("is-dragging");
      try { vp.releasePointerCapture(ev.pointerId); } catch { /* released */ }
      if (d.moved || ev.type === "pointercancel") return;
      if (this.mode || d.button === 0) this.mapClick(ev, d.target);   // picking a point works with either button
      else this.openMenu(ev, d.target);
    };
    vp.addEventListener("pointerup", up);
    vp.addEventListener("pointercancel", up);
    vp.addEventListener("pointerleave", () => this.hoverAt(null));
    vp.addEventListener("contextmenu", ev => ev.preventDefault());
    vp.addEventListener("scroll", () => { vp.scrollTop = 0; vp.scrollLeft = 0; });   // focus must not scroll the map
  }
  /** something changed under the resting mouse (marked / unmarked, panel redrawn, navigated):
   *  check the hover blink again – on the map or in the side panel, no need to move the mouse */
  reHover() {
    if (!this.el || !this.view) return;
    const lp = this.lastPointer, target = lp && this.el.root.ownerDocument.elementFromPoint(lp.clientX, lp.clientY);
    if (target && this.el.vp.contains(target)) {
      const ev = {clientX: lp.clientX, clientY: lp.clientY, target};
      const k = !target.closest?.("[data-place],[data-marker]") ? zoneAt(this.toMap(ev).x, this.toMap(ev).y) : null;
      return this.mapHoverBlink(ev, k);
    }
    if (target && this.el.root.querySelector(".nca-side")?.contains(target)) return this.panelHover(target);
    this.setPreview(null);
    this.setHoverKey(null);   // the mouse is not on anything of the map – nothing blinks
  }
  /** a ping: rings in the user colour at the point (and, with center, the map moves there) – sent to everybody */
  ping(data, send = false) {
    if (send) game.socket.emit(`module.${MOD}`, {action: "ping", ...data});
    if (data.center && this.usable) this.centerOn(data.x, data.y);
    const u = game.users.get(data.uid), color = userColor(u);
    const el = document.createElement("div");
    el.className = "nca-ping";
    el.style.cssText = `left:${(data.x * IMG.w).toFixed(1)}px;top:${(data.y * IMG.h).toFixed(1)}px;--uc:${color}`;
    el.innerHTML = `<i></i><i></i><i></i><span>${esc(u?.name ?? "")}</span>`;
    this.el.layer.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }
  /** hover: outline the district under the mouse and name it (places have their own tooltip) */
  hoverAt(ev) {
    this.lastPointer = ev ? {clientX: ev.clientX, clientY: ev.clientY} : null;
    const k = ev && !ev.target.closest?.("[data-place],[data-marker]") ? zoneAt(this.toMap(ev).x, this.toMap(ev).y) : null;
    const lines = this.transitAt(ev);
    this.mapHoverBlink(ev, k, lines);
    const areas = ev && this.showAreas && mapReady && !ev.target.closest?.("[data-place],[data-marker]") ? areasAt(this.toMap(ev).x, this.toMap(ev).y) : [];
    const sig = `${k ?? ""}|${lines.join(",")}|${areas.map(a => a.id).join(",")}`;
    if (sig === this.tipSig) return;
    this.tipSig = sig; this.hoverD = k;
    this.hoverLines(lines);
    this.el.dsvg.querySelectorAll("path.is-hover").forEach(p => p.classList.remove("is-hover"));
    if (k) this.el.dsvg.querySelector(`path[data-d="${k}"]`)?.classList.add("is-hover");
    this.el.hover.hidden = !k && !lines.length && !areas.length;
    this.el.hover.innerHTML = [k ? `<span class="nca-swatch" style="background:${DISTRICTS[k].color}"></span>${esc(k)} · ${esc(districtName(k))}${DISTRICTS[k].danger ? ` <span class="nca-danger-chip">${esc(DISTRICTS[k].danger)}</span>` : ""}` : "",
      ...lines.map(lineById).map(l => `<span class="nca-swatch" style="background:${lineColor(l)}"></span>${esc(l.name)}`),
      ...areas.map(a => `<i class="fas fa-flag" style="color:${esc(a.color)}"></i> ${esc(areaName(a))}`)].filter(Boolean).map(x => `<span class="nca-hover-part">${x}</span>`).join("");
  }
  /** show and highlight the lines under the mouse (on the map or in the legend) */
  hoverLines(lines) {
    this.linesHot = lines;
    this.updateStops();
    this.el.tsvg.querySelectorAll("[data-line]").forEach(g => g.classList.toggle("is-hover", lines.includes(g.dataset.line)));
  }
  /** transit lines under the mouse (ids, the one on top last) – also of lines that are not switched on, like the districts; on a station its lines */
  transitAt(ev) {
    if (!ev || !mapReady || !TRANSIT.length) return [];
    const stop = ev.target.closest?.(".nca-stop");
    if (stop) return linesOf(placeById(stop.dataset.place)).map(l => l.id);
    if (ev.target.closest?.("[data-place],[data-marker],[data-point]")) return [];
    const p = this.toMap(ev), x = p.x * IMG.w, y = p.y * IMG.h, px = 1 / this.view.s;
    return TRANSIT.filter((l, i) => onLine(i, x, y, px)).map(l => l.id);
  }
  /** stations appear with their lines (shown or under the mouse), or when they are selected, marked or part of the open list */
  updateStops() {
    const hot = this.linesHot ?? [];
    this.el?.layer.querySelectorAll("[data-lines]").forEach(e => { const ids = e.dataset.lines.split(" "); e.classList.toggle("is-off", !ids.some(id => hot.includes(id) || this.lineShown(id))); });
  }
  /** hover on the MAP: a marked district / POI or a position marker under the mouse blinks (for everybody) */
  mapHoverBlink(ev, k, lines = this.transitAt(ev)) {
    let key = null;
    if (ev) {
      const pointEl = ev.target.closest?.("[data-point]"), placeEl = ev.target.closest?.("[data-place]");
      if (pointEl) {
        // a pin that belongs to a POI / district blinks that POI / district
        const hit = findPoint(pointEl.dataset.uid, pointEl.dataset.point), onPlace = hit && pinPlace(hit.p), onDistrict = hit && pinDistrict(hit.p);
        key = onPlace ? {kind: "place", id: onPlace.id} : onDistrict ? {kind: "district", id: onDistrict}
          : {kind: "point", id: pointEl.dataset.point, uid: pointEl.dataset.uid};
      }
      else if (placeEl) key = {kind: "place", id: placeEl.dataset.place};
      else if (lines.length) key = {kind: "line", id: lines.at(-1)};
      else if (k) key = {kind: "district", id: k};
    }
    this.setHoverKey(key);
  }
  /** hover in the SIDE PANEL: the same for the row / tab / button under the mouse */
  panelHover(target) {
    this.setPreview(target?.closest?.("[data-goto],[data-district],[data-tab],[data-gopoint],[data-dmark],[data-dunmark],[data-cat],[data-fcat],[data-tag],[data-area],[data-tline],[data-ltab]"));
    const row = target?.closest?.("[data-goto],[data-district],[data-tab],[data-gopoint],[data-dmark],[data-dunmark],[data-tline],[data-ltab]");
    const d = row?.dataset ?? {}, dk = d.district || d.dmark || d.dunmark || (DISTRICTS[d.tab] && d.tab);
    this.setHoverKey(!row ? null : d.tline || d.ltab ? {kind: "line", id: d.tline || d.ltab} : d.goto ? {kind: "place", id: d.goto} : d.gopoint ? {kind: "point", id: d.gopoint, uid: d.uid} : dk ? {kind: "district", id: dk} : null);
  }
  /** is it marked (clicked / pinned / a position marker)? only marked things blink */
  isMarkedKey(key) {
    if (key?.kind === "district") return !!(allMarks()[key.id] || pinsOnDistrict(key.id).length);
    if (key?.kind === "place") { const x = placeById(key.id); return !!(x && (allPMarks()[x.id] || pinsOnPlace(x).length)); }
    if (key?.kind === "point") return !!findPoint(key.uid, key.id);
    if (key?.kind === "line") return !!lineById(key.id);   // always – for the others only when it is switched on (sendBlink)
    return false;
  }
  /** what the mouse rests on – map or side panel, the same rules: only something marked blinks,
   *  only after the delay from the settings, and only as long as the mouse stays on it */
  setHoverKey(key) {
    if (key && !this.isMarkedKey(key)) key = null;
    const sig = key ? `${key.kind}:${key.id}:${key.uid ?? ""}` : "";
    if (sig === (this.hoverSig ?? "")) return;
    this.hoverSig = sig;
    this.sendBlink(key);
  }
  /** start (after the delay from the settings) or stop my blink – here and for everybody */
  sendBlink(key) {
    if (this.discarded) return;
    clearTimeout(this.blinkSend); clearTimeout(this.blinkWait); clearInterval(this.blinkBeat);
    const shared = key?.kind === "line" && !this.lineShown(key.id) ? null : key;   // a line that is not switched on blinks only here
    const emit = () => game.socket.emit(`module.${MOD}`, {action: "blink", uid: game.user.id, key: shared});
    const go = () => {
      this.blinkActive = !!key;
      this.setBlink(game.user.id, key);
      this.blinkSend = setTimeout(emit, 30);
      if (shared) this.blinkBeat = setInterval(emit, 4000);   // still hovering: the others keep blinking (their copy ends by itself after 10 s)
    };
    let delay = 0; try { delay = Math.max(0, Math.min(2, Number(game.settings.get(MOD, "blinkDelay")) || 0)); } catch { /* not registered */ }
    if (!key || !delay) return go();
    if (this.blinkActive) { this.blinkActive = false; this.setBlink(game.user.id, null); game.socket.emit(`module.${MOD}`, {action: "blink", uid: game.user.id, key: null}); }
    this.blinkWait = setTimeout(go, delay * 1000);   // hovering must last this long before it blinks
  }
  setBlink(uid, key) {
    this.blinks ??= new Map();
    clearTimeout(this.blinks.get(uid)?.timer);
    if (key) this.blinks.set(uid, {key, timer: uid === game.user.id ? null : setTimeout(() => this.setBlink(uid, null), 10000)});   // stale remote blinks end by themselves
    else this.blinks.delete(uid);
    this.applyBlinks();
  }
  blinkSelector(key) {
    if (key?.kind === "place") return `[data-place="${CSS.escape(String(key.id))}"]`;
    if (key?.kind === "area") return `.nca-area[data-area="${CSS.escape(String(key.id))}"]`;
    if (key?.kind === "point") return `[data-point="${CSS.escape(String(key.id))}"][data-uid="${CSS.escape(String(key.uid))}"]`;
    if (key?.kind === "line") return `g[data-line="${CSS.escape(String(key.id))}"]`;
    if (key?.kind === "district" && DISTRICTS[key.id]) return `path[data-d="${CSS.escape(key.id)}"]`;
    return null;
  }
  applyBlinks() {
    if (!this.el) return;
    this.el.stage.querySelectorAll(".is-blink").forEach(e => { e.classList.remove("is-blink"); e.style.removeProperty("--bc"); });
    for (const [uid, {key}] of this.blinks ?? []) {
      const sel = this.blinkSelector(key); if (!sel) continue;
      const color = userColor(game.users.get(uid));
      this.el.stage.querySelectorAll(sel).forEach(e => { e.classList.add("is-blink"); e.style.setProperty("--bc", color); });
    }
    // my own preview from the side panel (only on my map, at once, marked or not)
    const own = userColor(game.user);
    for (const sel of this.previewSels ?? []) this.el.stage.querySelectorAll(sel).forEach(e => { e.classList.add("is-blink"); e.style.setProperty("--bc", own); });
  }
  /** hover in the side panel: what is under the mouse blinks on MY map at once (not sent to anybody) –
   *  a district, a POI, a position marker or a category (all its POIs, in an open district only its ones) */
  setPreview(row) {
    const d = row?.dataset ?? {};
    let keys = [];
    const dk = d.district || d.dmark || d.dunmark || (DISTRICTS[d.tab] && d.tab);
    if (d.tline || d.ltab) keys = [{kind: "line", id: d.tline || d.ltab}];
    else if (d.goto) keys = [{kind: "place", id: d.goto}];
    else if (d.gopoint) keys = [{kind: "point", id: d.gopoint, uid: d.uid}];
    else if (dk) keys = [{kind: "district", id: dk}];
    else if (d.area) keys = [{kind: "area", id: d.area}];
    else if (d.tag !== undefined) keys = allPlaces().filter(x => hasTag(x, d.tag)).map(x => ({kind: "place", id: x.id}));
    else if (d.cat !== undefined || d.fcat !== undefined) {
      const c = d.cat ?? d.fcat, inD = d.fcat !== undefined ? this.ctxDistrict?.id : null;
      keys = allPlaces().filter(x => (!c || catsOf(x).includes(c)) && (!inD || x.district === inD)).map(x => ({kind: "place", id: x.id}));
    }
    const sels = keys.map(k => this.blinkSelector(k)).filter(Boolean), sig = sels.join("|");
    if (sig === (this.previewSig ?? "")) return;
    this.previewSig = sig; this.previewSels = sels;
    this.applyBlinks();
  }
  /** zoom limit: 2.5, proportionally more for an image wider than the map units */
  maxZoom() { return Math.max(2.5, 2.5 * (this.imgW ?? IMG.w) / IMG.w); }
  /** the stage takes the proportions of the map image; what is visible stays where it is */
  setMapSize(ratio) {
    const h = Math.round(IMG.w / ratio);
    if (!this.el || !(h > 0) || h === IMG.h) return;
    const before = this.view ? this.sharedView() : null;
    IMG.h = h;
    this.el.stage.style.height = `${h}px`;
    this.el.stage.querySelector(".nca-mapimg").setAttribute("height", h);
    transitShapes = null;
    for (const svg of [this.el.dsvg, this.el.tsvg, this.el.svg]) { svg.setAttribute("viewBox", `0 0 ${IMG.w} ${h}`); svg.setAttribute("height", h); }
    if (!before) return;   // not drawn yet
    if (Math.abs(before.z - 1) < 0.01) this.fit(); else this.centerOn(before.x, before.y, before.z * this.fitScale());
    this.drawAll();
  }
  /** forget opened cards whose place, district or category no longer exists */
  cleanNav() {
    this.nav = this.nav.filter(n => n.type === "place" ? placeById(n.id) : n.type === "district" ? DISTRICTS[n.id] : n.type === "cat" ? CATEGORIES[n.id] : n.type === "line" ? lineById(n.id) : n.type === "area" ? areaById(n.id) : n.type === "tag" ? allPlaces().some(x => hasTag(x, n.id)) : true);
    if (!this.nav.length) this.nav = [{type: "home"}];
  }
  /** places or districts were loaded or deleted: leave only the cards that are gone */
  dataChanged() {
    if (!this.el) return;
    this.cleanNav();
    this.hoverD = null; this.tipSig = ""; this.el.hover.hidden = true;
    if (!hasDistricts()) this.showAll = false;
    this.el.dsvg.innerHTML = districtSVG();
    if (this.view) { this.applyView(); this.drawAll(); }
  }
  /** a (new) map image: take over its size, or say that there is none */
  watchImage() {
    const img = this.el.stage.querySelector(".nca-mapimg");
    img.addEventListener("load", () => {
      if (!this.el) return;
      this.imgW = img.naturalWidth || IMG.w;   // an SVG may have no size of its own
      img.hidden = false;
      if (img.naturalWidth && img.naturalHeight) this.setMapSize(img.naturalWidth / img.naturalHeight);
      if (img.getAttribute("src") === mapSrc()) this.maps.mapImage = "ok";
      this.drawSetup();
    });
    img.addEventListener("error", () => {
      if (!this.el) return;
      img.hidden = true;
      if (img.getAttribute("src") === mapSrc()) { this.maps.mapImage = "bad"; if (isGM()) notify("NC Navigator: the map image could not be loaded – choose another one.", "warn"); }
      this.drawSetup();
    });
    this.maps = {mapImage: "", streetMask: ""};   // "" not chosen, "wait" loading, "ok", "bad" could not be loaded
    this.setMapImage();
  }
  /** show the chosen map; until both are there the one that is chosen lies greyed out behind the setup */
  setMapImage() {
    if (!this.el) return;
    const img = this.el.stage.querySelector(".nca-mapimg"), main = mapSrc(), mask = maskSrc(), src = main || mask;
    if (!src) { img.hidden = true; img.removeAttribute("src"); }
    if (!main) this.maps.mapImage = "";
    if (src && img.getAttribute("src") !== src) { if (main) this.maps.mapImage = "wait"; img.src = src; }
    else if (main && this.maps.mapImage === "") this.maps.mapImage = "ok";   // the same file was the street map before
    if (!mask) { this.maps.streetMask = ""; this.maskTest = null; }
    else if (this.maskTest?.getAttribute("src") !== mask) {
      const test = this.maskTest = new Image(); this.maps.streetMask = "wait";
      const done = state => { if (!this.el || this.maskTest !== test) return; this.maps.streetMask = state; this.drawSetup(); };
      test.onload = () => done("ok");
      test.onerror = () => { done("bad"); if (this.el && this.maskTest === test && isGM()) notify("NC Navigator: the street map could not be loaded – choose another one.", "warn"); };
      test.src = mask;
    }
    this.drawSetup();
  }
  /** map image and street map: as long as one is missing the setup covers the map. The district zones react when both are there. */
  drawSetup() {
    const {mapImage, streetMask} = this.maps, missing = v => v === "" || v === "bad";
    const open = missing(mapImage) || missing(streetMask), box = this.el.root.querySelector(".nca-setup");
    box.hidden = !open;
    this.el.vp.classList.toggle("is-setup", open);
    if (open) {
      const step = (n, key, load, title, text) => {
        const v = this.maps[key], ok = !missing(v);
        return `<div class="nca-step${ok ? " is-done" : ""}"><span class="nca-step-no">${ok ? '<i class="fas fa-check"></i>' : n}</span>
          <div><b>${title}</b><span>${ok ? "Done." : v === "bad" ? "This image could not be loaded – choose another one." : text}</span></div>
          <div class="nca-step-btns"><button type="button" data-setup="${load}" title="Load an image from your computer"><i class="fas fa-upload"></i> ${title === "Map image" ? "Load Map" : "Load Street Map"}</button>
          <button type="button" data-setup="${key}" title="Choose an image that is already in Foundry"><i class="fas fa-folder-open"></i> Browse Foundry</button></div></div>`;
      };
      box.innerHTML = `<div class="nca-setup-box"><i class="fas fa-map-location-dot"></i>${isGM() ? `<h3>Set up your map</h3>
        <p>${missing(mapImage) && missing(streetMask) ? "Two images are needed." : "One image is still missing."} The map and its districts become active when both are there.</p>
        ${step(1, "mapImage", "loadMap", "Map image", "The map of the free Night City Atlas DLC – the districts are made for it.")}
        ${step(2, "streetMask", "loadStreetMap", "Street map", "Same section as the map: white = street, grey = land, black = water. Routes follow it.")}
        <div class="nca-setup-backup"><span>Do you have a backup of the NC Navigator?</span><button type="button" data-setup="loadBackup" title="Everything in one file: map images, places, districts, transit lines and settings"><i class="fas fa-upload"></i> Load Backup</button></div>` : "<h3>The map is not ready yet</h3><p>The GM is still setting it up.</p>"}</div>`;
    }
    this.setZones(mapImage === "ok" && streetMask === "ok");
  }
  /** the district zones are drawn and react only when both maps are loaded */
  setZones(on) {
    mapReady = on;
    if (!on) { this.hoverD = null; this.tipSig = ""; if (this.el?.hover) this.el.hover.hidden = true; }
    if (this.el && this.view) { this.drawDistricts(); this.drawTransit(); this.drawPlaces(); }
    if (on) this.warmUp();
  }
  /** once after the map is ready: what would make the first hover and the first route stutter is done now, in small steps while nothing else is going on */
  warmUp() {
    const stage = this.el?.stage; if (!stage || this.warmed === stage) return;
    this.warmed = stage;
    setTimeout(() => { stage.classList.add("is-warm"); setTimeout(() => stage.classList.remove("is-warm"), 300); }, 200);   // the graphics card prepares the glow of the lines (invisible)
    const idle = window.requestIdleCallback ? f => window.requestIdleCallback(f, {timeout: 5000}) : f => setTimeout(f, 100);
    const lines = TRANSIT.filter(l => l.ride).map(l => l.id);
    const next = () => {
      const l = lineById(lines.shift()); if (!l || !mapReady || this.warmed !== stage || !this.el) return;
      try { prepareLine(l, stationsOf(l.id), IMG.w / IMG.h); } catch (e) { console.warn(MOD, e); }
      if (lines.length) idle(next);
    };
    setTimeout(() => idle(next), 800);
  }
  fitScale() { const r = this.el.vp.getBoundingClientRect(); return Math.min(r.width / IMG.w, r.height / IMG.h) || 0.1; }
  fit() {
    const r = this.el.vp.getBoundingClientRect(), s = this.fitScale();
    this.view = {s, tx: (r.width - IMG.w * s) / 2, ty: (r.height - IMG.h * s) / 2};
    this.applyView();
  }
  zoomAt(mx, my, factor) {
    const v = this.view, min = this.fitScale() * 0.7, max = this.maxZoom();
    const ns = Math.min(max, Math.max(min, v.s * factor));
    v.tx = mx - (mx - v.tx) * (ns / v.s); v.ty = my - (my - v.ty) * (ns / v.s); v.s = ns;
    this.applyView();
  }
  centerOn(x, y, s) {
    const r = this.el.vp.getBoundingClientRect();
    if (s) this.view.s = s;
    this.view.tx = r.width / 2 - x * IMG.w * this.view.s; this.view.ty = r.height / 2 - y * IMG.h * this.view.s;
    this.applyView();
  }
  /** zoom so that the district fits into the view */
  showDistrict(k) {
    const p = this.el.dsvg.querySelector(`path[data-d="${k}"]`), inside = p ? [] : allPlaces().filter(x => x.district === k); if (!p && !inside.length) return;
    const xs = inside.map(x => x.x * IMG.w), ys = inside.map(x => x.y * IMG.h);   // without a zone: around its places
    const b = p ? p.getBBox() : {x: Math.min(...xs) - 300, y: Math.min(...ys) - 300, width: Math.max(...xs) - Math.min(...xs) + 600, height: Math.max(...ys) - Math.min(...ys) + 600}, r = this.el.vp.getBoundingClientRect();
    const s = Math.min(this.maxZoom(), Math.max(this.fitScale(), Math.min(r.width / (b.width * 1.25), r.height / (b.height * 1.25))));
    this.centerOn((b.x + b.width / 2) / IMG.w, (b.y + b.height / 2) / IMG.h, s);
  }
  applyView() {
    const {s, tx, ty} = this.view;
    this.el.stage.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
    this.el.stage.style.setProperty("--inv", String(1 / s));
    // icons shrink while the map gets small on the screen; the names next to them stay readable
    const f = iconFactor(Math.max(IMG.w, IMG.h) * s), text = Math.min(1, Math.max(f, 0.8));
    this.el.stage.style.setProperty("--ico", String(f / s));
    this.el.stage.style.setProperty("--dot", String(Math.max(f, 0.5) / s));   // stations stay large enough to click
    this.el.stage.style.setProperty("--lab", String(text / s));
    this.el.stage.style.setProperty("--up", String(text / f));
    this.el.stage.classList.toggle("is-near", s > this.fitScale() * 1.9);   // district labels: full names only when zoomed in
    this.el.stage.querySelectorAll("[data-w]").forEach(l => l.setAttribute("stroke-width", String(Number(l.dataset.w) / s)));
  }
  /** client point → normalized map point */
  toMap(ev) {
    const r = this.el.vp.getBoundingClientRect(), {s, tx, ty} = this.view;
    return {x: (ev.clientX - r.left - tx) / s / IMG.w, y: (ev.clientY - r.top - ty) / s / IMG.h};
  }
  /** the normalized view (centre + zoom relative to "whole map") for Show to Players */
  sharedView() {
    const r = this.el.vp.getBoundingClientRect(), {s, tx, ty} = this.view;
    return {x: (r.width / 2 - tx) / s / IMG.w, y: (r.height / 2 - ty) / s / IMG.h, z: s / this.fitScale()};
  }

  // ---------- navigation ----------
  go(entry, {push = true, zoom = true} = {}) {
    if (!this.el) return;   // closed while something was saved
    this.query = ""; if (this.el?.q) this.el.q.value = "";
    if (entry.type === "home") this.nav = [{type: "home"}];
    else if (entry.type === "district") this.nav = [{type: "home"}, entry];
    else if (["cat", "tag", "line", "area"].includes(entry.type)) this.nav = [{type: "home"}, entry];
    else if (entry.type === "place" || entry.type === "point") {
      if (this.cur.type === "place" || this.cur.type === "point") this.nav[this.nav.length - 1] = entry;
      else if (push) this.nav.push(entry);
      else this.nav = [{type: "home"}, entry];
    }
    this.drawPanel(); this.drawAreas(); this.drawPlaces(); this.drawDistricts(); this.drawTransit(); this.drawMarkers();
    if (zoom && entry.type === "district") this.showDistrict(entry.id);
    requestAnimationFrame(() => this.reHover());   // what is under the mouse may now be selected (or no longer)
  }
  back() { if (!this.el) return; if (this.nav.length > 1) this.nav.pop(); this.query = ""; this.el.q.value = ""; this.drawPanel(); this.drawAreas(); this.drawPlaces(); this.drawDistricts(); this.drawTransit(); }
  /** Reset: GM – all marks and markers of the players (districts, places, "I am here", "We are here", pins); player – their own.
   *  Reset All (GM): also the GM's own marks */
  async reset(all = false) {
    const users = isGM() ? game.users.filter(u => all || !u.isGM) : [game.user];
    for (const u of users) {
      const f = u.flags?.[MOD] ?? {}, upd = {};
      if (marksOf(u).length) upd[`flags.${MOD}.-=marks`] = null;
      if (f.pmarks?.length) upd[`flags.${MOD}.-=pmarks`] = null;
      if (f.lmarks?.length) upd[`flags.${MOD}.-=lmarks`] = null;
      if (f.points?.length) upd[`flags.${MOD}.-=points`] = null;
      if (Object.keys(upd).length) await u.update(upd);
    }
    this.nav = [{type: "home"}]; this.route = null; this.query = ""; if (this.el) this.el.q.value = "";
    const keep = !!game.settings.get(MOD, "keepShown");
    if (!keep) { this.showAll = false; this.showTransit = false; this.transitOff.clear(); this.saveShown(); }
    this.setMode(null); this.closeMenu(); this.drawAll();   // the view stays ("Whole map" resets it)
    if (isGM() && this.el) this.showToPlayers({open: false, keep});   // players who have the map open get the reset state – nobody gets it opened
  }

  // ---------- tools & modes ----------
  tool(act) {
    if (act === "reset") return this.reset(false);
    if (act === "resetall") return isGM() && this.reset(true);
    if (act === "zoomin" || act === "zoomout") { const r = this.el.vp.getBoundingClientRect(); return this.zoomAt(r.width / 2, r.height / 2, act === "zoomin" ? 1.4 : 1 / 1.4); }
    if (act === "fit") return this.fit();
    if (act === "districts") { this.showAll = !this.showAll; this.saveShown(); return this.drawDistricts(); }
    if (act === "transit") { this.showTransit = !this.showTransit; this.saveShown(); return this.drawTransit(); }
    if (act === "areas") { this.showAreas = !this.showAreas; this.saveShown(); return this.drawAreas(); }
    if (act === "show") return this.showToPlayers();
    if (act === "closeall") return this.closeForPlayers();
    if (act === "route") { this.route = {from: null, to: null, uid: game.user.id}; this.drawRoute(); return this.setMode(this.mode === "routeFrom" ? null : "routeFrom"); }
    this.setMode(this.mode === act ? null : act);
  }
  setMode(mode, data = null) {
    if (!this.el) return;
    this.mode = mode; this.modeData = data;
    const hints = {routeFrom: this.route?.to && !this.route.from ? "Route: now click the START (a place or any point) – Esc cancels" : "Route: click the START (a place or any point) – Esc cancels", routeTo: "Route: now click the DESTINATION – Esc cancels",
      me: "Click where you are – Esc cancels", we: "Click where your crew is – Esc cancels", pin: "Click the location to mark – Esc cancels", add: "Click where the new place is – Esc cancels",
      addArea: "Click the middle of the new territory – Esc cancels", moveArea: "Click the new middle of the territory – Esc cancels",
      move: "Click the new position of the place – Esc cancels", movePoint: "Click the new position of the marker – Esc cancels"};
    this.el.hint.hidden = !mode; this.el.hint.textContent = hints[mode] ?? "";
    this.el.vp.classList.toggle("is-picking", !!mode);
    this.el.root.querySelectorAll(".nca-tools [data-act]").forEach(b => b.classList.toggle("active", b.dataset.act === mode || (b.dataset.act === "route" && !!mode?.startsWith("route")) || (b.dataset.act === "districts" && this.showAll) || (b.dataset.act === "transit" && this.showTransit) || (b.dataset.act === "areas" && this.showAreas)));
  }
  hitPlace(target) {
    const el = target?.closest?.("[data-place]");
    return el ? placeById(el.dataset.place) : null;
  }
  pointOf(place, ev) {
    if (place) return {x: place.x, y: place.y, placeId: place.id, label: place.builtin ? `${place.code} ${place.name}` : place.name};
    const p = this.toMap(ev), d = zoneAt(p.x, p.y);
    return {...p, label: d ? districtName(d) : "Point on the map"};
  }
  async mapClick(ev, target) {
    const place = this.hitPlace(target);
    const marker = target?.closest?.("[data-marker]"), point = target?.closest?.("[data-point]");
    if (!this.mode) {
      if (point) {
        const hit = findPoint(point.dataset.uid, point.dataset.point), onPlace = hit && pinPlace(hit.p), onDistrict = hit && pinDistrict(hit.p);
        if (onDistrict) return this.go({type: "district", id: onDistrict, cat: null}, {zoom: false});
        if (onPlace) return this.go({type: "place", id: onPlace.id}, {push: this.cur.type !== "home"});
        return this.go({type: "point", uid: point.dataset.uid, pid: point.dataset.point}, {push: this.cur.type !== "home"});
      }
      if (place) return this.selectPlace(place.id);
      if (marker) return notify(marker.title);
      const p = this.toMap(ev), k = zoneAt(p.x, p.y), line = this.transitAt(ev).at(-1);   // a line under the mouse lights up: a click is for it, not for the district below
      if (line) return this.selectLine(line);
      return k ? this.selectDistrict(k) : undefined;
    }
    const pt = this.pointOf(place, ev), mode = this.mode, modeData = this.modeData;   // setMode(null) clears modeData
    if (mode === "routeFrom" && this.route?.to && !this.route.from) { this.setMode(null); return this.setRoute(pt, this.route.to); }   // the destination came first
    if (mode === "routeFrom") { this.route = {from: pt, to: null, uid: game.user.id}; this.drawRoute(); return this.setMode("routeTo"); }
    if (mode === "routeTo") { this.setMode(null); return this.setRoute(this.route?.from, pt); }
    this.setMode(null);
    if (POINT_TYPES[mode]) return this.placePoint(mode, pt);
    if (mode === "add" && modeData && place) return this.editPlace({...place, ...(place.builtin || linesOf(place).length ? {} : {show: place.show ?? "dyn"}), lines: [...new Set([...(place.lines ?? []), modeData])]});   // an existing place becomes a station of this line as well
    if (mode === "add") return this.editPlace(null, pt, modeData);
    if (mode === "addArea") return this.editArea(null, pt);
    if (mode === "moveArea") return saveArea({id: modeData, x: pt.x, y: pt.y});
    if (mode === "move") return this.movePlace(modeData, pt);
    if (mode === "movePoint") return patchPoint(modeData, {x: pt.x, y: pt.y});
  }
  /** set one of my markers and open its card (to give it a name) */
  /** a click on a district – on the map or in the side panel, both behave the same:
   *  from one of its places back to the district; marked (by anybody) → the mark is removed for everybody;
   *  otherwise it is marked (for everybody) and opened */
  async selectDistrict(k, {zoom = false} = {}) {
    if (!DISTRICTS[k]) return;
    if (this.ctxDistrict?.id === k && this.cur.type === "place") return this.back();
    this.setHoverKey(null);   // the blinking would look like the mark is still there
    if (allMarks()[k]) {
      await unmarkAll("district", k);
      if (this.cur.type === "district" && this.cur.id === k) this.go({type: "home"});
      return;
    }
    this.go({type: "district", id: k, cat: null}, {zoom});
    return toggleMark(k);
  }
  /** a click on a POI – on the map or in the side panel, both behave the same (like the districts):
   *  marked (by anybody) → the mark is removed for everybody; otherwise it is marked (for everybody) and its card opens */
  async selectPlace(id, {center = false} = {}) {
    const x = placeById(id); if (!x) return;
    this.setHoverKey(null);
    if (allPMarks()[x.id]) {
      await unmarkAll("pmark", x.id);
      if (this.cur.type === "place" && this.cur.id === x.id) this.back();
      return;
    }
    this.go({type: "place", id: x.id}, {push: !this.query && this.cur.type !== "home"});
    if (center) this.centerOn(x.x, x.y, Math.max(this.view.s, this.fitScale() * 3));
    return togglePMark(x.id);
  }
  async placePoint(type, pt) {
    const p = await setPoint(type, pt), onPlace = pinPlace(p), onDistrict = pinDistrict(p);
    if (onDistrict) { if (!(this.cur.type === "district" && this.cur.id === onDistrict)) this.go({type: "district", id: onDistrict, cat: null}, {zoom: false}); else this.drawPanel(); return; }
    if (onPlace) { if (!(this.cur.type === "place" && this.cur.id === onPlace.id)) this.go({type: "place", id: onPlace.id}, {push: this.cur.type !== "home"}); else this.drawPanel(); return; }
    this.go({type: "point", uid: game.user.id, pid: p.id}, {push: this.cur.type !== "home"});
    setTimeout(() => this.el?.panel.querySelector("[name=pname]")?.focus(), 50);
  }

  // ---------- right-click menu ----------
  openMenu(ev, target = ev.target) {
    const pointEl = target?.closest?.("[data-point]"), hit = pointEl ? findPoint(pointEl.dataset.uid, pointEl.dataset.point) : null;
    const place = hit ? null : this.hitPlace(target), gm = isGM();
    const pt = hit ? {x: hit.p.x, y: hit.p.y, label: pointName(hit.u, hit.p)} : this.pointOf(place, ev);
    const p = this.toMap(ev), k = place || hit ? null : zoneAt(p.x, p.y), lines = place || hit ? [] : this.transitAt({clientX: ev.clientX, clientY: ev.clientY, target});
    const mine = hit && hit.u.id === game.user.id, areas = place || hit || !this.showAreas || !mapReady ? [] : areasAt(p.x, p.y);
    const items = [
      ...(hit ? [["pinfo", "fa-circle-info", `Show: ${pointName(hit.u, hit.p)}`]] : []),
      ...(mine ? [["prename", "fa-pen", "Rename"], ["premove", "fa-eraser", "Remove"]] : []),
      ...(place ? [["info", "fa-circle-info", `Show info: ${place.name}`]] : []),
      ...(k ? [["district", "fa-circle-info", `District: ${districtName(k)}`]] : []),
      ...lines.map(id => [`line:${id}`, "fa-circle-info", `Line: ${lineById(id).name}`]),
      ...areas.map(x => [`area:${x.id}`, "fa-circle-info", `Territory: ${areaName(x)}`]),
      ["routeFrom", "fa-flag", "Route from here"], ["routeTo", "fa-flag-checkered", "Route to here"],
      ...(hit ? [] : [["me", "fa-street-view", "I am here"], ["we", "fa-people-group", "We are here"], ["pin", "fa-thumbtack", "Mark location here"]]),
      ...(gm && !place && !hit ? [["add", "fa-map-pin", "Add a place here"], ["addArea", "fa-flag", "Add a territory here"]] : []),
    ];
    const menu = this.el.menu, r = this.el.vp.getBoundingClientRect();
    menu.innerHTML = `<div class="nca-menu-title">${esc(pt.label)}</div>` + items.map(([a, i, l]) => `<button type="button" data-m="${esc(a)}"><i class="fas ${i}"></i> ${esc(l)}</button>`).join("");
    menu.hidden = false;
    menu.style.left = `${Math.min(ev.clientX - r.left, r.width - 210)}px`; menu.style.top = `${Math.max(4, Math.min(ev.clientY - r.top, r.height - 40 - items.length * 30))}px`;
    menu.onclick = e => {
      const a = e.target.closest("[data-m]")?.dataset.m; if (!a) return;
      this.closeMenu();
      if (a === "routeFrom") { this.setRoute(pt, this.route?.to ?? null); if (!this.route?.to) this.setMode("routeTo"); }
      else if (a === "routeTo") this.routeTo(pt);
      else if (POINT_TYPES[a]) this.placePoint(a, pt);
      else if (a === "add") this.editPlace(null, pt);
      else if (a === "addArea") this.editArea(null, pt);
      else if (a.startsWith("area:")) this.go({type: "area", id: a.slice(5)});
      else if (a.startsWith("line:")) this.go({type: "line", id: a.slice(5)});
      else if (a === "pinfo" || a === "prename") {
        this.go({type: "point", uid: hit.u.id, pid: hit.p.id}, {push: this.cur.type !== "home"});
        if (a === "prename") setTimeout(() => this.el?.panel.querySelector("[name=pname]")?.select(), 50);
      }
      else if (a === "premove") removePoint(hit.p.id);
      else if (a === "info" && place) this.go({type: "place", id: place.id}, {push: this.cur.type !== "home"});
      else if (a === "district" && k) this.go({type: "district", id: k, cat: null}, {zoom: false});
    };
  }
  closeMenu() { if (this.el?.menu) this.el.menu.hidden = true; }
  /** a route "to here" without a start: from my "I am here", else my "We are here" */
  defaultStart() {
    const list = pointsOf(game.user), me = list.find(p => p.type === "me") ?? list.find(p => p.type === "we");
    return me ? {x: me.x, y: me.y, label: pointName(game.user, me)} : null;
  }
  /** "Route to": from the start that is set or my marker – otherwise the next click on the map is the start */
  routeTo(pt) {
    const from = this.route?.from ?? this.defaultStart();
    if (from) return this.setRoute(from, pt);
    this.route = {from: null, to: pt, uid: game.user.id}; this.drawRoute();
    this.setMode("routeFrom");
  }

  // ---------- route ----------
  /** the stations of the lines that can be ridden */
  rideStations() { return [...new Map(TRANSIT.filter(l => l.ride).flatMap(l => stationsOf(l.id)).map(p => [p.id, p])).values()]; }
  /** the stations a ride can start or end at: the point itself, or the nearest ones (walk: the point is no station) */
  stationsNear(p, stations) {
    const own = stations.find(s => s.id === p.placeId); if (own) return [{st: own, walk: false}];
    const dist = s => Math.hypot(p.x - s.x, (p.y - s.y) * IMG.h / IMG.w);
    return [...stations].sort((s, t) => dist(s) - dist(t)).slice(0, 4).map(st => ({st, walk: true}));
  }
  walkKey(p, st) { return [p.x, p.y, st.x, st.y].join(); }
  /** the walks between start / destination and the stations around them that are not known yet; remembered, because settings can change the ride but not these ways */
  missingWalks(from, to) {
    if (!mapReady || !from || !to) return [];
    const stations = this.rideStations(); if (stations.length < 2) return [];
    return [from, to].flatMap(p => this.stationsNear(p, stations).filter(n => n.walk && !this.walks?.has(this.walkKey(p, n.st))).map(n => [p, n.st]));
  }
  async findWalks(from, to) {
    const walks = this.walks ??= new Map();
    await Promise.all(this.missingWalks(from, to).map(async ([p, st]) => {
      const a = [p.x, p.y], b = [st.x, st.y];
      const way = router.streets && maskSrc() ? await router.route(p, st) : {points: [], km: Math.hypot(b[0] - a[0], (b[1] - a[1]) * IMG.h / IMG.w) * kmPerMapWidth()};
      walks.set(this.walkKey(p, st), way && {points: [a, ...way.points, b], km: way.km});
    }));
  }
  /** the connection by train (null: none), with the speed and times from the settings. Without a station at the start or the destination
   *  the way there is walked: the nearest stations are tried, the shortest time altogether wins. footKm: the whole way on foot – only a faster ride is offered */
  findRail(from, to, footKm = null) {
    if (!mapReady || !from || !to) return null;
    const num = (k, d) => { const v = Number(game.settings.get(MOD, k)); return Number.isFinite(v) && v >= 0 ? v : d; };
    try {
      const lines = TRANSIT.filter(l => l.ride), stations = this.rideStations();
      if (stations.length < 2) return null;
      const foot = SPEEDS.find(s => s.key === "foot").kmh;
      const near = p => this.stationsNear(p, stations).map(({st, walk}) => walk ? {id: st.id, walk: this.walks?.get(this.walkKey(p, st))} : {id: st.id, h: 0, walk: null}).filter(s => s.h === 0 || s.walk).map(s => ({...s, h: s.walk ? s.walk.km / foot : 0}));
      const starts = near(from), ends = near(to);
      const rail = railRoute(starts, ends, {lines: lines.map(l => ({...l, color: lineColor(l)})), stationsOf, ratio: IMG.w / IMG.h,
        km: kmPerMapWidth(), kmh: Math.max(1, num("railKmh", 60)), stop: num("railStop", 1), change: num("railChange", 4)});
      if (!rail) return null;
      const walk = (list, id) => { const w = list.find(s => s.id === id)?.walk; return w ? {points: w.points, km: w.km, station: placeById(id)?.name ?? ""} : null; };
      rail.walks = [walk(starts, rail.from), walk(ends, rail.to)];
      if (rail.walks[1]) rail.walks[1].points = [...rail.walks[1].points].reverse();
      return rail.walks.some(Boolean) && footKm && rail.hours >= footKm / foot ? null : rail;
    } catch (e) { console.error(MOD, e); return null; }
  }
  /** the train connection that is shown instead of the way over the streets */
  get railView() { return this.route?.byRail ? this.route.rail ?? null : null; }
  /** lines, stations or settings have changed: my own route follows */
  updateRail() {
    const r = this.route; if (!r?.from || !r.to || (r.uid ?? game.user.id) !== game.user.id || r.busy) return;
    if (this.missingWalks(r.from, r.to).length) {   // other stations are close now: the ways there first
      this.findWalks(r.from, r.to).then(() => { if (this.route === r && !this.missingWalks(r.from, r.to).length) { this.updateRail(); this.drawRoute(); } }).catch(e => console.error(MOD, e));
      return;
    }
    r.rail = this.findRail(r.from, r.to, r.km); r.byRail = !!r.byRail && !!r.rail;
  }
  /** what is sent to the others: the route with the view that is open here */
  routeData() {
    const r = this.route;
    return r?.from && r.to ? {from: r.from, to: r.to, points: r.points ?? null, km: r.km ?? null, rail: r.rail ?? null, byRail: !!this.railView, uid: r.uid ?? game.user.id} : null;
  }
  async setRoute(from, to, {byRail = false} = {}) {
    const mine = this.route = {from, to, uid: game.user.id, busy: true}, late = () => this.route !== mine;   // my route – drawn in my colour; late: another one was chosen meanwhile
    if (from && to && this.mode?.startsWith("route")) this.setMode(null);
    if (from && to) {
      this.drawRoute(true);
      try {
        let streets = !!maskSrc();
        if (streets) try { await router.load(); } catch (e) { streets = false; notify(`No route over the streets: ${e.message}. The direct way is shown.`, "warn"); }
        await new Promise(r => setTimeout(r, 30));   // let "Finding the way …" show
        if (late()) return;
        // without a street map the route is the straight line (km: null → shown as "direct")
        const res = streets ? await router.route(from, to) : {points: [[from.x, from.y], [to.x, to.y]], km: null};
        if (late()) return;
        this.walks = new Map();
        await this.findWalks(from, to);
        if (late()) return;
        const rail = this.findRail(from, to, res?.km);
        if (!res && !rail) notify("No way over the streets found between these points.", "warn");
        this.route = {from, to, uid: game.user.id, ...(res ?? {}), rail, byRail: !!rail && (byRail || !res)};
      } catch (e) { if (late()) return; console.error(MOD, e); notify(`Routing failed: ${e.message}`, "error"); }
    }
    if (this.route) delete this.route.busy;
    this.drawRoute();
  }
  drawRoute(busy = false) {
    if (!this.el) return;   // closed while the way was searched
    const svg = this.el.svg, box = this.el.routebox, r = this.route, rail = this.railView;
    svg.innerHTML = "";
    const used = rail?.legs.map(l => l.line).join() ?? "";   // the lines of the ride are visible with their stations
    if (used !== (this.railUsed ?? "")) { this.railUsed = used; this.drawTransit(); }
    // the route (line and flags) in the colour of the player whose route it is
    this.el.stage.style.setProperty("--rc", userColor(game.users.get(r?.uid) ?? game.user));
    const P = ([x, y]) => `${(x * IMG.w).toFixed(1)},${(y * IMG.h).toFixed(1)}`;
    const line = (pts, w, cls) => `<polyline class="${cls}" data-w="${w}" stroke-width="${w / (this.view?.s ?? 1)}" points="${pts.map(P).join(" ")}"/>`;
    const walks = (rail?.walks ?? []).map((w, i) => w && {...w, end: i === 1}).filter(Boolean);
    if (rail) svg.innerHTML = walks.map(w => line(w.points, 9, "nca-route-glow") + line(w.points, 6, "nca-route-walk")).join("") + line(rail.points, 13, "nca-route-glow") + line(rail.points, 4, "nca-route-line") + rail.changes.map(([x, y]) => `<circle class="nca-route-change" cx="${(x * IMG.w).toFixed(1)}" cy="${(y * IMG.h).toFixed(1)}"/>`).join("");
    else if (r?.points) svg.innerHTML = line(r.points, 9, "nca-route-glow") + line(r.points, 4, "nca-route-line");
    else if (r?.from && r?.to) svg.innerHTML = line([[r.from.x, r.from.y], [r.to.x, r.to.y]], 3, "nca-route-air");
    this.drawMarkers();
    if (!r || (!r.from && !r.to)) { box.hidden = true; return; }
    box.hidden = false;
    const conf = k => Number(game.settings.get(MOD, k));
    const footKm = (r.rail?.walks ?? []).reduce((n, w) => n + (w?.km ?? 0), 0), footTime = km => fmtTime(km / SPEEDS.find(s => s.key === "foot").kmh);
    const trainTip = !r.rail ? "" : `Train${footKm ? ` with ${footTime(footKm)} on foot to and from the stations` : ""}: ${[...new Map((r.rail.legs ?? []).map(g => [g.line, g])).values()].map(g => { const l = lineById(g.line);
      return `${g.name} ${l?.kmh ?? conf("railKmh")} km/h, ${l?.stop ?? conf("railStop")} min per stop, ${l?.change ?? conf("railChange")} min to change`; }).join(" · ")}`;
    const train = r.rail ? `<span class="${rail ? "is-on" : ""}" title="${esc(trainTip)}"><i class="fas fa-train-subway"></i> ${fmtTime(Number(r.rail.hours) || 0)}</span>` : "";
    const times = km => `<div class="nca-rb-times">${SPEEDS.map(sp => `<span title="${sp.label} (${sp.kmh} km/h)"><i class="fas ${sp.icon}"></i> ${fmtTime((sp.direct ? air : km) / sp.kmh)}</span>`).join("")}${train}</div>`;
    const air = r.from && r.to ? Math.hypot(r.to.x - r.from.x, (r.to.y - r.from.y) * IMG.h / IMG.w) * kmPerMapWidth() : 0;
    const walkRow = w => `<div><i class="fas fa-person-walking"></i> On foot → ${w.end ? esc(r.to.label) : `<b>${esc(w.station)}</b>`} <small>${fmtKm(w.km)} · ${footTime(w.km)}</small></div>`;
    let body = "";
    if (busy) body = `<div class="nca-rb-busy"><i class="fas fa-spinner fa-spin"></i> Finding the way …</div>`;
    else if (rail) {
      const stops = rail.legs.reduce((n, l) => n + l.stops, 0), n = rail.changes.length;
      body = `<div class="nca-rb-dist"><b>${fmtKm(rail.km)}</b> by train${footKm ? ` + ${fmtKm(footKm)} on foot` : ""} · ${stops} stop${stops === 1 ? "" : "s"} · ${n ? `${n} change${n === 1 ? "" : "s"}` : "direct"}</div>
        ${r.km ? times(r.km) : `<div class="nca-rb-times">${train}</div>`}
        <div class="nca-rb-legs">${walks.filter(w => !w.end).map(walkRow).join("")}${rail.legs.map(l => `<div><span class="nca-swatch" style="background:${esc(l.color)}"></span> <b>${esc(l.name)}</b> → ${esc(l.to)} <small>${l.stops} stop${l.stops === 1 ? "" : "s"}</small></div>`).join("")}${walks.filter(w => w.end).map(walkRow).join("")}</div>`;
    } else if (r.km) {
      const dists = this.routeDistricts(r.points);
      const danger = dists.filter(d => DISTRICTS[d]?.danger);
      body = `<div class="nca-rb-dist"><b>${fmtKm(r.km)}</b> over the streets · ${fmtKm(air)} direct</div>
        ${times(r.km)}
        <div class="nca-rb-districts">${dists.map(d => `<span class="${DISTRICTS[d]?.danger ? "is-danger" : ""}" title="${esc(DISTRICTS[d]?.danger ?? "")}">${esc(districtName(d))}</span>`).join(" › ")}</div>
        ${danger.length ? `<div class="nca-rb-warn"><i class="fas fa-triangle-exclamation"></i> Through ${danger.map(d => `${esc(districtName(d))} (${esc(DISTRICTS[d].danger)})`).join(", ")}</div>` : ""}`;
    } else if (r.points) body = `<div class="nca-rb-dist"><b>${fmtKm(air)}</b> direct</div>${times(air)}`;
    else if (r.from && r.to) body = `<div class="nca-rb-dist">${fmtKm(air)} direct – no street route</div>${train ? `<div class="nca-rb-times">${train}</div>` : ""}`;
    else body = `<div class="nca-rb-dist">Click the destination on the map.</div>`;
    box.innerHTML = `<div class="nca-rb-head"><i class="fas fa-route"></i>
        <span><b>${esc(r.from?.label ?? "?")}</b> → <b>${esc(r.to?.label ?? "?")}</b></span>
        ${r.rail && !busy ? `<button type="button" data-rb="rail" class="${rail ? "active" : ""}" title="${rail ? "Show the way over the streets" : "Show the way by train"}"><i class="fas fa-train-subway"></i></button>` : ""}
        <button type="button" data-rb="swap" title="Swap start and destination"><i class="fas fa-right-left"></i></button>
        ${r.points || rail ? `<button type="button" data-rb="show" title="Show this route to all players"><i class="fas fa-users"></i></button>` : ""}
        <button type="button" data-rb="clear" title="Clear the route"><i class="fas fa-xmark"></i></button></div>${body}`;
    box.onclick = ev => {
      const a = ev.target.closest("[data-rb]")?.dataset.rb;
      if (a === "clear") { this.route = null; this.setMode(null); this.drawRoute(); }
      else if (a === "swap" && r.from && r.to) this.setRoute(r.to, r.from, {byRail: !!rail});
      else if (a === "rail") { r.byRail = !rail; this.drawRoute(); }
      else if (a === "show") this.shareRoute();
    };
  }
  /** the districts the route runs through (from the district areas) */
  routeDistricts(points) {
    const out = [];
    for (let i = 0; i < points.length; i++) {
      const [x, y] = points[i], prev = points[i - 1];
      const steps = prev ? Math.max(1, Math.ceil(Math.hypot(x - prev[0], y - prev[1]) / 0.004)) : 1;
      for (let k = 1; k <= steps; k++) {
        const d = districtAt(prev ? prev[0] + (x - prev[0]) * k / steps : x, prev ? prev[1] + (y - prev[1]) * k / steps : y);
        if (d && out[out.length - 1] !== d) out.push(d);
      }
    }
    return out;
  }

  // ---------- drawing ----------
  drawAll() { if (!this.el) return; this.drawAreas(); this.drawDistricts(); this.drawTransit(); this.drawPlaces(); this.drawMarkers(); this.drawPanel(); this.drawRoute(); this.setMode(this.mode, this.modeData); this.applyBlinks(); }
  /** the transit lines are switched on and the map is ready */
  get transitOn() { return this.showTransit && mapReady && TRANSIT.length > 0; }
  /** a line that stays on the map: switched on, or its card is open */
  lineShown(id) { return mapReady && (!!allLMarks()[id] || this.railView?.legs.some(l => l.line === id) || (this.transitOn && !this.transitOff.has(id)) || this.ctxLine === id); }
  lineOn(id) { return this.transitOn && !this.transitOff.has(id); }
  drawTransit() {
    if (!this.el) return;
    const b = this.el.root.querySelector('[data-act="transit"]');
    b.hidden = !TRANSIT.length || !mapReady; b.classList.toggle("active", this.showTransit);
    this.tipSig = "";
    const marks = allLMarks();
    this.el.tsvg.innerHTML = !mapReady ? "" : TRANSIT.map((l, i) => { const by = marks[l.id]; return `<g data-line="${l.id}" class="${this.lineShown(l.id) ? "is-shown" : ""}${by ? " is-marked" : ""}" style="--tc:${lineColor(l)}${by ? `;--mc:${esc(userColor(by[0]))}` : ""}"><g transform="scale(${IMG.w} ${IMG.h})">${lineSVG(l, i)}</g></g>`; }).join("");
    this.hoverLines(this.linesHot ?? []);
    this.el.panel.querySelectorAll("[data-teye]").forEach(e => { e.className = this.eyeClass(e.dataset.teye); });
    if (this.linesDrawn !== undefined && this.linesDrawn !== this.linesNow()) this.drawPlaces();   // places with a dynamic icon follow their lines
    this.applyBlinks();
  }
  linesNow() { return TRANSIT.filter(l => this.lineShown(l.id)).map(l => l.id).join(); }
  eyeClass(id) { return `nca-eye fas ${this.lineOn(id) ? "fa-eye" : "fa-eye-slash"}`; }
  /** the eye of a line: show / hide it permanently; with all lines off it switches on this one alone */
  toggleLine(id) {
    if (!lineById(id)) return;
    if (!this.showTransit) { this.showTransit = true; this.transitOff = new Set(TRANSIT.map(l => l.id).filter(x => x !== id)); }
    else if (!this.transitOff.delete(id)) this.transitOff.add(id);
    if (TRANSIT.every(l => this.transitOff.has(l.id))) { this.showTransit = false; this.transitOff.clear(); }
    this.saveShown();
    this.drawTransit();
    if (this.cur.type === "line") this.drawPanel();
  }
  /** a click on a line: open its card, another click closes it */
  /** a click on a line – on the map or in the side panel, like a district: marked (by anybody) → the mark is removed for everybody;
   *  otherwise it is marked (for everybody, it stays visible) and its card opens */
  async selectLine(id) {
    if (!lineById(id)) return;
    this.setHoverKey(null);
    if (allLMarks()[id]) {
      await unmarkAll("lmark", id);
      if (this.cur.type === "line" && this.cur.id === id) this.go({type: "home"});
      return;
    }
    this.go({type: "line", id});
    return toggleLMark(id);
  }
  /** the GM loaded other lines (then they are all shown) or edited one */
  transitChanged(loaded) {
    if (!this.el || !this.view) return;
    this.cleanNav();
    if (loaded) { this.transitOff.clear(); this.linesHot = []; this.showTransit = TRANSIT.length > 0; this.saveShown(); }
    this.el.hover.hidden = true;
    this.updateRail();
    this.drawTransit(); this.drawPlaces(); this.drawPanel(); this.drawRoute();
  }
  /** the lines in the overview: a click opens the card, the eye shows / hides the line */
  transitHTML() {
    if (!TRANSIT.length) return "";
    return `<div class="nca-h">Transit lines</div><div class="nca-list">${TRANSIT.map(l => `<button type="button" class="nca-row" data-tline="${l.id}" title="${esc(l.name)}">
        <span class="nca-swatch" style="background:${lineColor(l)}"></span><span class="nca-name">${esc(l.name)}</span><span class="nca-count">${(allLMarks()[l.id] ?? []).map(u => `<i class="nca-ldot" style="background:${esc(userColor(u))}" title="Marked by ${esc(u.name)}"></i>`).join("")}${stationsOf(l.id).length || ""}</span>
        <i class="${this.eyeClass(l.id)}" data-teye="${l.id}" title="Show / hide this line permanently"></i></button>`).join("")}</div>`;
  }
  /** the card of a line */
  lineHTML(id, gm) {
    const l = lineById(id); if (!l) return "";
    const c = lineColor(l), on = this.lineOn(id), stops = stationsOf(id);
    return `${this.backHTML()}
      <div class="nca-card" style="border-left-color:${c}">
        <div class="nca-card-title" data-tline="${id}"><span class="nca-code big" style="background:${c};color:#000"><i class="fas fa-train-subway"></i></span> ${esc(l.name)}</div>
        ${(() => { const by = allLMarks()[id] ?? []; return by.length ? `<div class="nca-pinned"><i class="fas fa-highlighter"></i> Marked by ${by.map(u => `<span style="--uc:${esc(userColor(u))}">${esc(u.name)}</span>`).join("")}</div>` : ""; })()}
        <div class="nca-lightrow">${this.lightButton("lmark", id)}</div>
        ${descHTML(l.desc)}
        <div class="nca-actions"><button type="button" data-tshow="${id}" title="Show / hide this line permanently"><i class="fas ${on ? "fa-eye-slash" : "fa-eye"}"></i> ${on ? "Hide line" : "Keep line visible"}</button>
          ${gm ? `<button type="button" data-tedit="${id}"><i class="fas fa-pen"></i> Edit</button>
          <button type="button" data-tadd="${id}" title="Click the place of the new station on the map"><i class="fas fa-plus"></i> Add station</button>` : ""}<div class="nca-linkrow">${journalButton(`line:${id}`, l.name)}${sceneButton(`line:${id}`, l.name)}</div></div>
      </div>
      ${stops.length ? `<div class="nca-h">Stations</div><div class="nca-list">${stops.map(x => this.rowHTML(x)).join("")}</div>` : gm ? `<p class="nca-help">No stations yet. A station is a place that belongs to a line.</p>` : ""}`;
  }
  /** GM: name, description and colour of a line */
  editLine(id) {
    const l = lineById(id); if (!isGM() || !l) return;
    const content = `<form class="nca-edit"><div class="form-group"><label>Name</label><div class="form-fields"><input type="text" name="name" value="${esc(l.name)}">${clearButton("name")}</div></div>
      <div class="form-group"><label>Colour</label><div class="form-fields">${colorField("color", lineColor(l))}</div></div>
      <div class="form-group"><label>Passengers can ride this line (routes by train)</label><input type="checkbox" name="ride"${l.ride ? " checked" : ""}></div>
      <div class="form-group" title="Empty: the module setting counts (shown in grey)"><label>Speed (km/h)</label>${timeField(l, "kmh")}</div>
      <div class="form-group" title="Empty: the module setting counts (shown in grey)"><label>Stop at a station (min)</label>${timeField(l, "stop")}</div>
      <div class="form-group" title="Empty: the module setting counts (shown in grey)"><label>Change to this line (min)</label>${timeField(l, "change")}</div>
      <div class="form-group stacked"><label>Description ${clearButton("desc")}</label><textarea name="desc" rows="8" title="Lines like &quot;Operator: NCART&quot; at the end are shown as a list">${esc(l.desc)}</textarea></div></form>`;
    new Dialog({title: `Edit line: ${l.name}`, content, default: "save", render: dialogFields, buttons: {
      save: {icon: '<i class="fas fa-save"></i>', label: "Save", callback: async html => {
        const e = (html[0] ?? html).querySelector("form").elements, color = e.color.value.toLowerCase();
        await changeLine(id, {name: e.name.value.trim() || l.src, desc: e.desc.value.trim(), tint: color === l.color ? "" : color, ride: e.ride.checked, ...Object.fromEntries(Object.keys(TIMES).map(k => [k, timeValue(e[k], k)]))});
      }},
      cancel: {icon: '<i class="fas fa-times"></i>', label: "Cancel"},
    }}, {width: 460}).render(true);
  }
  drawDistricts() {
    if (!this.el) return;
    const ctx = this.ctxDistrict?.id ?? null, marks = allMarks();
    this.el.dsvg.style.display = mapReady ? "" : "none";
    this.el.layer.classList.toggle("no-zones", !mapReady);
    this.el.root.querySelector('[data-act="districts"]').hidden = !hasDistricts() || !mapReady;
    this.el.dsvg.classList.toggle("show-all", this.showAll);
    this.el.dsvg.querySelectorAll("path").forEach(p => {
      p.classList.toggle("is-on", p.dataset.d === ctx);
      p.classList.toggle("is-marked", !!marks[p.dataset.d]);
    });
    this.el.layer.querySelectorAll(".nca-dlabel, .nca-mark").forEach(e => e.remove());
    // who marked which district: name chips in the user colour
    this.el.layer.insertAdjacentHTML("afterbegin", Object.entries(marks).filter(([k]) => !isOutside(k)).map(([k, users]) => {
      const d = DISTRICTS[k];
      return `<div class="nca-mark" style="left:${(d.label[0] * IMG.w).toFixed(0)}px;top:${(d.label[1] * IMG.h).toFixed(0)}px;--dc:${d.color}">
        <div class="nca-mark-name"><b>${k}</b> ${esc(d.name)}</div>
        <div class="nca-mark-users">${users.map(u => `<span style="--uc:${esc(userColor(u))}" title="Marked by ${esc(u.name)}">${esc(u.name)}</span>`).join("")}</div></div>`;
    }).join(""));
    this.drawTabs(marks);
    if (this.showAll) this.el.layer.insertAdjacentHTML("afterbegin", Object.entries(DISTRICTS).filter(([k]) => !marks[k] && !isOutside(k)).map(([k, d]) =>
      `<div class="nca-dlabel" style="left:${(d.label[0] * IMG.w).toFixed(0)}px;top:${(d.label[1] * IMG.h).toFixed(0)}px;--dc:${d.color}" title="${esc(d.name)}"><b>${k}</b><span> ${esc(d.name)}</span></div>`).join(""));
    this.el.root.querySelector('[data-act="districts"]')?.classList.toggle("active", this.showAll);
  }
  /** a tab for every marked district (next to "Overview") */
  drawTabs(marks = allMarks()) {
    const ctx = this.ctxDistrict?.id ?? null, cur = this.cur;
    const keys = Object.keys(DISTRICTS).filter(k => marks[k]);
    const scroll = this.el.tabs.scrollLeft, lmarks = allLMarks(), lines = TRANSIT.filter(l => lmarks[l.id]), many = keys.length + lines.length > 3;
    this.el.tabs.innerHTML = keys.map(k => `<button type="button" class="nca-tab${k === ctx ? " active" : ""}" data-tab="${k}" style="--dc:${DISTRICTS[k].color}" title="${esc(DISTRICTS[k].name)} – marked by ${esc(marks[k].map(u => u.name).join(", "))}&#10;Right-click: unmark (for everybody)">
        <b>${k}</b><span class="nca-tab-name">${esc(many ? DISTRICTS[k].name.replace(/^The /, "") : DISTRICTS[k].name)}</span><span class="nca-tab-users">${marks[k].map(u => `<i style="background:${esc(userColor(u))}"></i>`).join("")}</span></button>`).join("")
      + lines.map(l => `<button type="button" class="nca-tab${cur.type === "line" && cur.id === l.id ? " active" : ""}" data-ltab="${l.id}" style="--dc:${lineColor(l)}" title="${esc(l.name)} – marked by ${esc(lmarks[l.id].map(u => u.name).join(", "))}&#10;Right-click: unmark (for everybody)">
        <b><i class="fas fa-train-subway"></i></b><span class="nca-tab-name">${esc(l.name)}</span><span class="nca-tab-users">${lmarks[l.id].map(u => `<i style="background:${esc(userColor(u))}"></i>`).join("")}</span></button>`).join("");
    this.el.tabs.scrollTo({left: scroll, behavior: "instant"});
    this.el.root.querySelector(".nca-tab-home")?.classList.toggle("active", cur.type === "home" && !this.query);
    this.tabArrows();
    const on = this.el.tabs.querySelector(".active"), sel = ctx ?? (cur.type === "line" ? `line:${cur.id}` : null);   // the tab appears a moment after the card opens
    if (on && sel !== this.tabCtx) on.scrollIntoView({block: "nearest", inline: "nearest", behavior: "instant"});
    this.tabCtx = on ? sel : null;
  }
  tabArrows() {
    if (!this.el) return;
    const t = this.el.tabs, over = t.scrollWidth > t.clientWidth + 1;
    const [l, r] = this.el.root.querySelectorAll(".nca-tab-arrow");
    l.hidden = r.hidden = !over;
    if (over) { l.disabled = t.scrollLeft <= 0; r.disabled = t.scrollLeft + t.clientWidth >= t.scrollWidth - 1; }
  }
  /** right-click on a district tab: unmark it (for everybody) and close it – the tab that is then first
   *  is the open card; no tab left → Overview */
  async tabClose(ev) {
    const b = ev.target.closest("[data-tab],[data-ltab]"); if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    const k = b.dataset.tab, lid = b.dataset.ltab; if (!DISTRICTS[k] && !lineById(lid)) return;
    this.setHoverKey(null);
    await (lid ? unmarkAll("lmark", lid) : unmarkAll("district", k));
    if (!this.el) return;
    if (lid && !(this.cur.type === "line" && this.cur.id === lid)) return this.drawPanel();   // another card is open: it stays
    const first = Object.keys(DISTRICTS).find(d => d !== k && allMarks()[d]);
    this.nav = [{type: "home"}]; this.query = ""; this.el.q.value = "";
    if (first) this.go({type: "district", id: first, cat: null}, {zoom: false});
    else this.go({type: "home"}, {push: false});
  }
  async tabClick(ev) {
    const b = ev.target.closest("button"); if (!b) return;
    if (b.dataset.tabscroll) return this.el.tabs.scrollBy({left: Number(b.dataset.tabscroll) * 140, behavior: "smooth"});
    const t = b.dataset.tab;
    if (t === "home") return this.go({type: "home"});
    if (DISTRICTS[t]) this.go({type: "district", id: t, cat: null});
    if (lineById(b.dataset.ltab)) this.go({type: "line", id: b.dataset.ltab});
  }
  /** the territories; built anew only when something about them changed, so the logos do not flicker */
  drawAreas() {
    if (!this.el) return;
    const list = allAreas(), box = this.el.areas, on = this.cur.type === "area" ? this.cur.id : null, button = this.el.root.querySelector('[data-act="areas"]');
    const html = list.map(a => `<div class="nca-area${a.hidden ? " is-hidden" : ""}${a.zone ? " has-zone" : ""}" data-area="${esc(a.id)}" style="left:${(a.x * IMG.w).toFixed(1)}px;top:${(a.y * IMG.h).toFixed(1)}px;width:${(a.w * IMG.w / 100).toFixed(1)}px;height:${(a.h * IMG.w / 100).toFixed(1)}px;--ac:${esc(a.color)};--ao:${a.opacity / 100}">${a.zone ? "<u></u>" : ""}${a.img ? `<img src="${esc(a.img)}" alt="" draggable="false" decoding="async">` : ""}${a.label ? `<b>${esc(areaName(a))}</b>` : ""}</div>`).join("");
    if (html !== this.areaSig) { this.areaSig = html; box.innerHTML = html; }
    box.classList.toggle("is-shown", this.showAreas);
    box.style.display = mapReady ? "" : "none";
    box.querySelectorAll(".nca-area").forEach(e => e.classList.toggle("is-on", e.dataset.area === on));
    button.hidden = !list.length || !mapReady; button.classList.toggle("active", this.showAreas);
  }
  /** the icon of a place at the moment: "icon", "line" or "cat:<key>"; an opened category goes before a line. Only the mouse on a line changes nothing, so icons do not flicker */
  lookOf(x, cat = this.ctxCat) {
    const s = showOf(x); if (s !== "dyn") return s;
    if (isText(x)) return "icon";
    if (cat && catsOf(x).includes(cat)) return `cat:${cat}`;
    return linesOf(x).some(l => this.lineShown(l.id)) ? "line" : "icon";
  }
  drawPlaces() {
    if (!this.el) return;
    const layer = this.el.layer, cur = this.cur, selId = cur.type === "place" ? cur.id : null;
    const dist = this.ctxDistrict?.id ?? null, cat = this.ctxCat, tag = this.ctxTag;
    layer.querySelectorAll("[data-place], .nca-pmark").forEach(e => e.remove());
    const pm = allPMarks(), chips = [], names = [];
    this.linesDrawn = this.linesNow();
    const html = allPlaces().map(p => {
      const look = this.lookOf(p, cat), sym = look.startsWith("cat:") ? {...p, img: "", tint: false, icon: CATEGORIES[look.slice(4)].icon} : p;
      const inScope = (!dist || p.district === dist) && (!cat || catsOf(p).includes(cat)) && (!tag || hasTag(p, tag));
      const filtering = !!(dist || cat || tag), text = isText(sym), named = p.label && !text, size = p.builtin ? 1 : placeScale(p), ps = size === 1 ? "" : `;--ps:${size}`;
      const by = pm[p.id];
      if (by) chips.push(`<div class="nca-pmark${p.builtin || (look !== "line" && placeTip(sym)) ? "" : " is-under"}${named ? " has-name" : ""}${text ? " is-text" : ""}" style="left:${(p.x * IMG.w).toFixed(1)}px;top:${(p.y * IMG.h + (p.builtin ? HIT.h / 2 + 3 : 4)).toFixed(1)}px${ps}">${by.map(u => `<span style="--uc:${esc(userColor(u))}" title="Marked by ${esc(u.name)}">${esc(u.name)}</span>`).join("")}</div>`);
      const cls = [p.id === selId ? "is-sel" : "", by ? "is-marked" : "", filtering && !inScope ? "is-dim" : "", (cat || tag) && inScope && p.id !== selId ? "is-hl" : "", p.hidden ? "is-hidden" : "", p.top ? "is-top" : ""].join(" ");
      const tip = `${p.builtin ? p.code + " · " : ""}${p.name}${p.hidden ? " (hidden from players)" : ""}${by ? ` – marked by ${by.map(u => u.name).join(", ")}` : ""}`;
      const mc = by ? `;--mc:${esc(userColor(by[0]))}` : "";
      const left = (p.x * IMG.w).toFixed(1), top = (p.y * IMG.h).toFixed(1);
      const ls = look !== "line" || !mapReady ? [] : linesOf(p);
      // the name below the icon; the name of a station comes and goes with it
      if (named || (text && p.label && ls.length)) names.push(`<div class="nca-plabel ${cls}${ls.length ? " is-stop" : placeTip(sym) ? " is-tip" : p.builtin ? " is-num" : ""}${ls.length && filtering && inScope ? " is-on" : ""}" data-place="${esc(p.id)}"${ls.length ? ` data-lines="${ls.map(l => l.id).join(" ")}"` : ""} style="left:${left}px;top:${p.builtin ? (p.y * IMG.h + HIT.h / 2).toFixed(1) : top}px${ps}${mc}" data-tooltip="${esc(tip)}">${esc(p.name)}</div>`);
      if (text && !ls.length) return `<div class="nca-text ${cls}" data-place="${esc(p.id)}" style="left:${left}px;top:${top}px;--c:${esc(p.color || "#ffd400")}${ps}${mc}" data-tooltip="${esc(tip)}">${esc(p.name)}</div>`;
      if (ls.length) return `<div class="nca-stop ${cls}${filtering && inScope ? " is-on" : ""}" data-place="${esc(p.id)}" data-lines="${ls.map(l => l.id).join(" ")}" style="left:${left}px;top:${top}px;--tc:${lineFill(ls)}${ps}${mc}" data-tooltip="${esc(tip)}"></div>`;
      return p.builtin
        ? `<div class="nca-hit ${cls}" data-place="${esc(p.id)}" style="left:${left}px;top:${top}px;width:${HIT.w}px;height:${HIT.h}px${mc}" data-tooltip="${esc(tip)}"></div>`
        : `<div class="nca-pin ${cls}${placeTip(sym) ? " is-tip" : ""}" data-place="${esc(p.id)}" style="left:${left}px;top:${top}px;--c:${esc(p.color || "#ffd400")}${ps}${mc}" data-tooltip="${esc(tip)}">${placeSymbol(sym)}</div>`;
    }).join("");
    layer.insertAdjacentHTML("beforeend", names.join("") + html + chips.join(""));   // names below the icons
    this.updateStops();
    this.applyBlinks();
  }
  drawMarkers() {
    if (!this.el) return;
    const layer = this.el.layer;
    layer.querySelectorAll("[data-marker]").forEach(e => e.remove());
    const at = (p, html, cls, title) => `<div class="nca-marker ${cls}" data-marker="1" title="${esc(title)}" style="left:${(p.x * IMG.w).toFixed(1)}px;top:${(p.y * IMG.h).toFixed(1)}px">${html}</div>`;
    let out = "";
    const cur = this.cur, sel = cur.type === "point" ? `${cur.uid}:${cur.pid}` : null;
    for (const u of game.users) for (const p of pointsOf(u)) {
      const name = pointName(u, p), c = esc(userColor(u)), selc = sel === `${u.id}:${p.id}` ? " is-sel" : "";
      const ic = pointIcon(p), own = ic !== POINT_TYPES[p.type].icon;
      const body = p.type === "me" ? (own ? `<b class="nca-pt-dot"><i class="fas ${ic}"></i></b>` : `<b class="nca-pt-dot">${esc(u.name.slice(0, 1).toUpperCase())}</b>`)
        : p.type === "we" ? `<i class="fas ${own ? ic : "fa-people-group"} nca-pt-we"></i>` : `<i class="fas ${ic} nca-pt-pin"></i>`;
      out += `<div class="nca-marker nca-pt is-${p.type}${p.type === "pin" && hasTip(ic) ? " is-tip" : ""}${selc}" data-marker="1" data-point="${esc(p.id)}" data-uid="${esc(u.id)}" style="--uc:${c};left:${(p.x * IMG.w).toFixed(1)}px;top:${(p.y * IMG.h).toFixed(1)}px"
        title="${esc(`${POINT_TYPES[p.type].label} – ${name} (${u.name})`)}">${body}<span>${esc(name)}</span></div>`;
    }
    const r = this.route;
    if (r?.from) out += at(r.from, `<i class="fas fa-flag"></i>`, "is-start", `Start: ${r.from.label}`);
    if (r?.to) out += at(r.to, `<i class="fas fa-flag-checkered"></i>`, "is-goal", `Destination: ${r.to.label}`);
    layer.insertAdjacentHTML("beforeend", out);
    this.applyBlinks();
  }

  // ---------- side panel ----------
  drawPanel() {
    if (!this.el) return;
    requestAnimationFrame(() => this.reHover());   // the row under the mouse is new
    const p = this.el.panel, gm = isGM(), cur = this.cur;
    if (this.query) return void (p.innerHTML = this.searchHTML());
    let html = "";
    if (cur.type === "place") { const pl = placeById(cur.id); html = pl ? this.placeHTML(pl, gm) : ""; }
    else if (cur.type === "district") html = this.districtHTML(cur.id, cur.cat);
    else if (cur.type === "cat") html = this.catHTML(cur.id);
    else if (cur.type === "tag") html = this.tagHTML(cur.id);
    else if (cur.type === "area") html = this.areaHTML(cur.id, gm);
    else if (cur.type === "line") html = this.lineHTML(cur.id, gm);
    else if (cur.type === "point") html = this.pointHTML(cur.uid, cur.pid);
    if (!html) { this.nav = [{type: "home"}]; html = this.homeHTML(gm); }
    p.innerHTML = html;
    this.drawTabs();
  }
  backHTML() {
    const prev = this.nav[this.nav.length - 2];
    if (!prev || prev.type === "home") return "";   // "Overview" is in the tab row
    const label = prev.type === "district" ? districtName(prev.id) : prev.type === "cat" ? CATEGORIES[prev.id]?.label ?? "Back"
      : prev.type === "place" ? placeById(prev.id)?.name ?? "Back" : prev.type === "line" ? lineById(prev.id)?.name ?? "Back" : prev.type === "tag" ? tagList(allPlaces()).find(([k]) => k === prev.id)?.[1].label ?? "Back" : prev.type === "area" ? areaById(prev.id)?.name || "Territory" : "Back";
    return `<div class="nca-back"><button type="button" data-back><i class="fas fa-chevron-left"></i> ${esc(label)}</button></div>`;
  }
  homeHTML(gm) {
    const places = allPlaces(), favs = favsOf(), fav = sorted(places.filter(x => favs.has(x.id))), tags = tagList(places), areas = [...allAreas()].sort((a, b) => byName(areaName(a), areaName(b)));
    const mine = sorted(places.filter(x => !x.builtin && showOf(x) !== "line" && !favs.has(x.id)));   // stations are in the card of their line, favourites on top
    const count = d => places.filter(x => x.district === d).length;
    const ccount = c => places.filter(x => catsOf(x).includes(c)).length;
    return `${this.pointsListHTML()}${fav.length ? `<div class="nca-h">Favourites</div><div class="nca-list">${fav.map(x => this.rowHTML(x)).join("")}</div>` : ""}${hasDistricts() ? `<div class="nca-h">Districts</div>
      <div class="nca-list">${Object.entries(DISTRICTS).filter(([k, d]) => !isOutside(k) || count(k) || d.desc).map(([k, d]) => `<button type="button" class="nca-row" data-district="${k}" title="${esc(districtName(k))}">
        <span class="nca-swatch" style="background:${d.color}"></span><span class="nca-code">${k}</span><span class="nca-name">${esc(d.name)}</span>
        ${d.danger ? `<span class="nca-danger" title="${esc(d.danger)}"><i class="fas fa-triangle-exclamation"></i></span>` : ""}<span class="nca-count">${count(k)}</span></button>`).join("")}</div>` : ""}
      ${this.transitHTML()}
      ${areas.length ? `<div class="nca-h">Territories</div><div class="nca-list">${areas.map(a => `<button type="button" class="nca-row${a.hidden ? " is-hidden" : ""}" data-area="${esc(a.id)}" title="${esc(areaName(a))}"><span class="nca-swatch" style="background:${esc(a.color)}"></span><span class="nca-name">${esc(areaName(a))}</span>${a.hidden ? `<i class="fas fa-eye-slash" title="Hidden from players"></i>` : ""}</button>`).join("")}</div>` : ""}
      <div class="nca-h">Categories</div>
      <div class="nca-list">${Object.entries(CATEGORIES).map(([c, v]) => `<button type="button" class="nca-row" data-cat="${c}" title="${esc(v.label)}">
        <span class="nca-cicon">${catIcon(c)}</span><span class="nca-name">${esc(v.label)}</span><span class="nca-count">${ccount(c)}</span></button>`).join("")}</div>
      ${tags.length ? `<div class="nca-h">Tags</div><div class="nca-chips">${tags.map(([k, v]) => tagChip(k, v.label, v.count)).join("")}</div>` : ""}
      ${mine.length ? `<div class="nca-h">Places</div><div class="nca-list">${mine.map(x => this.rowHTML(x)).join("")}</div>`
        : places.length ? "" : `<p class="nca-help">No places yet.${gm ? " Right-click the map → <b>Add a place here</b>, or load a file under <b>Files &amp; Backup</b>." : ""}</p>`}
      ${gm ? `<div class="nca-h">New</div><div class="nca-files">
        <button type="button" data-new="place" title="New place: click on the map"><i class="fas fa-plus"></i> New place</button>
        <button type="button" data-new="cat" title="New category"><i class="fas fa-plus"></i> New category</button>
        <button type="button" data-new="area" title="New territory, e.g. of a gang: click on the map"><i class="fas fa-plus"></i> New territory</button></div>
      <div class="nca-h">Files</div><div class="nca-files is-single">
        <button type="button" data-files title="Save and load POIs, map, street map and transit lines, or everything in one backup (module settings)"><i class="fas fa-box-archive"></i> Files &amp; Backup</button></div>` : ""}
      <p class="nca-help"><i class="fas fa-computer-mouse"></i> Drag to move, wheel to zoom. <b>Click</b> a place to open it and mark it for everybody (a click on a marked place removes the mark – whoever set it)${hasDistricts() ? "; districts work the same way" : ""}. <b>Middle mouse</b>: ping for everybody, <b>Shift + middle</b>: also centre everybody's map there. <b>Right-click</b>: menu (open without marking, route, position${gm ? ", new place" : ""}).</p>`;
  }
  rowHTML(x, {showDistrict = false} = {}) {
    return `<button type="button" class="nca-row${x.hidden ? " is-hidden" : ""}" data-goto="${esc(x.id)}" title="${esc(x.name)}">
      <span class="nca-code"${x.builtin ? ` style="background:${DISTRICTS[x.district]?.color ?? "#b3271f"};color:#000"` : ` style="background:transparent"`}>${x.builtin ? esc(x.code) : placeSymbol(x)}</span>
      <span class="nca-name">${esc(x.name)}${showDistrict && DISTRICTS[x.district] ? ` <small>· ${esc(districtName(x.district))}</small>` : ""}</span>
      <span class="nca-rcats">${linesOf(x).map(l => `<span class="nca-swatch" style="background:${lineColor(l)}" title="${esc(l.name)}"></span>`).join("")}${catsOf(x).map(c => `<span title="${esc(CATEGORIES[c].label)}">${catIcon(c)}</span>`).join("")}</span>
      ${x.hidden ? `<i class="fas fa-eye-slash" title="Hidden from players"></i>` : ""}${this.starHTML(x.id)}</button>`;
  }
  /** the star at the end of a row: favourites are first in the lists of this user */
  starHTML(id) { const on = favsOf().has(id); return `<i class="${on ? "fas is-fav" : "far"} fa-star nca-star" data-fav="${esc(id)}" title="${on ? "Remove from your favourites" : "Add to your favourites"}"></i>`; }
  searchHTML() {
    const q = this.query.toLowerCase();
    const places = allPlaces(), tags = tagList(places).filter(([k]) => k.includes(q)), areas = allAreas().filter(a => `${areaName(a)} ${a.desc}`.toLowerCase().includes(q));
    const hits = sorted(places.filter(x => `${x.code ?? ""} ${x.name} ${x.desc ?? ""} ${tagsOf(x).join(" ")} ${districtName(x.district)} ${catsOf(x).map(c => CATEGORIES[c].label).join(" ")} ${linesOf(x).map(l => l.name).join(" ")}`.toLowerCase().includes(q)));
    const dists = Object.entries(DISTRICTS).filter(([k, d]) => (!isOutside(k) || d.desc || places.some(x => x.district === k)) && (d.name.toLowerCase().includes(q) || d.gangs.toLowerCase().includes(q) || d.security.toLowerCase().includes(q)));
    return `${tags.length ? `<div class="nca-chips">${tags.map(([k, v]) => tagChip(k, v.label, v.count)).join("")}</div>` : ""}${areas.length ? `<div class="nca-h">Territories</div><div class="nca-list">${areas.map(a => `<button type="button" class="nca-row" data-area="${esc(a.id)}"><span class="nca-swatch" style="background:${esc(a.color)}"></span><span class="nca-name">${esc(areaName(a))}</span></button>`).join("")}</div>` : ""}${dists.length ? `<div class="nca-h">Districts</div><div class="nca-list">${dists.map(([k, d]) => `<button type="button" class="nca-row" data-district="${k}" title="${esc(districtName(k))}"><span class="nca-swatch" style="background:${d.color}"></span><span class="nca-code">${k}</span><span class="nca-name">${esc(d.name)}</span></button>`).join("")}</div>` : ""}
      <div class="nca-h">${hits.length} place${hits.length === 1 ? "" : "s"}</div><div class="nca-list">${hits.slice(0, 150).map(x => this.rowHTML(x, {showDistrict: true})).join("")}</div>`;
  }
  /** a district: card, category chips (filter), its places grouped by category */
  districtHTML(k, cat) {
    const d = DISTRICTS[k]; if (!d) return "";
    const places = sorted(allPlaces().filter(x => x.district === k));
    const used = Object.keys(CATEGORIES).filter(c => places.some(x => catsOf(x).includes(c)));
    const chips = `<div class="nca-chips"><button type="button" class="nca-chip${cat ? "" : " active"}" data-fcat="">All <b>${places.length}</b></button>${used.map(c =>
      `<button type="button" class="nca-chip${cat === c ? " active" : ""}" data-fcat="${c}" title="${esc(CATEGORIES[c].label)}">${catIcon(c)} ${esc(CATEGORIES[c].label)} <b>${places.filter(x => catsOf(x).includes(c)).length}</b></button>`).join("")}</div>`;
    const groups = (cat ? [cat] : used).map(c => {
      const list = places.filter(x => catsOf(x).includes(c));
      return `<div class="nca-h">${catIcon(c)} ${esc(CATEGORIES[c].label)}</div><div class="nca-list">${list.map(x => this.rowHTML(x)).join("")}</div>`;
    }).join("");
    const uncat = cat ? [] : places.filter(x => !catsOf(x).length);
    return `${this.backHTML()}
      <div class="nca-card" style="border-left-color:${d.color}">
        <div class="nca-card-title" data-district="${k}" title="${esc(districtName(k))}"><span class="nca-code big" style="background:${d.color};color:#000">${k}</span> ${esc(d.name)}</div>
        <div class="nca-lightrow">${d.danger ? `<span class="nca-danger-chip">${esc(d.danger)}</span>` : ""}${this.lightButton("district", k)}</div>
        ${descHTML(d.desc)}
        ${factsHTML(d, k)}
        ${(() => { const pins = pinsOnDistrict(k); return pins.length ? `<div class="nca-pinned"><i class="fas fa-thumbtack"></i> Marked by ${pins.map(h => `<span style="--uc:${esc(userColor(h.u))}">${esc(h.u.name)}</span>`).join("")}</div>` : ""; })()}
        <div class="nca-actions">${isOutside(k) ? "" : pinsOnDistrict(k).length
          ? `<button type="button" data-dunmark="${k}" class="nca-markloc is-on" title="Removes the marks of all players on this district"><i class="fas fa-thumbtack"></i> Unmark Location</button>`
          : `<button type="button" data-dmark="${k}" class="nca-markloc"><i class="fas fa-thumbtack"></i> Mark Location</button>`}
          ${isGM() ? `<button type="button" data-dedit="${k}"><i class="fas fa-pen"></i> Edit</button>
          <button type="button" data-ddelete="${k}" class="nca-danger-btn" title="Delete name and texts – the zone stays"><i class="fas fa-eraser"></i> Delete texts</button>` : ""}<div class="nca-linkrow">${journalButton(`district:${k}`, `${k} ${d.name}`)}${sceneButton(`district:${k}`, `${k} ${d.name}`)}</div></div>
      </div>
      ${places.length ? chips : `<p class="nca-help">No known locations in this district.</p>`}
      ${groups}
      ${uncat.length ? `<div class="nca-h">Other</div><div class="nca-list">${uncat.map(x => this.rowHTML(x)).join("")}</div>` : ""}`;
  }
  /** a position marker: owner, name (the owner can rename it), navigate to it */
  pointHTML(uid, pid) {
    const hit = findPoint(uid, pid); if (!hit) return "";
    const {u, p} = hit, mine = u.id === game.user.id, t = POINT_TYPES[p.type], d = districtAt(p.x, p.y);
    return `${this.backHTML()}
      <div class="nca-card" style="border-left-color:${esc(userColor(u))}">
        <div class="nca-card-title" data-gopoint="${esc(p.id)}" data-uid="${esc(u.id)}"><i class="fas ${pointIcon(p)}" style="color:${esc(userColor(u))}"></i> ${esc(pointName(u, p))}</div>
        <div class="nca-pt-meta">${esc(t.label)} · set by <b style="color:${esc(userColor(u))}">${esc(u.name)}</b>${d ? ` · ${esc(districtName(d))}` : ""}</div>
        ${mine ? `<div class="nca-pt-name"><input type="text" name="pname" value="${esc(p.name)}" placeholder="${esc(t.deflt(u))}" data-pid="${esc(p.id)}">
          <button type="button" data-pt="save" title="Save the name"><i class="fas fa-check"></i></button></div>
          <div class="nca-pt-icons">${MARKER_ICONS.map(i => `<button type="button" data-picon="${i}" class="${pointIcon(p) === `fa-${i}` ? "active" : ""}" title="${i}"><i class="fas fa-${i}"></i></button>`).join("")}</div>` : ""}
        <div class="nca-actions">
          <button type="button" data-pt="center"><i class="fas fa-crosshairs"></i> Center</button>
          <button type="button" data-pt="from"><i class="fas fa-flag"></i> Route from</button>
          <button type="button" data-pt="to"><i class="fas fa-flag-checkered"></i> Route to</button>
          ${mine ? `<button type="button" data-pt="move"><i class="fas fa-arrows-up-down-left-right"></i> Move</button>
          <button type="button" data-pt="remove" class="nca-danger-btn"><i class="fas fa-eraser"></i> Remove</button>` : ""}
        </div>
      </div>`;
  }
  /** all position markers of all users (home page) */
  pointsListHTML() {
    const rows = [];
    for (const u of game.users) for (const p of pointsOf(u)) rows.push(`<button type="button" class="nca-row" data-gopoint="${esc(p.id)}" data-uid="${esc(u.id)}" title="${esc(pointName(u, p))} · ${esc(u.name)}">
      <span class="nca-cicon" style="color:${esc(userColor(u))}"><i class="fas ${pointIcon(p)}"></i></span>
      <span class="nca-name">${esc(pointName(u, p))} <small>· ${esc(u.name)}</small></span></button>`);
    return rows.length ? `<div class="nca-h">Markers</div><div class="nca-list">${rows.join("")}</div>` : "";
  }
  /** a category city-wide, grouped by district */
  catHTML(c) {
    const v = CATEGORIES[c]; if (!v) return "";
    const places = sorted(allPlaces().filter(x => catsOf(x).includes(c)));
    const byD = Object.keys(DISTRICTS).filter(k => places.some(x => x.district === k));
    return `${this.backHTML()}
      <div class="nca-card"><div class="nca-card-title"><span class="nca-cicon big">${catIcon(c)}</span> ${esc(v.label)}</div>
        <p class="nca-desc">${places.length} place${places.length === 1 ? "" : "s"}${hasDistricts() ? ` in ${byD.length} district${byD.length === 1 ? "" : "s"}` : ""}.</p>
        ${isGM() ? `<div class="nca-actions"><button type="button" data-catedit="${c}"><i class="fas fa-pen"></i> Edit</button>
          <button type="button" data-catdelete="${c}" class="nca-danger-btn"><i class="fas fa-trash"></i> Delete</button></div>` : ""}</div>
      ${byD.map(k => `<div class="nca-h"><span class="nca-swatch" style="background:${DISTRICTS[k].color}"></span> ${esc(districtName(k))}</div>
        <div class="nca-list">${places.filter(x => x.district === k).map(x => this.rowHTML(x)).join("")}</div>`).join("")}
      ${places.some(x => !DISTRICTS[x.district]) ? `<div class="nca-h">${hasDistricts() ? "Elsewhere" : "Places"}</div><div class="nca-list">${places.filter(x => !DISTRICTS[x.district]).map(x => this.rowHTML(x)).join("")}</div>` : ""}`;
  }
  /** all places with a tag */
  tagHTML(key) {
    const places = sorted(allPlaces().filter(x => hasTag(x, key))); if (!places.length) return "";
    const label = tagsOf(places[0]).find(t => tagKey(t) === key);
    return `${this.backHTML()}<div class="nca-card"${TAG_COLORS.has(key) ? ` style="border-left-color:${esc(TAG_COLORS.get(key))}"` : ""}><div class="nca-card-title"><span class="nca-cicon big"><i class="fas fa-tag"${TAG_COLORS.has(key) ? ` style="color:${esc(TAG_COLORS.get(key))}"` : ""}></i></span> ${esc(label)}</div>
      <p class="nca-desc">${places.length} place${places.length === 1 ? "" : "s"} with this tag.</p></div>
      <div class="nca-h">Places</div><div class="nca-list">${places.map(x => this.rowHTML(x, {showDistrict: true})).join("")}</div>`;
  }
  /** the card of a territory */
  areaHTML(id, gm) {
    const a = areaById(id); if (!a) return "";
    const name = areaName(a);
    return `${this.backHTML()}<div class="nca-card" style="border-left-color:${esc(a.color)}">
        <div class="nca-card-title"><span class="nca-code big" style="background:${esc(a.color)};color:#000"><i class="fas fa-flag"></i></span> ${esc(name)}</div>
        ${a.hidden ? `<div class="nca-hidden-note"><i class="fas fa-eye-slash"></i> Hidden from players</div>` : ""}
        ${descHTML(a.desc)}
        <div class="nca-actions"><button type="button" data-aa="center"><i class="fas fa-crosshairs"></i> Center</button>
          ${gm ? `<button type="button" data-aa="edit"><i class="fas fa-pen"></i> Edit</button>
          <button type="button" data-aa="hide"><i class="fas ${a.hidden ? "fa-eye" : "fa-eye-slash"}"></i> ${a.hidden ? "Show to players" : "Hide from players"}</button>
          <button type="button" data-aa="move"><i class="fas fa-arrows-up-down-left-right"></i> Move</button>
          <button type="button" data-aa="delete" class="nca-danger-btn"><i class="fas fa-trash"></i> Delete</button>` : ""}
          <div class="nca-linkrow">${journalButton(`area:${id}`, name)}${sceneButton(`area:${id}`, name)}</div></div></div>`;
  }
  /** a territory in the middle of the map, as large as it fits */
  showArea(a) {
    const r = this.el.vp.getBoundingClientRect(), s = Math.min(r.width / (a.w * IMG.w / 100 * 2), r.height / (a.h * IMG.w / 100 * 2));
    this.centerOn(a.x, a.y, Math.min(this.maxZoom(), Math.max(this.fitScale(), s)));
  }
  /** GM: edit a territory (a) or create one with its middle at pt */
  editArea(a, pt = null) {
    if (!isGM()) return;
    const isNew = !a, windowKey = `area:${a?.id}`; if (!isNew && isOpen(windowKey)) return;
    a ??= {name: "", desc: "", img: "", color: "#b3271f", zone: true, label: true, hidden: false, w: 10, h: 10, opacity: 60};
    const slide = (n, v, lo, hi) => `<div class="form-fields"><input type="range" name="${n}" value="${v}" min="${lo}" max="${hi}" step="${n === "opacity" ? 5 : 0.5}"><output class="nca-out">${v} %</output></div>`;
    const content = `<form class="nca-edit nca-sections">
      ${section("area", "fa-flag", "Territory", `
        <div class="form-group"><label>Name</label><div class="form-fields"><input type="text" name="name" value="${esc(a.name)}" placeholder="Unnamed territory">${clearButton("name")}</div></div>
        <div class="form-group"><label>Players</label>${check("hidden", a.hidden, "Hidden from players")}</div>`)}
      ${section("arealook", "fa-palette", "Look on the map", `
        <div class="form-group" title="An image of your own. Everybody loads it, so it has to be in a folder the players can read"><label>Logo</label><div class="form-fields"><input type="text" name="img" value="${esc(a.img)}" placeholder="none"><button type="button" class="nca-clear" data-pickimg="img" title="Choose an image"><i class="fas fa-folder-open"></i></button>${clearButton("img")}</div></div>
        <div class="form-group"><label>Colour</label><div class="form-fields">${colorField("color", a.color)}</div></div>
        <div class="form-group" title="In % of the map width"><label>Width</label>${slide("w", a.w, 1, 60)}</div>
        <div class="form-group" title="In % of the map width"><label>Height</label>${slide("h", a.h, 1, 60)}</div>
        <div class="form-group"><label>Opacity</label>${slide("opacity", a.opacity, 5, 100)}</div>
        <div class="form-group is-top"><label>Options</label><div class="nca-checks">${check("zone", a.zone, "Coloured area behind the logo", "Without a logo the area is always coloured")}${check("label", a.label, "Show the name on the map")}</div></div>`)}
      ${section("areatext", "fa-file-lines", "Text", `<div class="form-group stacked"><label><span>Description <small>players see it</small></span> ${clearButton("desc")}</label><textarea name="desc" rows="4">${esc(a.desc)}</textarea></div>`)}</form>`;
    const dialog = new Dialog({title: isNew ? "New territory" : `Edit territory: ${areaName(a)}`, content, default: "save",
      render: html => { dialogFields(html); pickImage(html); sections(html, dialog); (html[0] ?? html).querySelectorAll("input[type=range]").forEach(i => i.addEventListener("input", () => { i.nextElementSibling.textContent = `${i.value} %`; })); },
      buttons: {
        save: {icon: '<i class="fas fa-save"></i>', label: isNew ? "Add" : "Save", callback: async html => {
          const f = (html[0] ?? html).querySelector("form").elements, id = a.id ?? foundry.utils.randomID();
          if (isNew) { this.showAreas = true; this.saveShown(); this.nav = [{type: "home"}, {type: "area", id}]; }
          await saveArea({id, ...(isNew ? {x: pt.x, y: pt.y} : {}), name: f.name.value.trim(), desc: f.desc.value.trim(), img: imagePath(f.img.value), color: f.color.value, zone: f.zone.checked, label: f.label.checked, hidden: f.hidden.checked,
            w: Number(f.w.value), h: Number(f.h.value), opacity: Number(f.opacity.value)});
        }},
        cancel: {icon: '<i class="fas fa-times"></i>', label: "Cancel"},
      }}, SECTION_DIALOG).render(true);
    if (!isNew) openDialogs.set(windowKey, dialog);
  }
  async areaAction(act, a) {
    if (!a) return;
    if (act === "center") return this.showArea(a);
    if (!isGM()) return;
    if (act === "edit") return this.editArea(a);
    if (act === "hide") return saveArea({id: a.id, hidden: !a.hidden});
    if (act === "move") return this.setMode("moveArea", a.id);
    if (act === "delete" && await Dialog.confirm({title: "Delete territory", content: `<p>Delete the territory <b>${esc(areaName(a))}</b> with its text and links? Places in it stay.</p>`, defaultYes: false})) return deleteArea(a.id);
  }
  /** on every card: is it highlighted for everybody? The other half of the switch changes that, the card stays open */
  lightButton(kind, id) {
    const by = ({pmark: allPMarks, district: allMarks, lmark: allLMarks})[kind]()[id] ?? [];
    const half = (on, label, tip) => `<button type="button" class="${on === by.length > 0 ? "active" : ""}" data-light="${kind}" data-id="${esc(id)}" data-on="${on ? 1 : ""}" title="${esc(tip)}">${label}</button>`;
    return `<div class="nca-light">${half(false, "Not highlighted", by.length ? "Remove the highlight for everybody" : "Not highlighted on the map")}${half(true, "Highlighted", by.length ? `Highlighted for everybody by ${by.map(u => u.name).join(", ")}` : "Highlight it on the map for everybody")}</div>`;
  }
  setLight(kind, id, on) {
    const marks = {pmark: allPMarks, district: allMarks, lmark: allLMarks}[kind]?.(); if (!marks || !!marks[id] === on) return;
    this.setHoverKey(null);
    return !on ? unmarkAll(kind, id) : ({pmark: togglePMark, district: toggleMark, lmark: toggleLMark})[kind](id);
  }
  placeHTML(x, gm) {
    const d = DISTRICTS[x.district];
    return `${this.backHTML()}
      <div class="nca-card" style="border-left-color:${d?.color ?? "#c4a062"}">
        <div class="nca-card-title" data-goto="${esc(x.id)}" title="${esc(x.name)}">${x.builtin ? `<span class="nca-code big" style="background:${d?.color ?? "#b3271f"};color:#000">${esc(x.code)}</span>` : placeSymbol(x)} ${esc(x.name)}</div>
        <div class="nca-lightrow">${d ? `<button type="button" class="nca-link" data-district="${x.district}"><span class="nca-swatch" style="background:${d.color}"></span>${esc(districtName(x.district))}${d.danger ? ` <span class="nca-danger-chip">${esc(d.danger)}</span>` : ""}</button>` : ""}${this.lightButton("pmark", x.id)}</div>
        <div class="nca-chips">${catsOf(x).map(c => `<button type="button" class="nca-chip" data-cat="${c}">${catIcon(c)} ${esc(CATEGORIES[c].label)}</button>`).join("")}${linesOf(x).map(l => `<button type="button" class="nca-chip" data-tline="${l.id}"><span class="nca-swatch" style="background:${lineColor(l)}"></span> ${esc(l.name)}</button>`).join("")}${tagsOf(x).map(t => tagChip(tagKey(t), t)).join("")}</div>
        ${x.hidden ? `<div class="nca-hidden-note"><i class="fas fa-eye-slash"></i> Hidden from players</div>` : ""}
        ${(() => { const pins = pinsOnPlace(x); return pins.length ? `<div class="nca-pinned"><i class="fas fa-thumbtack"></i> Marked by ${pins.map(h => `<span style="--uc:${esc(userColor(h.u))}">${esc(h.u.name)}</span>`).join("")}</div>` : ""; })()}
        ${pictureHTML(x)}
        ${descHTML(x.desc, "—")}
        ${gm && x.notes ? `<div class="nca-notes"><b>GM notes</b><br>${esc(x.notes).replace(/\n/g, "<br>")}</div>` : ""}
        <div class="nca-actions">
          ${(() => { const any = pinsOnPlace(x).length;
            return any ? `<button type="button" data-pa="unpin" class="nca-markloc is-on" title="Removes the marks of all players on this place"><i class="fas fa-thumbtack"></i> Unmark Location</button>`
              : `<button type="button" data-pa="pin" class="nca-markloc"><i class="fas fa-thumbtack"></i> Mark Location</button>`; })()}
          <button type="button" data-fav="${esc(x.id)}" title="Your favourites are first in your lists"><i class="${favsOf().has(x.id) ? "fas is-fav" : "far"} fa-star"></i> ${favsOf().has(x.id) ? "Favourite" : "Add favourite"}</button>
          <button type="button" data-pa="center"><i class="fas fa-crosshairs"></i> Center</button>
          <button type="button" data-pa="from"><i class="fas fa-flag"></i> Route from</button>
          <button type="button" data-pa="to"><i class="fas fa-flag-checkered"></i> Route to</button>
          <button type="button" data-pa="me"><i class="fas fa-street-view"></i> I am here</button>
          <button type="button" data-pa="we"><i class="fas fa-people-group"></i> We are here</button>
          ${gm ? `<button type="button" data-pa="edit"><i class="fas fa-pen"></i> Edit</button>
          <button type="button" data-pa="hide"><i class="fas ${x.hidden ? "fa-eye" : "fa-eye-slash"}"></i> ${x.hidden ? "Show to players" : "Hide from players"}</button>
          ${x.builtin ? "" : `<button type="button" data-pa="move"><i class="fas fa-arrows-up-down-left-right"></i> Move</button>`}
          <button type="button" data-pa="delete" class="nca-danger-btn"><i class="fas fa-trash"></i> Delete</button>` : ""}
          <div class="nca-linkrow">${journalButton(`place:${x.id}`, x.builtin ? `${x.code} ${x.name}` : x.name)}${sceneButton(`place:${x.id}`, x.builtin ? `${x.code} ${x.name}` : x.name)}</div>
        </div>
      </div>`;
  }
  panelClick(ev) {
    const t = ev.target.closest("button"); if (!t) return;
    if ("files" in t.dataset) return openSettings("files");
    const fav = ev.target.closest("[data-fav]")?.dataset.fav;
    if (fav) return toggleFav(fav);
    if (t.dataset.tag !== undefined) return this.go({type: "tag", id: t.dataset.tag});
    if (t.dataset.area) { const a = areaById(t.dataset.area); if (a) { this.go({type: "area", id: a.id}); this.showArea(a); } return; }
    if (t.dataset.aa) return this.areaAction(t.dataset.aa, areaById(this.cur.id));
    const eye = ev.target.closest("[data-teye]")?.dataset.teye ?? t.dataset.tshow;
    if (eye) return this.toggleLine(eye);
    if (t.dataset.light) return this.setLight(t.dataset.light, t.dataset.id, !!t.dataset.on);
    if (t.dataset.tedit) return this.editLine(t.dataset.tedit);
    if (t.dataset.tline) return this.selectLine(t.dataset.tline);
    if (t.dataset.tadd) return this.setMode("add", t.dataset.tadd);
    if (t.dataset.new) return t.dataset.new === "cat" ? this.editCategory() : this.setMode(t.dataset.new === "area" ? "addArea" : "add");
    if (t.dataset.catedit) return this.editCategory(t.dataset.catedit);
    if (t.dataset.catdelete) return this.deleteCategory(t.dataset.catdelete);
    if (t.dataset.dedit) return this.editDistrict(t.dataset.dedit);
    if (t.dataset.ddelete) return this.clearDistrict(t.dataset.ddelete);
    if (t.dataset.journal) return openJournal(t.dataset.journal, t.dataset.what);
    if (t.dataset.scene) return openScene(t.dataset.scene, t.dataset.what);
    if (t.dataset.dmark) {
      const d = DISTRICTS[t.dataset.dmark];
      return d && this.placePoint("pin", {x: d.label[0], y: d.label[1], districtId: t.dataset.dmark});
    }
    if (t.dataset.dunmark) return unmarkAll("dpin", t.dataset.dunmark);
    if (t.dataset.gopoint) {
      const hit = findPoint(t.dataset.uid, t.dataset.gopoint); if (!hit) return;
      const onPlace = pinPlace(hit.p), onDistrict = pinDistrict(hit.p);
      this.go(onDistrict ? {type: "district", id: onDistrict, cat: null} : onPlace ? {type: "place", id: onPlace.id} : {type: "point", uid: hit.u.id, pid: hit.p.id}, {push: false, zoom: false});
      return this.centerOn(hit.p.x, hit.p.y, Math.max(this.view.s, this.fitScale() * 3));
    }
    if (t.dataset.picon) {
      const cur = this.cur, hit = cur.type === "point" ? findPoint(cur.uid, cur.pid) : null;
      if (hit && hit.u.id === game.user.id) return patchPoint(hit.p.id, {icon: t.dataset.picon});
      return;
    }
    if (t.dataset.pt) {
      const cur = this.cur, hit = cur.type === "point" ? findPoint(cur.uid, cur.pid) : null; if (!hit) return;
      const pt = {x: hit.p.x, y: hit.p.y, label: pointName(hit.u, hit.p)}, a = t.dataset.pt;
      if (a === "center") return this.centerOn(pt.x, pt.y, Math.max(this.view.s, this.fitScale() * 3));
      if (a === "from") { this.setRoute(pt, this.route?.to ?? null); if (!this.route?.to) this.setMode("routeTo"); return; }
      if (a === "to") return this.routeTo(pt);
      if (a === "save") return patchPoint(hit.p.id, {name: this.el.panel.querySelector("[name=pname]").value.trim()});
      if (a === "move") return this.setMode("movePoint", hit.p.id);
      if (a === "remove") { this.back(); return removePoint(hit.p.id); }
    }
    if (t.hasAttribute("data-back")) return this.back();
    if (t.dataset.fcat !== undefined) {   // category filter inside a district
      const cur = this.cur; if (cur.type !== "district") return;
      cur.cat = t.dataset.fcat || null; this.drawPanel(); return this.drawPlaces();
    }
    if (t.dataset.district) return this.selectDistrict(t.dataset.district, {zoom: true});
    if (t.dataset.cat) return this.go({type: "cat", id: t.dataset.cat});
    if (t.dataset.goto) return this.selectPlace(t.dataset.goto, {center: true});
    const a = t.dataset.pa, x = this.cur.type === "place" ? placeById(this.cur.id) : null;
    if (x?.pic && t.hasAttribute("data-pic")) return showPicture(x);
    if (!a || !x) return;
    const pt = this.pointOf(x);
    if (a === "center") this.centerOn(x.x, x.y, Math.max(this.view.s, this.fitScale() * 3));
    else if (a === "from") { this.setRoute(pt, this.route?.to ?? null); if (!this.route?.to) this.setMode("routeTo"); }
    else if (a === "to") this.routeTo(pt);
    else if (POINT_TYPES[a]) this.placePoint(a, pt);
    else if (a === "unpin") unmarkAll("place", x.id);
    else if (a === "edit") this.editPlace(x);
    else if (a === "hide") this.patchPlace(x, {hidden: !x.hidden});
    else if (a === "move") this.setMode("move", x.id);
    else if (a === "delete") this.deletePlace(x);
  }

  // ---------- GM: places ----------
  async patchPlace(x, patch) {
    const c = custom();
    if (x.builtin) c.edits = {...c.edits, [x.code]: {...(c.edits[x.code] ?? {}), ...patch}};
    else c.places = c.places.map(p => p.id === x.id ? {...p, ...patch} : p);
    await saveCustom(c);
  }
  async movePlace(id, pt) {
    const x = placeById(id);
    if (x && !x.builtin) await this.patchPlace(x, {x: pt.x, y: pt.y, district: districtAt(pt.x, pt.y) ?? x.district});
  }
  /** GM: every place can be deleted – also the numbered ones from a POI file */
  async deletePlace(x) {
    if (!isGM()) return;
    const ok = await Dialog.confirm({title: "Delete place", content: `<p>Delete <b>${esc(x.builtin ? `${x.code} ${x.name}` : x.name)}</b> with its texts, GM notes and links? Only a saved POI file brings it back.</p>`, defaultYes: false});
    if (ok) await deletePoi(x);
  }
  /** edit a place (built-in: name, categories, description, GM notes, hidden) or create one at pt */
  editPlace(x, pt = null, line = null) {
    if (!isGM()) return;
    const isNew = !x, builtin = !!x?.builtin, onLine = lineById(line);   // line: a new station of this line
    x ??= {name: "", desc: "", notes: "", hidden: false, icon: BY_CAT, color: "#ffd400", cats: [], district: districtAt(pt.x, pt.y) ?? "",
      ...(onLine ? {icon: "train-subway", color: lineColor(onLine), lines: [line], cats: CATEGORIES.ncart ? ["ncart"] : []} : {})};
    const windowKey = `place:${x.id ?? ""}:${linesOf(x).map(l => l.id)}`; if (!isNew && isOpen(windowKey)) return;
    const cats = catsOf(x);
    const pick = (name, hint, value, what) => `<div class="form-group" title="${hint}"><label>${what}</label><div class="form-fields"><input type="text" name="${name}" value="${esc(value)}" placeholder="none"><button type="button" class="nca-clear" data-pickimg="${name}" title="Choose an image"><i class="fas fa-folder-open"></i></button>${clearButton(name)}</div></div>`;
    const content = `<form class="nca-edit nca-sections">
      ${section("place", "fa-location-dot", "Place", `
        <div class="form-group"><label>Name</label><div class="form-fields"><input type="text" name="name" value="${esc(x.rawName ?? x.name)}" placeholder="Unnamed place">${clearButton("name")}</div></div>
        ${builtin || !hasDistricts() ? "" : `<div class="form-group"><label>District</label><select name="district"><option value="">— none —</option>${Object.entries(DISTRICTS).map(([k, d]) => `<option value="${k}"${k === x.district ? " selected" : ""}>${isOutside(k) ? esc(d.name) : `${k}${d.name ? ` – ${esc(d.name)}` : ""}`}</option>`).join("")}</select></div>`}
        <div class="form-group"><label>Players</label>${check("hidden", x.hidden, "Hidden from players")}</div>
        ${builtin ? `<p class="notes">Numbered place ${esc(x.code)} – "Reset" restores the text and categories from the POI file.</p>` : ""}`)}
      ${section("look", "fa-palette", "Look on the map", `${builtin ? "" : `
        <div class="form-group"><label>Icon</label>${iconSelect([BY_CAT, NO_ICON, ...ICONS], x.icon || "location-dot", {[BY_CAT]: "Icon from category", [NO_ICON]: "No icon – only the name"})}</div>
        <div class="form-group"><label>Colour</label><div class="form-fields">${colorField("color", x.color || "#ffd400")}</div></div>
        <div class="form-group" title="Default: the Icon size everybody chooses in the module settings (Display). The other sizes are in % of it"><label>Size</label><select name="size">${[["S", "Small"], ["", "Default (as in Settings)"], ["L", "Large"], ["XL", "Very large"], ["XXL", "Huge"]].map(([k, l]) => [k, k ? `${l} (${Math.round(PLACE_SIZES[k] * 100)} %)` : l]).map(([k, l]) => `<option value="${k}"${k === (x.size ?? "") ? " selected" : ""}>${l}</option>`).join("")}</select></div>
        ${pick("img", "Shown instead of the icon. Everybody loads it, so it has to be in a folder the players can read", x.img, "Own icon")}
        <div class="form-group" title="Dynamic: the chosen icon – while one of its categories is open or one of its lines is shown, the icon of that one.&#10;Fixed: always the same."><label>Icon on the map</label><select name="showmode"><option value="dyn">Dynamic</option><option value="fix">Fixed</option></select></div>
        <div class="form-group"><label>Always show</label><select name="showfix" data-show="${esc(showOf(x))}"></select></div>`}
        <div class="form-group is-top"><label>Options</label><div class="nca-checks">${check("top", x.top, "Always on top", "Drawn above all other places where they overlap")}${check("label", x.label, "Always show the name", "Not only when the mouse is on it. The name of a station dot appears together with its line")}${builtin ? "" : check("tint", x.tint, "Own icon in the colour above", "Made for icons in one colour, such as SVG files")}</div></div>`)}
      ${section("tags", "fa-tag", "Tags", tagField(tagsOf(x)))}
      ${section("cats", "fa-shapes", "Categories", `<div class="nca-catpick">${Object.entries(CATEGORIES).map(([c, v]) =>
        `<label><input type="checkbox" name="cat" value="${c}" data-name="${esc(v.label)}"${cats.includes(c) ? " checked" : ""}> ${catIcon(c)} ${esc(v.label)}</label>`).join("")}</div>`)}
      ${!TRANSIT.length ? "" : section("lines", "fa-train-subway", "Transit lines", `<div class="nca-catpick">${TRANSIT.map(l =>
        `<label><input type="checkbox" name="line" value="${l.id}" data-name="${esc(l.name)}"${x.lines?.includes(l.id) ? " checked" : ""}> <span class="nca-swatch" style="background:${lineColor(l)}"></span> ${esc(l.name)}</label>`).join("")}</div>`, linesOf(x).length > 0)}
      ${section("texts", "fa-file-lines", "Texts and picture", `
        ${pick("pic", "Shown on the card of the place, a click enlarges it. Everybody loads it, so it has to be in a folder the players can read", x.pic, "Picture")}
        <div class="form-group stacked"><label><span>Description <small>players see it</small></span> ${clearButton("desc")}</label><textarea name="desc" rows="6" title="Lines like &quot;Nearby: The Afterlife&quot; at the end are shown as a list">${esc(x.desc)}</textarea></div>
        <div class="form-group stacked"><label><span>GM notes <small>only you</small></span> ${clearButton("notes")}</label><textarea name="notes" rows="3">${esc(x.notes)}</textarea></div>`)}
    </form>`;
    const read = html => {
      const f = (html[0] ?? html).querySelector("form");
      const data = {name: f.elements.name.value.trim(), desc: f.desc.value.trim(), notes: f.notes.value.trim(), hidden: f.elements.hidden.checked, pic: imagePath(f.pic.value), top: f.elements.top.checked, label: f.elements.label.checked, tags: readTags(f).tags,
        cats: [...f.querySelectorAll("[name=cat]:checked")].map(i => i.value)};
      if (TRANSIT.length) { const ids = [...f.querySelectorAll("[name=line]:checked")].map(i => i.value); if (ids.length || x.lines) data.lines = ids; }
      if (!builtin) Object.assign(data, {icon: f.icon.value, size: f.elements.size.value, show: f.showmode.value === "dyn" ? "dyn" : f.showfix.value, img: imagePath(f.img.value), tint: f.tint.checked, color: f.color.value, district: f.district?.value ?? x.district ?? ""});
      return data;
    };
    const buttons = {
      save: {icon: '<i class="fas fa-save"></i>', label: isNew ? "Add" : "Save", callback: async html => {
        const data = read(html);
        await saveTags(readTags((html[0] ?? html).querySelector("form")).all);
        if (isNew) {
          const c = custom(), id = foundry.utils.randomID();
          c.places = [...c.places, {id, x: pt.x, y: pt.y, ...data}];
          this.nav = [{type: "home"}, ...(onLine ? [{type: "line", id: line}] : []), {type: "place", id}];
          await saveCustom(c);
        } else await this.patchPlace(x, data);
      }},
      ...(builtin ? {reset: {icon: '<i class="fas fa-rotate-left"></i>', label: "Reset", callback: async () => {
        const c = custom(); const edits = {...c.edits}; delete edits[x.code]; c.edits = edits; await saveCustom(c);
      }}} : {}),
      cancel: {icon: '<i class="fas fa-times"></i>', label: "Cancel"},
    };
    const dialog = new Dialog({title: onLine ? `New station: ${onLine.name}` : isNew ? "New place" : `Edit: ${x.name}`, content, buttons, default: "save", render: html => { dialogFields(html); pickImage(html); tagEditor(html); placeSections(html); sections(html, dialog); }}, SECTION_DIALOG).render(true);
    if (!isNew) openDialogs.set(windowKey, dialog);
  }
  /** GM: rename a category, change its icon – or create one (c = null) */
  editCategory(c = null) {
    if (!isGM()) return;
    const v = c ? CATEGORIES[c] : {label: "", icon: "circle"}; if (!v) return;
    const content = `<form class="nca-edit">
      <div class="form-group"><label>Name</label><input type="text" name="label" value="${esc(v.label)}" placeholder="New category"></div>
      <div class="form-group"><label>Icon</label><div class="form-fields"><i class="nca-iconprev fas fa-${esc(v.icon)}"></i>${iconSelect(CAT_ICONS, v.icon)}</div></div></form>`;
    new Dialog({title: c ? `Edit category: ${v.label}` : "New category", content, default: "save",
      render: html => { const h = html[0] ?? html, i = h.querySelector(".nca-iconprev"); h.querySelector("[name=icon]").addEventListener("change", ev => { i.className = `nca-iconprev fas fa-${ev.target.value}`; }); },
      buttons: {
        save: {icon: '<i class="fas fa-save"></i>', label: c ? "Save" : "Add", callback: async html => {
          const f = (html[0] ?? html).querySelector("form"), label = f.elements.label.value.trim() || v.label || "New category", icon = f.elements.icon.value;
          await changeCategories(all => ({...all, [c ?? foundry.utils.randomID()]: {label, icon}}));
        }},
        cancel: {icon: '<i class="fas fa-times"></i>', label: "Cancel"},
      }}, {width: 400}).render(true);
  }
  async deleteCategory(c) {
    const v = CATEGORIES[c]; if (!isGM() || !v) return;
    const n = allPlaces().filter(x => catsOf(x).includes(c)).length;
    const ok = await Dialog.confirm({title: "Delete category", content: `<p>Delete the category <b>${esc(v.label)}</b>?${n ? ` Its ${n} place${n === 1 ? "" : "s"} stay${n === 1 ? "s" : ""}, only without this category.` : ""}</p>`, defaultYes: false});
    if (ok) await changeCategories(all => { delete all[c]; return all; });
  }
  /** GM: name, texts and colour of a district */
  editDistrict(k) {
    const d = DISTRICTS[k]; if (!isGM() || !d) return;
    const line = (n, label) => `<div class="form-group"><label>${label}</label><div class="form-fields"><input type="text" name="${n}" value="${esc(d[n])}">${clearButton(n)}</div></div>`;
    const t = cleanLevels(game.settings.get(MOD, "travel")), level = t.levels[k] ?? "";
    const levels = `<div class="form-group" title="Shown on the card of the district"><label>Security level</label><div class="form-fields">
        <select name="level"><option value="">—</option>${LEVELS.map(l => `<option value="${l}"${level === l ? " selected" : ""}>${LEVEL_NAMES[l]}${l === "custom" ? " …" : ""}</option>`).join("")}</select>
        <label class="nca-hardened"><input type="checkbox" name="hardened"${t.hardened[k] ? " checked" : ""}> Hardened</label></div></div>
      <div class="form-group nca-customlevel"${level === "custom" ? "" : " hidden"}><label>Custom level</label><div class="form-fields"><input type="text" name="customLevel" value="${esc(t.custom[k])}" maxlength="60" placeholder="e.g. Corporate lockdown">${clearButton("customLevel")}</div></div>`;
    const content = `<form class="nca-edit">${line("name", "Name")}
      <div class="form-group"><label>Colour</label><div class="form-fields">${colorField("color", d.color)}</div></div>
      <div class="form-group stacked"><label>Description ${clearButton("desc")}</label><textarea name="desc" rows="5">${esc(d.desc)}</textarea></div>
      ${line("manager", "City Manager")}${line("security", "Security")}${levels}${line("gangs", "Gangs")}${line("danger", "Danger (warning on routes)")}</form>`;
    new Dialog({title: `Edit district: ${k} ${d.name}`, content, default: "save", render: html => {
      dialogFields(html);
      const f = (html[0] ?? html).querySelector("form").elements, row = f.customLevel.closest(".form-group");
      f.level.addEventListener("change", () => { row.hidden = f.level.value !== "custom"; if (!row.hidden) f.customLevel.focus(); });
    }, buttons: {
      save: {icon: '<i class="fas fa-save"></i>', label: "Save", callback: async html => {
        const f = (html[0] ?? html).querySelector("form").elements;
        await changeDistrict(k, Object.fromEntries(["name", "color", "desc", "manager", "security", "gangs", "danger"].map(n => [n, f[n].value.trim()])));
        await changeLevel(k, {level: f.level.value, custom: f.customLevel.value, hardened: f.hardened.checked});
      }},
      cancel: {icon: '<i class="fas fa-times"></i>', label: "Cancel"},
    }}, {width: 460}).render(true);
  }
  async clearDistrict(k) {
    const d = DISTRICTS[k]; if (!isGM() || !d) return;
    const ok = await Dialog.confirm({title: "Delete district texts", content: `<p>Delete name and texts of the district <b>${esc(k)} ${esc(d.name)}</b>? Its zone, colour, places and links stay.</p>`, defaultYes: false});
    if (ok) await clearDistrict(k);
  }

  // ---------- Show to Players ----------
  /** open: true – "Show to Players" opens the map for everybody; false – only maps that are already open follow */
  showToPlayers({open = true, keep = false} = {}) {
    if (!isGM()) return;
    if (!this.usable) return this.minimized ? this.maximize().then(() => this.usable && this.showToPlayers({open, keep})) : undefined;   // a minimized map has no view to share
    const payload = {action: open ? "show" : "sync", view: this.sharedView(), nav: this.nav, keep, showAll: this.showAll, transit: this.showTransit ? {off: [...this.transitOff]} : null, areas: this.showAreas,
      route: this.routeData()};
    game.socket.emit(`module.${MOD}`, payload);
    if (open) notify("NC Navigator opened for all players.");
  }
  /** GM: close the map of all players (the GM's own stays open) */
  closeForPlayers() {
    if (!isGM()) return;
    game.socket.emit(`module.${MOD}`, {action: "close"});
    notify("NC Navigator closed for all players.");
  }
  /** everybody: show my route to all others (they get the map opened on it) */
  shareRoute() {
    const route = this.routeData();
    if (!route || (!route.points && !route.byRail)) return;
    game.socket.emit(`module.${MOD}`, {action: "route", by: game.user.name, route});
    notify("Route shown to all players.");
  }
  /** a route shared by somebody: show it and zoom to it */
  receiveRoute(data) {
    if (!this.usable) { this.pendingRoute = data; return; }
    this.route = data.route;
    this.drawRoute();
    const rv = this.railView, pts = rv ? [...rv.points, ...(rv.walks ?? []).flatMap(w => w?.points ?? [])] : data.route.points, xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), r = this.el.vp.getBoundingClientRect();
    const s = Math.min(2.5, Math.max(this.fitScale(), Math.min(r.width / ((x1 - x0) * IMG.w * 1.3 || 1), r.height / ((y1 - y0) * IMG.h * 1.3 || 1))));
    this.centerOn((x0 + x1) / 2, (y0 + y1) / 2, s);
    notify(`${data.by ?? "Someone"} shows a route: ${data.route.from?.label ?? "?"} → ${data.route.to?.label ?? "?"}`);
  }
  /** apply a view / selection / route sent by the GM */
  async receive(data) {
    if (!this.usable) { this.pending = data; this.pendingRoute = null; return; }
    if (Array.isArray(data.nav) && data.nav.length) this.nav = data.nav.filter(n => n.type !== "place" || placeById(n.id));
    if (!this.nav.length) this.nav = [{type: "home"}];
    // a Reset of the GM leaves Districts and NCART alone when the GM or this user wants to keep them
    if (data.action !== "sync" || !(data.keep || game.settings.get(MOD, "keepShown"))) {
      this.showAll = !!data.showAll;
      this.showTransit = !!data.transit; this.transitOff = new Set(Array.isArray(data.transit?.off) ? data.transit.off : []);
      if (data.action === "sync") this.saveShown();
    }
    if (data.action === "show" && typeof data.areas === "boolean") this.showAreas = data.areas;
    this.route = data.route ?? null;
    this.query = ""; this.el.q.value = "";
    if (data.view) { const s = this.fitScale() * (data.view.z || 1); this.centerOn(data.view.x, data.view.y, s); }
    this.drawAll();
  }
}

// ------------------------------------------------------------------ open / hooks
function openMap(data = null) {
  let app = NavigatorMap.instance;
  if (!app) {
    app = NavigatorMap.instance = new NavigatorMap();
    const made = app;
    NavigatorMap.closing.then(() => made.render({force: true})).catch(e => {
      if (NavigatorMap.instance === made) NavigatorMap.instance = null;
      console.error(MOD, e); notify("The NC Navigator could not be opened – see the console (F12).", "error");
    });
  } else if (app.rendered) {
    if (app.minimized) app.maximize();
    app.bringToFront();
  }
  if (data) app.receive(data);
  return app;
}
/** GM: the module settings, opened on this module */
/** section: opens this section of the settings and shows it */
async function openSettings(section = "") {
  const sheet = game.settings.sheet;
  await sheet.render({force: true});
  try { sheet.changeTab(MOD, "categories"); } catch { /* the settings are open, just on another tab */ }
  const box = section && sheet.element?.querySelector(`.nca-set-group[data-group="${section}"]`);
  if (box) { box.open = true; box.scrollIntoView({block: "nearest"}); }
}
function refreshMap() {
  const app = NavigatorMap.instance;
  if (app?.el && app.view) { app.cleanNav(); app.updateRail(); app.drawAll(); }
}
/** Display → icon size, at every zoom; on top of it the icons get a little smaller with the map (px: long side of the map on the screen) */
const ICON_SIZES = {L: 1.35, M: 1, S: 0.8, XS: 0.64, XXS: 0.5, XXXS: 0.36};
function iconFactor(px) {
  let size = "M"; try { size = game.settings.get(MOD, "iconSize"); } catch { /* not registered */ }
  return Math.min(1, Math.max(0.3, (px / 2400) ** 0.3)) * (ICON_SIZES[size] ?? 1);
}
/** how strongly the district zones are filled and how strongly hovering shows – settings of every user (in %) */
function applyZones(root = NavigatorMap.instance?.el?.root) {
  const pc = (key, max) => { let v = 100; try { v = Number(game.settings.get(MOD, key)); } catch { /* not registered */ } return String(Math.max(0, Math.min(max, Number.isFinite(v) ? v : 100)) / 100); };
  root?.style.setProperty("--zf", pc("zoneStrength", 200));
  root?.style.setProperty("--hf", pc("hoverStrength", 300));
  root?.style.setProperty("--af", pc("areaStrength", 200));
  root?.style.setProperty("--lo", pc("lineOpacity", 100));
}
/** GM: the colours of all districts in one list (module settings) */
function editDistrictColors() {
  if (!isGM()) return;
  if (!hasDistricts()) return notify("There are no districts yet – load a map or a POI file first.", "warn");
  const rows = Object.entries(DISTRICTS).map(([k, d]) => `<div class="nca-colrow"><span class="nca-code" style="background:${esc(d.color)};color:#000">${esc(k)}</span>
    <span class="nca-colname">${esc(d.name || `District ${k}`)}</span>${colorField(k, d.color, ` data-orig="${esc(moduleColor(k))}"`)}
    <button type="button" class="nca-colreset" data-colreset="${esc(k)}" title="Back to the colour of the module"${moduleColor(k) ? "" : " disabled"}><i class="fas fa-rotate-left"></i></button></div>`).join("");
  new Dialog({title: "District colours", content: `<form class="nca-colors"><p class="notes">The colour of every district: zone, letter, tab and marks. Everybody sees it, and Save POIs keeps it.</p>${rows}</form>`, default: "save",
    render: html => {
      const root = html[0] ?? html;
      hexFields(html);
      const paint = i => { i.closest(".nca-colrow").querySelector(".nca-code").style.background = i.value; };
      root.querySelectorAll("input[type=color]").forEach(i => i.addEventListener("input", () => paint(i)));
      root.addEventListener("click", ev => {
        const b = ev.target.closest("[data-colreset]"), all = ev.target.closest("[data-colresetall]");
        for (const i of root.querySelectorAll("input[type=color]")) if ((all || i.name === b?.dataset.colreset) && i.dataset.orig) { i.value = i.dataset.orig; i.dispatchEvent(new Event("input")); }
      });
    },
    buttons: {
      save: {icon: '<i class="fas fa-save"></i>', label: "Save", callback: async html => {
        const colors = Object.fromEntries([...(html[0] ?? html).querySelectorAll("input[type=color]")].map(i => [i.name, i.value.toLowerCase()]).filter(([k, c]) => DISTRICTS[k]?.color.toLowerCase() !== c));
        if (Object.keys(colors).length) await changeDistrictColors(colors);
      }},
      reset: {icon: '<i class="fas fa-rotate-left"></i>', label: "All back to module colours", callback: async () => {
        await changeDistrictColors(Object.fromEntries(Object.keys(DISTRICTS).map(k => [k, moduleColor(k)]).filter(([, c]) => c)));
      }},
      cancel: {icon: '<i class="fas fa-times"></i>', label: "Cancel"},
    }}, {width: 440, classes: ["dialog", "nca-colors-dialog"]}).render(true);
}
/** GM: all tags in one list: create, colour and delete them (module settings) */
function editTags() {
  if (!isGM() || isOpen("tags")) return;
  const row = (label, count, color, from = "") => `<div class="nca-colrow" data-tag="${esc(label)}" data-from="${esc(from)}" data-count="${count}"><input type="text" class="nca-chip nca-tag has-color" data-tagname maxlength="30" value="${esc(label)}" style="${tagVars(color)}" title="Click to rename; the new name counts for all its places"><small>${placeCount(count)}</small>${colorField("tagcolor", color)}
    <button type="button" class="nca-colreset" data-colreset title="New random colour, or the fixed one chosen above"><i class="fas fa-rotate-left"></i></button><button type="button" class="nca-colreset nca-danger-btn" data-dropt title="Delete this tag, also from its places"><i class="fas fa-trash"></i></button></div>`;
  const gone = new Map(), fixed = game.settings.get(MOD, "tagReset");   // gone: deleted in this window, key → number of places
  const dialog = new Dialog({title: "Tags", content: `<form class="nca-colors"><p class="notes">Create tags for your places, rename them by a click on the name, and give them colours. Everybody sees them; Save POIs and Backup keep them.</p>
    <div class="nca-newtag"><input type="text" data-newtag maxlength="200" placeholder="New tag" title="Several at once: separated by commas"><button type="button" data-addtag><i class="fas fa-plus"></i> Add tag</button></div>
    <div class="nca-tagreset"><span><i class="fas fa-rotate-left"></i> sets</span><select name="resetmode"><option value="">a random colour</option><option value="fix"${fixed ? " selected" : ""}>a fixed colour</option></select><span class="nca-resetcolor"${fixed ? "" : " hidden"}>${colorField("resetcolor", fixed || TAG_COLOR)}</span></div>
    <div class="nca-tagrows">${knownTags().map(([k, v]) => row(v.label, v.count, TAG_COLORS.get(k) ?? TAG_COLOR, k)).join("")}</div></form>`, default: "save",
    render: html => {
      const root = html[0] ?? html, rows = root.querySelector(".nca-tagrows"), field = root.querySelector("[data-newtag]");
      const wire = e => { hexFields(e); e.querySelector("input[type=color]").addEventListener("input", ev => { e.querySelector(".nca-tag").style.cssText = tagVars(ev.target.value); });
        const name = e.querySelector("[data-tagname]"); name.addEventListener("change", () => takeName(e));
        name.addEventListener("keydown", ev => { if (ev.key === "Enter") { ev.preventDefault(); ev.stopPropagation(); name.blur(); takeName(e); } }); };
      const takeName = e => { const i = e.querySelector("[data-tagname]"); if (i.value !== e.dataset.tag) i.value = e.dataset.tag = newTagName(i.value, e.dataset.tag, [...rows.children].filter(o => o !== e).map(o => o.dataset.tag)); };
      root.querySelector("form").takeNames = () => [...rows.children].forEach(takeName);
      const mode = root.querySelector("[name=resetmode]"), reset = root.querySelector(".nca-resetcolor"), used = () => [...rows.querySelectorAll("input[type=color]")].map(i => i.value);
      [...rows.children].forEach(wire); hexFields(reset);
      mode.addEventListener("change", () => { reset.hidden = !mode.value; });
      root.addNew = () => {
        for (const label of cleanTags(field.value)) {
          const k = tagKey(label), there = [...rows.children].find(e => tagKey(e.dataset.tag) === k);
          if (there) { there.scrollIntoView({block: "nearest"}); continue; }
          rows.insertAdjacentHTML("afterbegin", row(label, 0, freeColor(used()))); wire(rows.firstElementChild);
        }
        field.value = ""; if (dialog.rendered) dialog.setPosition({top: dialog.position.top, height: "auto"});
      };
      root.querySelector("form").addNew = root.addNew;
      field.addEventListener("keydown", ev => { if (ev.key !== "Enter") return; ev.preventDefault(); ev.stopPropagation(); root.addNew(); });   // Enter adds and does not save
      root.addEventListener("click", ev => {
        if (ev.target.closest("[data-addtag]")) { root.addNew(); return field.focus(); }
        const e = ev.target.closest(".nca-colrow"); if (!e) return;
        if (ev.target.closest("[data-dropt]")) { if (e.dataset.from) gone.set(e.dataset.from, {label: e.dataset.tag, n: Number(e.dataset.count)}); return e.remove(); }
        if (ev.target.closest("[data-colreset]")) { const i = e.querySelector("input[type=color]"); i.value = mode.value ? reset.querySelector("input[type=color]").value : freeColor(used()); i.dispatchEvent(new Event("input")); }
      });
    },
    buttons: {
      save: {icon: '<i class="fas fa-save"></i>', label: "Save", callback: async html => {
        const form = (html[0] ?? html).querySelector("form"); form.takeNames(); form.addNew();
        const tags = [...form.querySelectorAll(".nca-colrow")].map(e => ({from: e.dataset.from || null, label: e.dataset.tag, color: e.querySelector("input[type=color]").value})), now = new Set(tags.filter(t => !t.from).map(t => tagKey(t.label)));   // deleted and created again: the places keep it
        let drop = [...gone].filter(([k]) => !now.has(k)); const used = drop.filter(([, t]) => t.n);
        if (used.length && !await Dialog.confirm({title: "Delete tags", content: `<p>Delete ${used.map(([, t]) => `<b>${esc(t.label)}</b> (${t.n} place${t.n === 1 ? "" : "s"})`).join(", ")}? The places stay, only without ${used.length === 1 ? "this tag" : "these tags"}.</p>`, defaultYes: false})) drop = drop.filter(([, t]) => !t.n);
        await saveTags(tags, drop.map(([k]) => k));
        const back = form.resetmode.value ? form.querySelector(".nca-resetcolor input[type=color]").value : ""; if (back !== fixed) await game.settings.set(MOD, "tagReset", back);
      }},
      cancel: {icon: '<i class="fas fa-times"></i>', label: "Cancel"},
    }}, {width: 480, classes: ["dialog", "nca-colors-dialog"]});
  dialog.render(true); openDialogs.set("tags", dialog);
}
/** a field for the own time of a line; empty: the module setting (shown in grey) counts */
const RAIL_KEYS = {kmh: "railKmh", stop: "railStop", change: "railChange"};
const timeField = (l, k, name = k) => `<input type="number" name="${esc(name)}" value="${l[k] ?? ""}" min="${TIMES[k][0]}" max="${TIMES[k][1]}" step="${k === "kmh" ? 1 : 0.5}" placeholder="${esc(game.settings.get(MOD, RAIL_KEYS[k]))}">`;
/** what was typed, inside the limits; null: empty */
const timeValue = (input, k) => { const v = input.value.trim() === "" ? NaN : Number(input.value); return Number.isFinite(v) ? Math.min(TIMES[k][1], Math.max(TIMES[k][0], v)) : null; };
/** GM: speed, stop and change of all lines in one list (module settings) */
function editLineTimes() {
  if (!isGM()) return;
  if (!TRANSIT.length) return notify("There are no transit lines yet – load an SVG file first.", "warn");
  const keys = Object.keys(TIMES);
  const rows = TRANSIT.map(l => `<div class="nca-timerow" data-line="${l.id}"><span class="nca-swatch" style="background:${lineColor(l)}"></span><span class="nca-colname" title="${esc(l.name)}">${esc(l.name)}${l.ride ? "" : " <small>(no passengers)</small>"}</span>
    ${keys.map(k => timeField(l, k)).join("")}</div>`).join("");
  new Dialog({title: "Times per line", content: `<form class="nca-colors nca-times"><p class="notes">For the routes by train. An empty field follows the module setting, shown in grey. The change time counts for the line you change to.</p>
    <div class="nca-timerow is-head"><span></span><span class="nca-colname">Line</span><b>km/h</b><b>Stop (min)</b><b>Change (min)</b></div>${rows}</form>`, default: "save",
    buttons: {
      save: {icon: '<i class="fas fa-save"></i>', label: "Save", callback: async html => {
        const root = html[0] ?? html;
        await changeTimes(Object.fromEntries([...root.querySelectorAll("[data-line]")].map(row => [row.dataset.line, Object.fromEntries(keys.map(k => [k, timeValue(row.querySelector(`[name=${k}]`), k)]))])));
      }},
      reset: {icon: '<i class="fas fa-rotate-left"></i>', label: "Clear all", callback: () => changeTimes(Object.fromEntries(TRANSIT.map(l => [l.id, {}])))},
      cancel: {icon: '<i class="fas fa-times"></i>', label: "Cancel"},
    }}, {width: 620, classes: ["dialog", "nca-colors-dialog"]}).render(true);
}
/** the module settings in sections that open and close (as in Combat HUD dX): Foundry lists all rows one below the other.
 *  The finished rows move into <details> of the same form, so saving works as before. Foundry's search looks at every
 *  ".form-group": the section's title goes along in a hidden [data-searchable], and sections with hits open while searching. */
const SETTING_GROUPS = [
  {id: "map", title: "Map", icon: "fa-map", about: "Map image, street map, scale", keys: ["mapImage", "streetMask", "mapWidthKm"]},
  {id: "display", title: "Display", icon: "fa-palette", about: "Reset, zones, icons, colours", keys: ["keepShown", "zoneStrength", "hoverStrength", "areaStrength", "iconSize", "districtColors", "tagColors", "blinkDelay"]},
  {id: "lines", title: "Transit lines (NCART)", icon: "fa-train-subway", about: "Opacity, width, hit area", keys: ["lineOpacity", "lineWidth", "lineHit"]},
  {id: "trains", title: "Travel times", icon: "fa-clock", about: "Trains: speed, stops, changes", keys: ["railKmh", "railStop", "railChange", "lineTimes"]},
  {id: "files", title: "Files & Backup", icon: "fa-box-archive", about: "Save, load, back up, remove", keys: ["saveBackup", "savePois", "saveMap", "saveStreetMap", "saveTransit", "removeMap", "removePois"]},
];
/** two buttons in one row: the button of the second menu moves next to the first one */
const SETTING_PAIRS = {saveBackup: "loadBackup", savePois: "loadPois", saveMap: "loadMap", saveStreetMap: "loadStreetMap", saveTransit: "loadTransit"};
function arrangeSettings(root) {
  const section = root?.querySelector?.(`section[data-category="${MOD}"]`) ?? root;
  if (!section || section.querySelector(".nca-set-group")) return;
  const rows = new Map(), prefix = `${MOD}.`;
  for (const c of section.querySelectorAll(`[name^="${prefix}"], button[data-key^="${prefix}"]`)) {
    const key = (c.getAttribute("name") ?? c.dataset.key).slice(prefix.length), row = c.closest(".form-group");
    if (row && !rows.has(key)) rows.set(key, row);
  }
  if (!rows.size) return;
  for (const [a, b] of Object.entries(SETTING_PAIRS)) {
    const one = rows.get(a)?.querySelector("button[data-key]"), two = rows.get(b)?.querySelector("button[data-key]"); if (!one || !two) continue;
    one.after(two); rows.get(a).classList.add("nca-set-pair"); rows.get(b).remove(); rows.delete(b);
  }
  let opened; try { opened = new Set(game.settings.get(MOD, "settingsOpen")); } catch { opened = new Set(); }
  const query = () => !!root.querySelector?.("input[type=search]")?.value.trim();
  const left = new Set(rows.keys()), groups = [];
  const add = (g, keys) => {
    const own = keys.filter(k => rows.has(k)); if (!own.length) return;
    const box = document.createElement("details"); box.className = "nca-set-group"; box.dataset.group = g.id; box.open = opened.has(g.id);
    const head = document.createElement("summary");
    head.innerHTML = `<i class="fa-solid ${g.icon} nca-set-icon" aria-hidden="true"></i><strong>${esc(g.title)}</strong><small>${esc(g.about)}</small><i class="fa-solid fa-chevron-down nca-set-arrow" aria-hidden="true"></i>`;
    head.addEventListener("click", () => {   // the state is still the old one; what the search opened is not remembered
      if (query()) return;
      opened[box.open ? "delete" : "add"](g.id);
      game.settings.set(MOD, "settingsOpen", [...opened]).catch(() => {});
    });
    box.append(head);
    for (const k of own) {
      left.delete(k);
      const row = rows.get(k), find = document.createElement("span");
      find.dataset.searchable = ""; find.hidden = true; find.textContent = `${g.title} ${row.querySelector(":scope > label")?.textContent.trim() ?? ""} ${[...row.querySelectorAll("button[data-key]")].map(b => b.textContent.trim()).join(" ")}`;
      row.append(find); box.append(row);
    }
    groups.push({box, id: g.id, rows: own.map(k => rows.get(k))});
  };
  const anchor = document.createComment("nca");
  rows.values().next().value.before(anchor);
  for (const g of SETTING_GROUPS) add(g, g.keys);
  add({id: "other", title: "Other", icon: "fa-gear", about: ""}, [...left]);
  anchor.replaceWith(...groups.map(g => g.box));
  const search = () => {
    for (const {box, id, rows: own} of groups) {
      const hits = own.some(row => !row.hidden);
      box.hidden = !hits; box.open = query() ? hits : opened.has(id);
    }
  };
  const watch = new MutationObserver(search);
  for (const row of rows.values()) watch.observe(row, {attributes: true, attributeFilter: ["hidden"]});
  if (query()) search();
}
Hooks.on("renderSettingsConfig", (_app, html) => {
  try { arrangeSettings(html instanceof HTMLElement ? html : html?.[0]); } catch (err) { console.error("NC Navigator | settings", err); }
});
/** the settings are open while a file is loaded: their fields take the new values, otherwise "Save Changes" would bring the old ones back */
function followSetting(doc) {
  const key = String(doc?.key ?? ""); if (!key.startsWith(`${MOD}.`)) return;
  const field = game.settings.sheet?.element?.querySelector?.(`[name="${key}"]`); if (!field) return;
  const v = game.settings.get(MOD, key.slice(MOD.length + 1));
  if (field.type === "checkbox") field.checked = v; else field.value = v;
}
Hooks.on("createSetting", followSetting);
Hooks.on("updateSetting", followSetting);
/** a description: line breaks stay; lines "Label: text" at its end (from the second line on) become rows as on the district card */
function descHTML(text, empty = "") {
  const lines = String(text ?? "").trim().split(/\r?\n/), facts = [];
  while (lines.length > 1) {
    const m = /^\s*(\p{Lu}[^:.!?]{0,23}):\s+(\S.*)$/u.exec(lines.at(-1)); if (!m) break;
    facts.unshift([m[1].trim(), m[2].trim()]); lines.pop();
  }
  return `<p class="nca-desc">${esc(lines.join("\n").trim() || empty)}</p>${facts.length ? `<dl class="nca-facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` : ""}`;
}
/** the security level of a district as the GM set it under "Edit", e.g. "Heavy (hardened)" – "" without one */
const levelText = k => { const t = cleanLevels(game.settings.get(MOD, "travel")), l = t.levels[k]; return l ? `${l === "custom" ? t.custom[k] ?? LEVEL_NAMES[l] : LEVEL_NAMES[l]}${t.hardened[k] ? " (hardened)" : ""}` : ""; };
const factsHTML = (d, k) => {
  const level = levelText(k), texts = d.manager || d.security || d.gangs;
  const row = (name, v) => `<dt>${name}</dt><dd>${esc(v || "—")}</dd>`;
  return texts || level ? `<dl class="nca-facts">${texts ? row("City Manager", d.manager) + row("Security", d.security) : ""}${level ? row("Security level", level) : ""}${texts ? row("Gangs", d.gangs) : ""}</dl>` : "";
};
/** the picture of a place, and enlarged in a window of its own */
const pictureHTML = x => x.pic ? `<button type="button" class="nca-pic" data-pic title="Enlarge the picture"><img src="${esc(x.pic)}" alt="${esc(x.name)}" draggable="false"></button>` : "";
const showPicture = x => { if (x?.pic) new foundry.applications.apps.ImagePopout({src: x.pic, window: {title: x.name}}).render({force: true}); };
function refreshMarks() {
  const app = NavigatorMap.instance;
  if (!app?.el || !app.view) return;
  app.drawDistricts(); app.drawTransit(); app.drawMarkers();
  // remote blinks on things that are gone (a removed marker) end as well
  for (const [uid, {key}] of [...(app.blinks ?? [])]) if (uid !== game.user.id && key?.kind === "point" && !findPoint(key.uid, key.id)) app.setBlink(uid, null);
  app.drawPlaces();
  app.reHover(); requestAnimationFrame(() => app.reHover());   // mouse still on what was just (un)marked – after the redraw as well
  const t = app.cur.type, typing = app.el.root.ownerDocument.activeElement?.name === "pname";
  if (t !== "cat" && !app.query && !typing) {   // the open card follows the marks (Mark / Unmark Location button)
    const sc = app.el.panel.scrollTop; app.drawPanel(); app.el.panel.scrollTop = sc;
  }
}

Hooks.once("init", () => {
  game.settings.register(MOD, "custom", {scope: "world", config: false, type: Object, default: {places: [], edits: {}}, onChange: refreshMap});
  game.settings.register(MOD, "data", {scope: "world", config: false, type: Object, default: {}, onChange: () => { readData(); NavigatorMap.instance?.dataChanged(); }});
  game.settings.register(MOD, "transit", {scope: "world", config: false, type: Object, default: {}, onChange: () => { const before = TRANSIT.map(l => l.shapes.length + l.id).join(); readTransit(); NavigatorMap.instance?.transitChanged(before !== TRANSIT.map(l => l.shapes.length + l.id).join()); }});
  game.settings.register(MOD, "tagReset", {scope: "world", config: false, type: String, default: ""});   // what the reset button of a tag sets: a colour, "" = a random one
  game.settings.register(MOD, "tagStyles", {scope: "world", config: false, type: Object, default: {}, onChange: () => { readTagColors(); refreshMap(); }});
  game.settings.register(MOD, "areas", {scope: "world", config: false, type: Object, default: {}, onChange: () => { readAreas(); refreshMap(); }});
  game.settings.register(MOD, "scenes", {scope: "world", config: false, type: Object, default: {}, onChange: refreshMap});
  game.settings.register(MOD, "journals", {scope: "world", config: false, type: Object, default: {}, onChange: refreshMap});
  game.settings.register(MOD, "mapImage", {
    name: "Map image", hint: "The map of the free Night City Atlas DLC, in any resolution. Another map must show the same section.",
    scope: "world", config: true, type: String, default: "", filePicker: "image",
    onChange: () => NavigatorMap.instance?.setMapImage(),
  });
  game.settings.register(MOD, "streetMask", {
    name: "Street map", hint: "Same section as the map: white = street, grey = land, black = water. Routes follow it; the map becomes active with both images.",
    scope: "world", config: true, type: String, default: "", filePicker: "image",
    onChange: () => { router.close(); router = new Router(); NavigatorMap.instance?.setMapImage(); },
  });
  game.settings.register(MOD, "editOpen", {scope: "client", config: false, type: Object, default: {}});
  game.settings.register(MOD, "settingsOpen", {scope: "client", config: false, type: Array, default: []});
  game.settings.register(MOD, "shown", {scope: "client", config: false, type: Object, default: {}});
  game.settings.register(MOD, "keepShown", {
    name: "Reset keeps Districts and NCART", hint: "On: Reset and Reset All leave the Districts and NCART buttons as they are. You can still switch both on and off at any time. Only for you.",
    scope: "client", config: true, type: Boolean, default: false,
  });
  game.settings.register(MOD, "zoneStrength", {
    name: "District zone strength (%)", hint: "How strongly marked and opened zones are filled on your screen, and all with the Districts button. 0 = outlines only, 100 = normal. Only for you.",
    scope: "client", config: true, type: Number, default: 100, range: {min: 0, max: 200, step: 10}, onChange: () => applyZones(),
  });
  game.settings.register(MOD, "hoverStrength", {
    name: "Hover strength (%)", hint: "How strongly a zone is filled (its outline stays the same) and a transit line glows under the mouse on your screen. 0 = not at all, 100 = normal. Only for you.",
    scope: "client", config: true, type: Number, default: 100, range: {min: 0, max: 300, step: 10}, onChange: () => applyZones(),
  });
  game.settings.register(MOD, "areaStrength", {
    name: "Territory strength (%)", hint: "How strongly the territories cover the map on your screen, on top of their own opacity. 100 = as the GM set them. Only for you.",
    scope: "client", config: true, type: Number, default: 100, range: {min: 0, max: 200, step: 10}, onChange: () => applyZones(),
  });
  game.settings.register(MOD, "lineOpacity", {
    name: "Transit line opacity (%)", hint: "How strongly the transit lines cover the map on your screen. 100 = solid. Only for you.",
    scope: "client", config: true, type: Number, default: 100, range: {min: 10, max: 100, step: 5}, onChange: () => applyZones(),
  });
  game.settings.register(MOD, "lineWidth", {
    name: "Transit line width (%)", hint: "How wide the transit lines are on your screen. 100 = as drawn. Only for you.",
    scope: "client", config: true, type: Number, default: 100, range: {min: 30, max: 200, step: 10}, onChange: () => { const app = NavigatorMap.instance; if (app?.el && app.view) app.drawTransit(); },
  });
  game.settings.register(MOD, "lineHit", {
    name: "Transit line hit area", hint: "How close the mouse has to be before a line appears or can be clicked. Only for you.",
    scope: "client", config: true, type: String, default: "2", choices: {1: "1 – Small: only the middle of the line", 2: "2 – Normal: the coloured part", 3: "3 – Large: the whole line and one pixel more"},
  });
  game.settings.register(MOD, "iconSize", {
    name: "Icon size", hint: "How large pins, stations and markers are on the map. Only for you.",
    scope: "client", config: true, type: String, default: "M", choices: {L: "L", M: "M (Default)", S: "S", XS: "XS", XXS: "XXS", XXXS: "XXXS (Tiny)"},
    onChange: () => { const app = NavigatorMap.instance; if (app?.el && app.view) app.applyView(); },
  });
  game.settings.register(MOD, "blinkDelay", {
    name: "Blink delay (s)", hint: "How long the mouse rests on something marked before it blinks for everybody. 0 = at once.",
    scope: "world", config: true, type: Number, default: 0.4, range: {min: 0, max: 2, step: 0.2},
  });
  game.settings.register(MOD, "mapWidthKm", {
    name: "Map width (km)", hint: "How wide the map is in reality, for distances and travel times.",
    scope: "world", config: true, type: Number, default: 10, range: {min: 2, max: 60, step: 0.5}, onChange: refreshMap,
  });
  game.settings.register(MOD, "travel", {   // the security levels of the districts
    scope: "world", config: false, type: Object, default: {}, onChange: refreshMap});
  const rail = (key, name, hint, def, range) => game.settings.register(MOD, key, {name, hint, scope: "world", config: true, type: Number, default: def, range, onChange: refreshMap});
  rail("railKmh", "Train speed (km/h)", "Average speed between two stations, for all lines without a speed of their own.", 60, {min: 10, max: 400, step: 5});
  rail("railStop", "Train stop (min)", "Waiting time at every station on the way.", 1, {min: 0, max: 10, step: 0.5});
  rail("railChange", "Change of trains (min)", "Time to change to another line.", 4, {min: 0, max: 30, step: 1});
  // buttons in the module settings: the "window" of such a menu only starts the action (which asks first)
  const menu = run => class extends foundry.appv1.api.FormApplication { render() { run(); return this; } async _updateObject() {} };
  game.settings.registerMenu(MOD, "districtColors", {name: "District colours", label: "Edit colours", icon: "fas fa-palette", restricted: true, type: menu(editDistrictColors),
    hint: "The colours of all districts in one list."});
  game.settings.registerMenu(MOD, "tagColors", {name: "Tags", label: "Edit tags", icon: "fas fa-tags", restricted: true, type: menu(editTags),
    hint: "Create tags for your places, rename or delete them, and give each a colour."});
  game.settings.registerMenu(MOD, "lineTimes", {name: "Times per line", label: "Edit times", icon: "fas fa-clock", restricted: true, type: menu(editLineTimes),
    hint: "Speed, stop and change of trains for every line. Empty fields follow the three settings above."});
  const fileMenu = (key, name, label, hint, run) => game.settings.registerMenu(MOD, key, {name, label, hint, icon: `fas fa-${key.startsWith("save") ? "download" : "upload"}`, restricted: true, type: menu(run)});
  const both = (key, name, label, hint, save, load) => { fileMenu(`save${key}`, name, label ?? `Save ${name}`, hint, save); fileMenu(`load${key}`, `Load ${name}`, `Load ${name}`, hint, load); };   // one row, see SETTING_PAIRS
  both("Backup", "Backup", "Backup NC Navigator", "Everything of this world in one file: places, districts, transit lines, map image, street map, own icons and pictures, world settings. Loading replaces everything; asks twice, can back up first. Marks and markers of the players are not included.", saveBackup, () => loadBackup());
  both("Pois", "POIs", null, "Places and districts with your texts, transit lines, journal and battlemap links – without the images. Loading can add to what you have or replace it.", savePois, () => loadPois());
  both("Map", "Map", null, "The map image as an image file.", saveMap, () => loadMap());
  both("StreetMap", "Street Map", null, "The street map for the routes as an image file.", saveStreetMap, () => loadStreetMap());
  both("Transit", "Transit Lines", null, "NCART and other lines as an SVG file: every layer is a line, circles become stations. Names and texts stay with the same layer name.", saveTransit, () => loadTransit(null, mapRatio(), districtAt));
  game.settings.registerMenu(MOD, "removeMap", {name: "Remove current map", label: "Remove map", icon: "fas fa-trash", restricted: true, type: menu(removeMap),
    hint: "Map image and street map leave this world; places, districts and lines stay. Asks first, can save first."});
  game.settings.registerMenu(MOD, "removePois", {name: "Delete all POIs", label: "Delete POIs", icon: "fas fa-trash", restricted: true, type: menu(removePois),
    hint: "All places with texts and links, on request the district texts too; zones, map and lines stay. Asks twice, can save first."});
  game.keybindings.register(MOD, "open", {name: "Open NC Navigator", editable: [], onDown: () => { openMap(); return true; }});
});
Hooks.once("ready", () => {
  readData(); readTransit(); readAreas(); readTagColors();
  game.socket.on(`module.${MOD}`, data => {
    if (data?.action === "show" && !isGM()) openMap(data);
    if (data?.action === "close" && !isGM()) NavigatorMap.instance?.close();
    if (data?.action === "sync" && !isGM()) NavigatorMap.instance?.receive(data);   // Reset: only open maps follow
    if (data?.action === "route" && (data.route?.points || data.route?.rail)) openMap().receiveRoute(data);   // a route shared by any user (GM included)
    // a player asks to remove marks of other users: only the active GM does it (once)
    if (data?.action === "unmark" && ["district", "pmark", "lmark", "place", "dpin"].includes(data.kind) && isGM() && (game.users.activeGM ?? game.users.find(u => u.isGM && u.active))?.id === game.user.id) unmarkAll(data.kind, data.id);
    if (data?.action === "blink" && data.uid) NavigatorMap.instance?.setBlink(data.uid, data.key ?? null);   // only if the map is open
    if (data?.action === "ping" && Number.isFinite(data.x) && Number.isFinite(data.y)) { const app = NavigatorMap.instance; if (app?.el && app.view) app.ping(data); }
  });
  globalThis.NCNavigator = {open: openMap, version: VERSION, savePois, loadPois, removePois, saveMap, loadMap, saveStreetMap, loadStreetMap, removeMap, saveBackup, loadBackup,
    saveTransit, loadTransit: file => loadTransit(file ?? null, mapRatio(), districtAt)};
});
Hooks.on("updateUser", (user, change) => {
  const flags = change.flags?.[MOD];
  if (flags && Object.keys(flags).every(k => k === "favs" || k === "-=favs")) {   // favourites only change the lists of their user
    const app = user.id === game.user.id ? NavigatorMap.instance : null; if (!app?.el || !app.view) return;
    const top = app.el.panel.scrollTop; app.drawPanel(); app.el.panel.scrollTop = top; return;
  }
  if (foundry.utils.hasProperty(change, `flags.${MOD}`) || foundry.utils.hasProperty(change, `flags.-=${MOD}`)) refreshMarks();
});
// the PopOut module moves the window into its own document: Escape has to work there as well
Hooks.on("PopOut:popout", (app, popout) => { if (app === NavigatorMap.instance) app.watchEscape(popout.document); });
// the button in the Token Controls (left toolbar)
Hooks.on("getSceneControlButtons", controls => {
  const tools = controls.tokens?.tools;
  if (tools) tools[MOD] = {name: MOD, title: "NC Navigator", icon: "fas fa-map-location-dot", button: true, visible: true,
    order: Object.keys(tools).length, onChange: () => openMap()};
});
