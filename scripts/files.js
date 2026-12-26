// NC Navigator – Save / Load POIs (places, districts and transit lines, one .json file), Save / Load Map and Street Map (image files), Backup (everything in one .json file).
// Loaded files may come from other people: everything is checked and cleaned before it is stored.
import {CATEGORIES as DEFAULT_CATEGORIES, DISTRICTS as DEFAULT_DISTRICTS, DISTRICT_PATHS as DEFAULT_PATHS} from "./data.js";
import {Dialog} from "./dialog.js";
import {cleanTransit, mergeTransit} from "./transit.js";

const MOD = "nc-navigator";
const DIR = "nc-navigator";                 // folder in Foundry's Data for loaded map images – survives module updates
const POIS = `${MOD}.pois`, MAP = `${MOD}.map`, BACKUP = `${MOD}.backup`, FORMAT = 1;
const IMAGE_TYPES = {webp: "image/webp", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", avif: "image/avif", gif: "image/gif", svg: "image/svg+xml"};
const picker = () => foundry.applications.apps.FilePicker.implementation;
const download = (data, name) => foundry.utils.saveDataToFile(JSON.stringify(data), "application/json", name);

// ------------------------------------------------------------------ checking
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const str = v => typeof v === "string" ? v : "";
const KEY = /^[A-Za-z0-9_-]{1,32}$/, ICON = /^[a-z0-9-]{1,40}$/, COLOR = /^#[0-9a-f]{3,8}$/i, PATH = /^[MLHVCSQTZ\d\s,.+-]+$/i;
/** the path of an own image: a file in Foundry or a web address */
export const imagePath = v => typeof v === "string" && v.length <= 500 && !/^\s*(javascript|data|blob|file):|["<>]/i.test(v) ? v.trim() : "";
const pos = v => typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null;
const entries = (v, fn) => Object.fromEntries(Object.entries(isObj(v) ? v : {}).filter(([k]) => KEY.test(k) && k !== "__proto__").map(([k, x]) => [k, fn(x, k)]).filter(([, x]) => x !== null));
const keys = v => (Array.isArray(v) ? v : []).filter(k => typeof k === "string" && KEY.test(k));
/** the transit lines a place is a station of */
const lineKeys = x => { const k = keys(x.lines); return k.length ? {lines: k} : {}; };
const list = (v, fn) => (Array.isArray(v) ? v : []).filter(isObj).map(fn).filter(Boolean);

/** the size of one place on the map, on top of the icon size of every user */
export const PLACE_SIZES = {S: 0.7, L: 1.5, XL: 2, XXL: 3};
/** tags: from a list or from what was typed ("Clothes, Weaponry"); every tag once, whatever its capitals */
export const tagKey = t => String(t).toLowerCase();
export function cleanTags(v) {
  const out = new Map();
  for (const t of (Array.isArray(v) ? v : String(v ?? "").split(",")).filter(t => typeof t === "string").map(t => t.replace(/[\s,#]+/g, " ").trim().slice(0, 30).trim())) if (t && !out.has(tagKey(t))) out.set(tagKey(t), t);
  return [...out.values()].slice(0, 20);
}
/** the world setting "tagStyles": all tags the GM created or used, key → {label, color}; color "" = the normal one */
export const cleanTagDefs = v => new Map(list(v?.list, x => { const label = cleanTags([x.tag])[0]; return label ? [tagKey(label), {label, color: /^#[0-9a-f]{6}$/i.test(x.color) ? x.color.toLowerCase() : ""}] : null; }));
export const tagDefList = map => ({list: [...map.values()].map(({label, color}) => ({tag: label, color}))});
const SHOW = /^(dyn|icon|line|cat:[A-Za-z0-9_-]{1,32})$/;   // which icon the map shows, see showOf in main.js
/** how a place shows on the map: size, always on top, name always visible – and its tags */
const lookOf = x => { const tags = Array.isArray(x.tags) ? cleanTags(x.tags) : []; return {...(Object.hasOwn(PLACE_SIZES, str(x.size)) ? {size: x.size} : {}), ...(SHOW.test(str(x.show)) ? {show: x.show} : {}), ...(x.top === true ? {top: true} : {}), ...(x.label === true ? {label: true} : {}), ...(tags.length ? {tags} : {})}; };
const num = (v, lo, hi, def) => typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def;
/** the world setting "areas": territories, e.g. of gangs – centre relative to the map, w and h in % of the map width, opacity in % */
export const cleanAreas = v => list(v?.list, x => !okId(x.id) || pos(x.x) === null || pos(x.y) === null ? null
  : {id: x.id, name: str(x.name), desc: str(x.desc), img: imagePath(x.img), color: COLOR.test(x.color) ? x.color : "#b3271f", zone: x.zone !== false || !imagePath(x.img), label: x.label === true, hidden: x.hidden === true,
    w: num(x.w, 1, 60, 10), h: num(x.h, 1, 60, 10), opacity: num(x.opacity, 5, 100, 60), x: pos(x.x), y: pos(x.y)});

/** the world setting "data": numbered places, categories, districts and their areas – all from a POI file */
export function cleanData(d) {
  const districts = entries(d?.districts, x => !isObj(x) ? null : {
    name: str(x.name), desc: str(x.desc), manager: str(x.manager), security: str(x.security), gangs: str(x.gangs), danger: str(x.danger),
    color: COLOR.test(x.color) ? x.color : "#c4a062", label: [pos(x.label?.[0]) ?? 0.5, pos(x.label?.[1]) ?? 0.5]});
  return {
    places: list(d?.places, x => !KEY.test(str(x.code)) || pos(x.x) === null || pos(x.y) === null ? null
      : {code: x.code, district: KEY.test(str(x.district)) ? x.district : "", cats: keys(x.cats), name: str(x.name), desc: str(x.desc), ...lineKeys(x), x: pos(x.x), y: pos(x.y)}),
    districts,
    districtPaths: entries(d?.districtPaths, (x, k) => districts[k] && PATH.test(str(x)) ? x : null),
    categories: entries(d?.categories, x => isObj(x) && str(x.label) ? {label: x.label, icon: ICON.test(x.icon) ? x.icon : "circle"} : null),
    noCategories: d?.noCategories === true,   // the GM deleted all categories: do not bring the default ones back
  };
}
/** the world setting "travel" (its old name): the security levels of the districts, shown as Heavy, Medium, Light or a text of the GM */
export const LEVELS = ["high", "medium", "low", "custom"];
export const LEVEL_NAMES = {high: "Heavy", medium: "Medium", low: "Light", custom: "Custom"};
export function cleanLevels(v) {
  return {levels: entries(v?.levels, x => LEVELS.includes(x) ? x : null),
    custom: entries(v?.custom, x => typeof x === "string" && x.trim() ? x.trim().slice(0, 60) : null),   // the text of a "custom" level
    hardened: entries(v?.hardened, x => x === true ? true : null)};
}
const hasLevels = t => Object.keys(t.levels).length > 0;
export const categoriesOf = data => Object.keys(data.categories).length || data.noCategories ? data.categories : DEFAULT_CATEGORIES;

const TEXTS = ["name", "desc", "manager", "security", "gangs", "danger"];
const NO_TEXTS = Object.fromEntries(TEXTS.map(t => [t, ""]));
/** all districts: the zones of the module (letter and colour only), with what the GM wrote or loaded on top */
/** a district without a zone, outside of the city: it keeps its name when the texts are deleted */
export const isOutside = k => Object.hasOwn(DEFAULT_DISTRICTS, k) && !!DEFAULT_DISTRICTS[k].outside;
export const districtsOf = data => ({
  districts: {...Object.fromEntries(Object.entries(DEFAULT_DISTRICTS).map(([k, d]) => [k, {...NO_TEXTS, ...d, ...data.districts[k], ...(isOutside(k) ? {name: data.districts[k]?.name || d.name} : {})}])), ...Object.fromEntries(Object.entries(data.districts).filter(([k]) => !Object.hasOwn(DEFAULT_DISTRICTS, k)))},
  districtPaths: {...DEFAULT_PATHS, ...data.districtPaths},
});
const textCount = districts => Object.entries(districts).filter(([k, d]) => TEXTS.some(t => d[t] && !(t === "name" && isOutside(k) && d.name === DEFAULT_DISTRICTS[k].name))).length;
const zoneCount = districts => Object.keys(districts).filter(k => !isOutside(k)).length;
/** districts from a file on top of the present ones: an empty text in the file does not delete one */
const mergeDistricts = (old, add) => ({...old, ...Object.fromEntries(Object.entries(add).map(([k, d]) => [k, !old[k] ? d : {...d, ...Object.fromEntries(TEXTS.map(t => [t, d[t] || old[k][t]]))}]))});
const okId = v => typeof v === "string" && v.length > 0 && v.length <= 100;
const cleanOwn = v => list(v, x => !okId(x.id) || pos(x.x) === null || pos(x.y) === null ? null
  : {id: x.id, name: str(x.name), desc: str(x.desc), notes: str(x.notes), hidden: !!x.hidden, icon: ICON.test(x.icon) ? x.icon : "location-dot", ...(imagePath(x.img) ? {img: imagePath(x.img)} : {}), ...(x.tint === true ? {tint: true} : {}), ...(imagePath(x.pic) ? {pic: imagePath(x.pic)} : {}),
    color: COLOR.test(x.color) ? x.color : "#ffd400", cats: keys(x.cats), district: KEY.test(str(x.district)) ? x.district : "", ...lineKeys(x), ...lookOf(x), x: pos(x.x), y: pos(x.y)});
const cleanEdits = v => entries(v, x => !isObj(x) ? null : {
  ...(typeof x.name === "string" ? {name: x.name} : {}), ...(typeof x.desc === "string" ? {desc: x.desc} : {}), ...(typeof x.notes === "string" ? {notes: x.notes} : {}),
  ...(typeof x.hidden === "boolean" ? {hidden: x.hidden} : {}), ...(typeof x.pic === "string" ? {pic: imagePath(x.pic)} : {}), ...(Array.isArray(x.cats) ? {cats: keys(x.cats)} : {}), ...(Array.isArray(x.lines) ? {lines: keys(x.lines)} : {}),
  ...(typeof x.top === "boolean" ? {top: x.top} : {}), ...(typeof x.label === "boolean" ? {label: x.label} : {}), ...(Array.isArray(x.tags) ? {tags: cleanTags(x.tags)} : {})});
/** the links of one kind ("district" / "place" / "line" / "area") */
const linksOf = (v, kind) => Object.fromEntries(Object.entries(v ?? {}).filter(([k]) => k.startsWith(`${kind}:`)));
/** journal / scene links: only those that exist in this world */
function cleanLinks(v) {
  const out = {}; let lost = 0;
  for (const [k, uuid] of Object.entries(isObj(v) ? v : {})) {
    if (!/^(place|district|line|area):.{1,100}$/.test(k) || typeof uuid !== "string") continue;
    let doc = null; try { doc = fromUuidSync(uuid); } catch { /* not a valid link */ }
    if (doc) out[k] = uuid; else lost++;
  }
  return {out, lost};
}

// ------------------------------------------------------------------ helpers
const get = k => game.settings.get(MOD, k), set = (k, v) => game.settings.set(MOD, k, v);
export const say = (msg, type = "info") => ui.notifications[type](`NC Navigator: ${msg}`);
export const stamp = () => new Date().toISOString().slice(0, 10);
/** let the GM choose a file; null when cancelled */
export const choose = (accept = ".json,application/json") => new Promise(resolve => {
  const input = document.createElement("input");
  input.type = "file"; input.accept = accept;
  input.addEventListener("change", () => resolve(input.files[0] ?? null));
  input.addEventListener("cancel", () => resolve(null));
  input.click();
});
async function read(file, type) {
  let d = null; try { d = JSON.parse(await file.text()); } catch { /* handled below */ }
  if (d?.type !== type) {
    const other = {[POIS]: "a POI file – use Load POIs", [MAP]: "a map file – use Load Map", [BACKUP]: "a backup – use Load Backup"}[d?.type];
    say(`"${file.name}" is ${other ?? "not a file saved by this module"}.`, "error"); return null;
  }
  if (d.format > FORMAT) { say("this file was saved by a newer version of the module – please update.", "error"); return null; }
  return d;
}
/** a question with buttons: the key of the button, null when closed (the last button is the default: Cancel). form.checked: the checkbox in it */
export const ask = (title, content, buttons, form = null) => new Promise(resolve => new Dialog({title, content, default: Object.keys(buttons).at(-1), close: () => resolve(null),
  buttons: Object.fromEntries(Object.entries(buttons).map(([k, [icon, label]]) => [k, {icon: `<i class="fas ${icon}"></i>`, label, callback: html => { if (form) Object.assign(form, {checked: !!(html[0] ?? html).querySelector("input[type=checkbox]")?.checked}); resolve(k); }}]))}).render(true));

const warning = (head, text) => `<div class="nca-warning"><i class="fas fa-triangle-exclamation"></i><div><b>${head}</b><p>${text}</p></div></div>`;
const SAVES = {backup: ["fa-box-archive", "Backup NC Navigator", () => saveBackup()], pois: ["fa-download", "Save POIs", () => savePois()]};
/** before a lot is lost: a red warning with buttons to save (it stays open), then a second question with a check mark. true only after both; Enter always cancels.
 *  head, text: the warning, more: further HTML, saves: keys of SAVES, go: the button of the first one, sure: the second question, yes: its button; checked: the checkbox in "more" */
async function danger({title, head, text, more = "", saves, go, sure, yes, form = {}}) {
  const options = {classes: ["dialog", "nca-danger-dialog"], width: 440};
  const cancel = resolve => ({icon: '<i class="fas fa-times"></i>', label: "Cancel", callback: () => resolve(false)});
  const first = await new Promise(resolve => new Dialog({title, default: "cancel", close: () => resolve(false),
    content: `${warning(head, text)}${more}<p class="nca-savefirst">Save first (this window stays open):</p><div class="nca-saves">${saves.map(k => `<button type="button" data-save="${k}"><i class="fas ${SAVES[k][0]}"></i> <span>${SAVES[k][1]}</span></button>`).join("")}</div>`,
    render: html => (html[0] ?? html).querySelectorAll("[data-save]").forEach(b => b.addEventListener("click", async ev => {
      ev.preventDefault(); if (b.disabled) return;
      b.disabled = true;   // whether the file really was saved is not known here: the browser does not tell
      try { await SAVES[b.dataset.save][2](); } finally { b.disabled = false; }
    })),
    buttons: {ok: {icon: '<i class="fas fa-triangle-exclamation"></i>', label: go, callback: html => { form.checked = !!(html[0] ?? html).querySelector("input[type=checkbox]")?.checked; resolve(true); }}, cancel: cancel(resolve)}}, options).render(true));
  if (!first) return false;
  return new Promise(resolve => new Dialog({title: "Are you sure?", default: "cancel", close: () => resolve(false),
    content: `${warning(sure, "This cannot be undone!")}<p><label class="nca-check"><input type="checkbox" name="understood"> Yes, I understand</label></p>`,
    render: html => {   // the red button only works with the check mark
      const root = html[0] ?? html, box = root.querySelector("[name=understood]"), button = (root.closest(".nca-danger-dialog") ?? root).querySelector("[data-button=yes]"), follow = () => { button.disabled = !box.checked; };
      box.addEventListener("change", follow); follow();
    },
    buttons: {yes: {icon: '<i class="fas fa-triangle-exclamation"></i>', label: yes, callback: () => resolve(true)}, cancel: cancel(resolve)}}, options).render(true));
}

// ------------------------------------------------------------------ POIs
const areaText = n => n ? `, ${n} territor${n === 1 ? "y" : "ies"}` : "";
export function savePois() {
  if (!game.user.isGM) return false;
  const data = cleanData(get("data")), {places, categories, noCategories} = data, {districts, districtPaths} = districtsOf(data), c = get("custom") ?? {}, own = c.places ?? [], transit = cleanTransit(get("transit")), nl = transit.lines.length, areas = cleanAreas(get("areas"));
  const n = own.length + places.length, nd = zoneCount(districts);
  if (!n && !nl && !areas.length && !textCount(districts)) { say("there are no POIs to save yet.", "warn"); return false; }
  download({type: POIS, format: FORMAT, widthKm: get("mapWidthKm"), places, categories, noCategories, ownPlaces: own, edits: c.edits ?? {}, districts, districtPaths, ...(nl ? {transit} : {}), ...(areas.length ? {areas: {list: areas}} : {}), ...(cleanTagDefs(get("tagStyles")).size ? {tagStyles: tagDefList(cleanTagDefs(get("tagStyles")))} : {}), ...(hasLevels(cleanLevels(get("travel"))) ? {travel: cleanLevels(get("travel"))} : {}), journals: get("journals") ?? {}, scenes: get("scenes") ?? {}}, `nc-navigator_POIs_${stamp()}.json`);
  say(`POI file created: ${n} places, ${nd} districts${nl ? ` and ${nl} transit lines` : ""}${areaText(areas.length)}.`);
  return true;
}
export async function loadPois(file = null) {
  if (!game.user.isGM) return;
  file ??= await choose(); if (!file) return;
  const d = await read(file, POIS); if (!d) return;
  let own = cleanOwn(d.ownPlaces), edits = cleanEdits(d.edits);
  const data = cleanData(d), transit = cleanTransit(d.transit), nl = transit.lines.length, journals = cleanLinks(d.journals), scenes = cleanLinks(d.scenes), areas = cleanAreas(d.areas), na = areas.length;
  const count = data.places.length + own.length, nd = zoneCount(data.districts);
  const travel = cleanLevels(d.travel), withLevels = hasLevels(travel);
  const takeLevels = async () => {   // what the file does not contain stays
    const t = cleanLevels(get("travel"));
    await set("travel", {levels: {...t.levels, ...travel.levels}, custom: {...t.custom, ...travel.custom},
      // a district whose level comes from the file takes "hardened" from there too (older files do not know it)
      hardened: d.travel?.hardened ? {...Object.fromEntries(Object.entries(t.hardened).filter(([k]) => !travel.levels[k])), ...travel.hardened} : t.hardened});
  };
  if (!count && !nd && !nl && !na && withLevels) { await takeLevels(); return say("security levels of the districts loaded."); }
  if (!count && !nd && !nl && !na) return say("the file contains no usable places, districts or transit lines.", "error");
  const now = () => ({data: cleanData(get("data")), custom: get("custom") ?? {}, journals: get("journals") ?? {}, scenes: get("scenes") ?? {}});
  let old = now();
  const had = old.data.places.length + (old.custom.places?.length ?? 0), hadD = textCount(old.data.districts);
  const how = !had ? "add" : await ask("Load POIs",
    `<p>The file contains <b>${count} places</b>, <b>${nd} districts</b>${nl ? ` and <b>${nl} transit lines</b>` : ""}${areaText(na)}. Your map already has ${had} places and ${hadD} districts with texts.</p>
     <p><b>Add</b> keeps what you have – what is in both is taken from the file. <b>Replace</b> removes your places and district texts${nl ? " and your transit lines" : ""}${na ? " and your territories" : ""} first.</p>`,
    {add: ["fa-plus", "Add"], replace: ["fa-rotate", "Replace"], cancel: ["fa-times", "Cancel"]});
  if (how !== "add" && how !== "replace") return;
  old = now();   // it may have changed while the question was open
  const add = how === "add", join = (a, b, id) => [...a.filter(x => !b.some(y => y[id] === x[id])), ...b];
  const codes = new Set(data.places.map(x => x.code));   // a place from the file comes with its own texts, not with the edits of the old one
  const oldEdits = Object.fromEntries(Object.entries(old.custom.edits ?? {}).filter(([k]) => !codes.has(k)));
  if (nl) {   // lines first: the stations and links of the file follow them (ids can differ in this world)
    const m = mergeTransit(cleanTransit(get("transit")), transit, add), to = x => x.lines ? {...x, lines: x.lines.map(id => m.map[id] ?? id)} : x;
    own = own.map(to); data.places = data.places.map(to); edits = Object.fromEntries(Object.entries(edits).map(([k, x]) => [k, to(x)]));
    for (const l of [journals, scenes]) l.out = Object.fromEntries(Object.entries(l.out).map(([k, v]) => [k.startsWith("line:") ? `line:${m.map[k.slice(5)] ?? k.slice(5)}` : k, v]));
    await set("transit", m.transit);
  }
  await set("custom", !add ? {places: own, edits} : {places: join(old.custom.places ?? [], own, "id"), edits: {...oldEdits, ...edits}});
  await set("journals", {...(add ? old.journals : {...linksOf(old.journals, "line"), ...(na ? {} : linksOf(old.journals, "area"))}), ...journals.out});
  await set("scenes", {...(add ? old.scenes : {...linksOf(old.scenes, "line"), ...(na ? {} : linksOf(old.scenes, "area"))}), ...scenes.out});
  const colors = cleanTagDefs(d.tagStyles);
  if (colors.size) await set("tagStyles", tagDefList(add ? new Map([...cleanTagDefs(get("tagStyles")), ...colors]) : colors));
  if (na) await set("areas", {list: add ? join(cleanAreas(get("areas")), areas, "id") : areas});   // a file without territories leaves yours alone
  const categories = {...(had ? categoriesOf(old.data) : old.data.categories), ...categoriesOf(data)};
  await set("data", !add ? data : {places: join(old.data.places, data.places, "code"), categories, noCategories: !Object.keys(categories).length,
    districts: mergeDistricts(old.data.districts, data.districts), districtPaths: {...old.data.districtPaths, ...data.districtPaths}});
  const km = Number(d.widthKm); if ((!had || !add) && km >= 2 && km <= 60) await set("mapWidthKm", km);
  if (withLevels) await takeLevels();
  const lost = journals.lost + scenes.lost;
  say(`${count} places, ${nd} districts${nl ? ` and ${nl} transit lines` : ""}${areaText(na)} loaded.`);
  if (lost) say(`${lost} journal / battlemap links were left out – they do not exist in this world.`, "warn");
}
/** delete one place for good – an own one or a numbered one from a POI file – with its edits and links */
export async function deletePoi(x) {
  if (!game.user.isGM) return;
  const key = `place:${x.id}`, c = get("custom") ?? {}, edits = {...c.edits};
  for (const k of ["journals", "scenes"]) { const links = {...get(k)}; if (key in links) { delete links[key]; await set(k, links); } }
  if (x.builtin) { const d = cleanData(get("data")); await set("data", {...d, places: d.places.filter(p => p.code !== x.code)}); delete edits[x.code]; }
  await set("custom", {places: (c.places ?? []).filter(p => x.builtin || p.id !== x.id), edits});
}
/** GM: add or change a territory */
export async function saveArea(area) {
  if (!game.user.isGM) return;
  const all = cleanAreas(get("areas")), old = all.find(a => a.id === area.id), next = {...old, ...area};
  await set("areas", {list: cleanAreas({list: old ? all.map(a => a === old ? next : a) : [...all, next]})});
}
export async function deleteArea(id) {
  if (!game.user.isGM) return;
  for (const k of ["journals", "scenes"]) { const links = {...get(k)}; if (`area:${id}` in links) { delete links[`area:${id}`]; await set(k, links); } }
  await set("areas", {list: cleanAreas(get("areas")).filter(a => a.id !== id)});
}
/** change the categories: fn gets the current ones and returns the new ones */
export async function changeCategories(fn) {
  if (!game.user.isGM) return;
  const d = cleanData(get("data")), categories = fn({...categoriesOf(d)});
  await set("data", {...d, categories, noCategories: !Object.keys(categories).length});
}
/** change the texts / colour of a district */
export async function changeDistrict(k, patch) {
  if (!game.user.isGM) return;
  const d = cleanData(get("data")), now = districtsOf(d).districts[k]; if (!now) return;
  await set("data", {...d, districts: {...d.districts, [k]: {...now, ...patch}}});
}
/** GM: the security level of a district ("" = none), the text of a custom one, and whether it is hardened */
export async function changeLevel(k, {level, custom = "", hardened = false}) {
  if (!game.user.isGM) return;
  const old = cleanLevels(get("travel")), t = foundry.utils.deepClone(old);
  for (const x of [t.levels, t.custom, t.hardened]) delete x[k];
  if (LEVELS.includes(level) && (level !== "custom" || custom.trim())) {
    t.levels[k] = level;
    if (level === "custom") t.custom[k] = custom;
    if (hardened) t.hardened[k] = true;
  }
  if (["levels", "custom", "hardened"].some(x => old[x][k] !== t[x][k])) await set("travel", cleanLevels(t));
}
/** GM: the colours of several districts at once ({A: "#ff0000", …}) */
export async function changeDistrictColors(colors) {
  if (!game.user.isGM) return;
  const d = cleanData(get("data")), all = districtsOf(d).districts, out = {...d.districts};
  for (const [k, c] of Object.entries(colors)) if (all[k] && COLOR.test(c)) out[k] = {...all[k], ...out[k], color: c};
  await set("data", {...d, districts: out});
}
/** the colour a district zone has in the module itself, "" for districts that came with a POI file */
export const moduleColor = k => DEFAULT_DISTRICTS[k]?.color ?? "";
/** delete name and texts of a district; zone, letter, colour and links stay */
export const clearDistrict = k => changeDistrict(k, NO_TEXTS);
/** Module Settings → Delete all POIs: every place with its links goes, on request the names and texts of the districts as well; their zones, map and categories stay */
export async function removePois() {
  if (!game.user.isGM) return;
  let d = cleanData(get("data"));
  const n = d.places.length + (get("custom")?.places?.length ?? 0), nd = textCount(d.districts), form = {checked: false};
  if (!n && !nd) return say("there are no POIs to delete.", "warn");
  const what = n ? `all ${n} places` : `the texts of ${nd} districts`;
  if (!await danger({title: "Delete all POIs", form, saves: ["backup", "pois"], head: `You are about to delete ${what}`, text: "This cannot be undone!<br>Only a saved POI file or Backup brings them back.",
    more: `<p>${n ? "The places go with their texts, GM notes and links. " : ""}Map, zones, territories, categories and transit lines stay.</p>${nd ? `<p><label class="nca-check"><input type="checkbox"${n ? "" : " checked"}> Also delete names, texts and links of the ${nd} districts</label></p>` : ""}`,
    go: "Yes, DELETE", sure: `Really delete ${what}?`, yes: "Yes, delete"})) return;
  d = cleanData(get("data"));
  const all = form.checked;
  for (const k of ["journals", "scenes"]) await set(k, {...linksOf(get(k), "line"), ...linksOf(get(k), "area"), ...(all ? {} : linksOf(get(k), "district"))});
  await set("custom", {places: [], edits: {}});
  await set("data", {...d, places: [], districts: all ? Object.fromEntries(Object.entries(d.districts).map(([k, x]) => [k, {...x, ...NO_TEXTS}])) : d.districts});
  say(`${n} places${all ? ` and the texts of ${nd} districts` : ""} deleted.`);
}

// ------------------------------------------------------------------ the map: image and street map
const ext = name => /\.([a-z]+)$/i.exec(String(name).split(/[?#]/)[0])?.[1]?.toLowerCase() ?? "";
/** the two images of the map: world setting, name and start of the file names */
const IMAGES = {
  map: {key: "mapImage", label: "map image", title: "Load Map", file: "Map", kind: "map"},
  street: {key: "streetMask", label: "street map", title: "Load Street Map", file: "Street-Map", kind: "streets"},
};
const current = t => String(get(t.key) || "").trim();
/** save one of the images as an ordinary image file */
async function saveImage(t) {
  if (!game.user.isGM) return false;
  const src = current(t);
  if (!src) { say(`there is no ${t.label} to save yet.`, "warn"); return false; }
  try {
    const res = await fetch(src); if (!res.ok) throw new Error(`${src} could not be read`);
    const blob = await res.blob();
    const e = IMAGE_TYPES[ext(src)] ? ext(src) : Object.keys(IMAGE_TYPES).find(k => IMAGE_TYPES[k] === blob.type);
    if (!e) throw new Error(`${src} is not a supported image`);
    foundry.utils.saveDataToFile(blob, IMAGE_TYPES[e], `nc-navigator_${t.file}_${stamp()}.${e}`);
    say(`${t.label} saved.`);
    return true;
  } catch (e) { console.error(MOD, e); say(`the ${t.label} could not be saved: ${e.message}`, "error"); return false; }
}
export const saveMap = () => saveImage(IMAGES.map);
export const saveStreetMap = () => saveImage(IMAGES.street);
/** Module Settings → Remove current map: image and street map go; places, districts and transit lines stay */
export async function removeMap() {
  if (!game.user.isGM) return;
  const there = Object.values(IMAGES).filter(current);
  if (!there.length) return say("there is no map to remove.", "warn");
  const how = await ask("Remove current map", `<p>Remove the map image and the street map from this world? Your places, districts and transit lines stay.</p>
    <p>The image files themselves are not deleted.</p>`,
    {save: ["fa-download", "Save, then remove"], remove: ["fa-trash", "Remove"], cancel: ["fa-times", "Cancel"]});
  if (how !== "save" && how !== "remove") return;
  if (how === "save") for (const t of there) {
    if (!await saveImage(t)) return;   // not saved – nothing is removed
    await new Promise(done => setTimeout(done, 800));   // the browser may block two downloads at once
  }
  await set("streetMask", ""); await set("mapImage", "");
  say("map removed.");
}
/** an image under a name of its own: another image never hides behind the browser cache of the old one */
function imageFile(bytes, kind, e) {
  let hash = 2166136261;
  for (const b of bytes) hash = Math.imul(hash ^ b, 16777619);
  return new File([bytes], `${kind}-${(hash >>> 0).toString(16)}.${e}`, {type: IMAGE_TYPES[e]});
}
function unpack(img, kind) {
  if (!isObj(img) || !IMAGE_TYPES[img.ext] || typeof img.data !== "string" || !img.data) return null;
  return imageFile(Uint8Array.from(atob(img.data), c => c.charCodeAt(0)), kind, img.ext);
}
async function upload(file) {
  try { await picker().browse("data", DIR); } catch { await picker().createDirectory("data", DIR); }
  const res = await picker().upload("data", DIR, file, {}, {notify: false});
  if (!res?.path) throw new Error(`${file.name} could not be uploaded`);
  return res.path;
}
const isImage = file => new Promise(resolve => {
  const url = URL.createObjectURL(file), img = new Image(), done = ok => { URL.revokeObjectURL(url); resolve(ok); };
  img.onload = () => done(true); img.onerror = () => done(false); img.src = url;
});
/** load one of the images from the GM's computer; a .json is a map file with both images (first version of the module, export macro) */
async function loadImage(t, file) {
  if (!game.user.isGM) return;
  file ??= await choose([...Object.keys(IMAGE_TYPES).map(e => `.${e}`), ".json"].join(",")); if (!file) return;
  if (ext(file.name) === "json") return loadMapFile(file);
  try {
    const e = ext(file.name);
    if (!IMAGE_TYPES[e] || !await isImage(file)) throw new Error(`"${file.name}" is not a usable image`);
    if (current(t) && await ask(t.title, `<p>Replace the current ${t.label}? Your places and districts stay as they are.</p>`,
      {replace: ["fa-rotate", "Replace"], cancel: ["fa-times", "Cancel"]}) !== "replace") return;
    await set(t.key, await upload(imageFile(new Uint8Array(await file.arrayBuffer()), t.kind, e)));
    const missing = Object.values(IMAGES).find(x => !current(x));
    say(`${t.label} loaded.${missing ? ` The ${missing.label} is still missing.` : ""}`);
  } catch (e) { console.error(MOD, e); say(`the ${t.label} could not be loaded: ${e.message}`, "error"); }
}
export const loadMap = (file = null) => loadImage(IMAGES.map, file);
export const loadStreetMap = (file = null) => loadImage(IMAGES.street, file);
async function loadMapFile(file) {
  const d = await read(file, MAP); if (!d) return;
  try {
    const image = unpack(d.image, "map"), mask = d.mask ? unpack(d.mask, "streets") : null;
    if (!image) throw new Error("the file contains no usable map image");
    const fresh = cleanData({districts: d.districts, districtPaths: d.districtPaths}), n = Object.keys(fresh.districts).length;
    const had = textCount(cleanData(get("data")).districts), hasMap = !!String(get("mapImage") || "").trim(), form = {checked: false};
    if ((hasMap || (n && had)) && await ask("Load Map", `<p>${hasMap ? "Replace the current map image and street map?" : "Load the map image and street map?"} Your places stay as they are.</p>
      ${n && had ? `<p><label class="nca-check"><input type="checkbox"> Also replace your districts (${had} with texts) with the ${n} districts of this file</label></p>` : ""}`,
      {replace: [hasMap ? "fa-rotate" : "fa-upload", hasMap ? "Replace" : "Load"], cancel: ["fa-times", "Cancel"]}, form) !== "replace") return;
    say("loading the map …");
    const imagePath = await upload(image), maskPath = mask ? await upload(mask) : "";
    await set("streetMask", maskPath);
    const km = Number(d.widthKm); if (km >= 2 && km <= 60) await set("mapWidthKm", km);
    const zones = n && (!had || form.checked);
    if (zones) await set("data", {...cleanData(get("data")), districts: fresh.districts, districtPaths: fresh.districtPaths});
    await set("mapImage", imagePath);
    say(`map loaded${zones ? ` with ${n} districts` : ""}${maskPath ? " – routes follow the streets" : " – the street map is still missing"}.`);
  } catch (e) { console.error(MOD, e); say(`the map could not be loaded: ${e.message}`, "error"); }
}

// ------------------------------------------------------------------ backup: everything of this world in one file
const LIMITS = {mapWidthKm: [2, 60], railKmh: [10, 400], railStop: [0, 10], railChange: [0, 30], blinkDelay: [0, 2]};   // the numbers among the world settings
const STATE = ["transit", "tagReset", "tagStyles", "custom", "areas", "journals", "scenes", "travel", "data", ...Object.keys(LIMITS), "streetMask", "mapImage"];   // in this order: the map comes last
const base64 = blob => new Promise((resolve, reject) => {
  const r = new FileReader(); r.onload = () => resolve(String(r.result).split(",")[1] ?? ""); r.onerror = () => reject(r.error); r.readAsDataURL(blob);
});
/** an image of Foundry for the backup: {path, ext, data}; only {path} when it cannot be read (deleted, or on another web site) */
async function pack(path) {
  try {
    const res = await fetch(path); if (!res.ok) throw new Error(res.status);
    const blob = await res.blob(), e = IMAGE_TYPES[ext(path)] ? ext(path) : Object.keys(IMAGE_TYPES).find(k => IMAGE_TYPES[k] === blob.type);
    if (!e || !blob.size || blob.type.startsWith("text/")) throw new Error("not an image");
    return {path, ext: e, data: await base64(blob)};
  } catch (e) { console.warn(MOD, path, e); return {path}; }
}
/** the images of the places and territories: own icons, pictures and logos */
const placeImages = (c, areas) => [...new Set([...(c.places ?? []), ...Object.values(c.edits ?? {}), ...areas].flatMap(x => [x.img, x.pic]).filter(Boolean))];
/** is there anything a backup could keep, or loading one could overwrite? */
const inUse = () => {
  const d = cleanData(get("data")), c = get("custom") ?? {};
  return !!(d.places.length || c.places?.length || Object.keys(d.districts).length || cleanTransit(get("transit")).lines.length || cleanAreas(get("areas")).length || cleanTagDefs(get("tagStyles")).size || hasLevels(cleanLevels(get("travel"))) || Object.values(IMAGES).some(current));
};
export async function saveBackup() {
  if (!game.user.isGM) return false;
  if (!inUse()) { say("there is nothing to back up yet.", "warn"); return false; }
  try {
    say("creating the backup …");
    const data = cleanData(get("data")), custom = {places: get("custom")?.places ?? [], edits: get("custom")?.edits ?? {}}, areas = cleanAreas(get("areas")), images = {}, files = [];
    for (const [k, t] of Object.entries(IMAGES)) if (current(t)) images[k] = await pack(current(t));
    for (const path of placeImages(custom, areas)) files.push(await pack(path));
    const text = JSON.stringify({type: BACKUP, format: FORMAT, date: stamp(), data, custom, areas: {list: areas}, tagStyles: tagDefList(cleanTagDefs(get("tagStyles"))), transit: cleanTransit(get("transit")), travel: cleanLevels(get("travel")), journals: get("journals") ?? {}, scenes: get("scenes") ?? {},
      settings: {...Object.fromEntries(Object.keys(LIMITS).map(k => [k, get(k)])), tagReset: get("tagReset")}, images, files});
    foundry.utils.saveDataToFile(text, "application/json", `nc-navigator_Backup_${stamp()}.json`);
    say(`backup file created (${(text.length / 1e6).toFixed(1)} MB). It contains your map images and all texts with GM notes – only share what you may.`);
    const lost = [...Object.values(images), ...files].filter(x => !x.data).map(x => x.path);
    if (lost.length) say(`${lost.length} image${lost.length === 1 ? "" : "s"} could not be read, so the backup only contains the path: ${lost.slice(0, 3).join(", ")}${lost.length > 3 ? " …" : ""}`, "warn");
    return true;
  } catch (e) { console.error(MOD, e); say(`the backup could not be saved: ${e.message}`, "error"); return false; }
}
/** an image of a backup → its path in this world: the old one when the same image is still there, otherwise it is uploaded */
async function unpackTo(x, kind) {
  const path = imagePath(x?.path);
  if (!x?.data) return path;
  const file = unpack(x, kind); if (!file || !await isImage(file)) throw new Error(`the image ${path || kind} in the file is damaged`);
  if (path) try {
    const res = await fetch(path, {cache: "no-cache"});
    if (res.ok) { const a = new Uint8Array(await res.arrayBuffer()), b = new Uint8Array(await file.arrayBuffer()); if (a.length === b.length && a.every((v, i) => v === b[i])) return path; }
  } catch { /* not there */ }
  return upload(file);
}
/** load a backup: everything in this world is replaced. All images are stored first, so a problem with them changes nothing. */
export async function loadBackup(file = null) {
  if (!game.user.isGM) return;
  file ??= await choose(); if (!file) return;
  const d = await read(file, BACKUP); if (!d) return;
  if (!isObj(d.data) || !isObj(d.custom)) return say(`"${file.name}" is damaged.`, "error");
  const data = cleanData(d.data), custom = {places: cleanOwn(d.custom.places), edits: cleanEdits(d.custom.edits)}, transit = cleanTransit(d.transit), journals = cleanLinks(d.journals), scenes = cleanLinks(d.scenes), areas = cleanAreas(d.areas);
  const files = list(d.files, x => imagePath(x.path) ? x : null), nl = transit.lines.length, np = data.places.length + custom.places.length, nd = textCount(data.districts), used = inUse();
  const has = k => d.images?.[k]?.data || d.images?.[k]?.path, date = /^\d{4}-\d\d-\d\d$/.test(d.date) ? d.date : "";
  const content = `<p>${date ? `Backup of <b>${date}</b>: ` : "This backup contains "}<b>${np} places</b>, <b>${nd} districts</b> with texts, <b>${nl} transit lines</b>${areaText(areas.length)}, ${has("map") ? "map image" : "<b>no</b> map image"}, ${has("street") ? "street map" : "<b>no</b> street map"} and the settings of the world.</p>`;
  if (!used) { if (await ask("Load Backup", content, {load: ["fa-upload", "Load"], cancel: ["fa-times", "Cancel"]}) !== "load") return; }
  else if (!await danger({title: "Load Backup", saves: ["backup"], more: content, head: "You are about to replace everything on your NC Navigator Map", text: "This cannot be undone!<br>Only a Backup brings the present state back.",
    go: "Yes, REPLACE", sure: "Really replace everything on your NC Navigator Map?", yes: "Yes, replace"})) return;
  let old = null;
  try {
    say("loading the backup …");
    const maps = {}, moved = new Map();
    for (const [k, t] of Object.entries(IMAGES)) maps[t.key] = await unpackTo(d.images?.[k], t.kind);
    for (const x of files) moved.set(imagePath(x.path), await unpackTo(x, "place"));
    const to = x => ({...x, ...(x.img ? {img: moved.get(x.img) ?? x.img} : {}), ...(x.pic ? {pic: moved.get(x.pic) ?? x.pic} : {})});
    const fresh = {data, transit, travel: cleanLevels(d.travel), journals: journals.out, scenes: scenes.out, ...maps, areas: {list: areas.map(to)}, tagStyles: tagDefList(cleanTagDefs(d.tagStyles)),
      custom: {places: custom.places.map(to), edits: Object.fromEntries(Object.entries(custom.edits).map(([k, x]) => [k, to(x)]))}};
    if (/^(#[0-9a-f]{6})?$/i.test(d.settings?.tagReset ?? "-")) fresh.tagReset = d.settings.tagReset;
    for (const [k, [lo, hi]] of Object.entries(LIMITS)) { const v = d.settings?.[k]; if (typeof v === "number" && v >= lo && v <= hi) fresh[k] = v; }
    old = Object.fromEntries(STATE.map(k => [k, foundry.utils.deepClone(get(k))]));
    for (const k of STATE) if (k in fresh) await set(k, fresh[k]);
    say(`backup loaded: ${np} places, ${nd} districts with texts, ${nl} transit lines${areaText(areas.length)}.`);
    const lost = journals.lost + scenes.lost;
    if (lost) say(`${lost} journal / battlemap links were left out – they do not exist in this world.`, "warn");
  } catch (e) {
    console.error(MOD, e);
    let back = true;
    if (old) for (const k of STATE) try { await set(k, old[k]); } catch { back = false; }
    say(`the backup could not be loaded: ${e.message}. ${back ? "Nothing was changed." : "The previous state could not be restored completely."}`, "error");
  }
}
