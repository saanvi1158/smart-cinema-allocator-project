// Smart Cinema Allocator - frontend (plain JavaScript)

/* ---------------- data ---------------- */
const ROWS = 10;
const COLS = 16;
const IDEAL_ROW = 6;
const MAX_GROUP = 8;
const PRICE = { standard: 220, recliner: 480 };

const FILMS = [
  { id: "salt", color: "#ff8a5c", title: "Salt Moon", genre: "Drama", hall: "Hall 1", runtime: "1h 52m" },
  { id: "engine", color: "#5b86ff", title: "The Quiet Engine", genre: "Thriller", hall: "Hall 3", runtime: "2h 04m" },
  { id: "lantern", color: "#ffb23f", title: "Paper Lanterns", genre: "Family", hall: "Hall 2", runtime: "1h 38m" },
  { id: "north", color: "#ff4d64", title: "Northbound", genre: "Road movie", hall: "Hall 4", runtime: "1h 47m" },
  { id: "orchard", color: "#4fd18f", title: "Glass Orchard", genre: "Romance", hall: "Hall 2", runtime: "1h 55m" },
  { id: "tide", color: "#38cdd6", title: "Low Tide", genre: "Coming of age", hall: "Hall 1", runtime: "1h 41m" },
  { id: "velvet", color: "#b878ff", title: "Velvet Hour", genre: "Music", hall: "Hall 5", runtime: "2h 10m" },
];
const TIMES = ["13:15", "16:40", "19:10", "21:30", "23:55"];
const still = (id) => `films/${id}.webp`;

const state = {
  film: FILMS[0], time: "21:30", n: 4,
  prefs: { center: true, aisle: false, access: false, tier: "any" },
  taken: [], chosen: [], result: null, heat: false,
  held: {},            // "film|time" -> Set of "r-c"
};

/* ---------------- the seat algorithm ---------------- */
const seatKind = (r, c) =>
  r >= 8 ? "recliner" : r === 5 && (c <= 1 || c >= COLS - 2) ? "accessible" : "standard";
const isAisle = (c) => c === 0 || c === 7 || c === 8 || c === COLS - 1;
const sectionOf = (c) => (c < 8 ? 0 : 1);
const seatName = (r, c) => `${String.fromCharCode(65 + r)}${c + 1}`;

function fnv1a(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h;
}

// fixed sample of taken seats for each film + time, busier in the middle
function occupancy(filmId, time) {
  let s = fnv1a(`${filmId}|${time}`);
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return (s >>> 8) / 16777216; };
  const taken = [];
  for (let r = 0; r < ROWS; r++) {
    taken.push([]);
    for (let c = 0; c < COLS; c++) {
      const pull = 0.18 + 0.3 * Math.exp(-Math.abs(r - IDEAL_ROW) / 3) * Math.exp(-Math.abs(c - 7.5) / 6);
      taken[r].push(rnd() < pull);
    }
  }
  return taken;
}

const seatScore = (r, c, p) => 100 - Math.abs(r - IDEAL_ROW) * 8 - Math.abs(c - 7.5) * (p.center ? 5 : 2.5);
const tierOk = (r, p) => (p.tier === "standard" ? r < 8 : p.tier === "recliner" ? r >= 8 : true);

function allocate(taken, n, p) {
  let best = null;
  for (let r = 0; r < ROWS; r++) {
    if (!tierOk(r, p)) continue;
    for (let c = 0; c + n <= COLS; c++) {
      if (sectionOf(c) !== sectionOf(c + n - 1)) continue;
      let ok = true, aisle = false, access = false, sum = 0;
      for (let k = 0; k < n; k++) {
        if (taken[r][c + k]) { ok = false; break; }
        sum += seatScore(r, c + k, p);
        aisle ||= isAisle(c + k);
        access ||= seatKind(r, c + k) === "accessible";
      }
      if (!ok || (p.access && !access)) continue;
      let sc = sum / n;
      if (p.aisle) sc += aisle ? 12 : -20;
      if (!best || sc > best.score) {
        best = { score: sc, together: true, seats: Array.from({ length: n }, (_, k) => ({ r, c: c + k })) };
      }
    }
  }
  if (best) return best;

  // nobody fits side by side: take the n best free seats
  const pool = [];
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      if (!taken[r][c] && tierOk(r, p)) pool.push({ r, c, s: seatScore(r, c, p) });
  pool.sort((a, b) => b.s - a.s);
  const seats = pool.slice(0, n);
  if (!seats.length) return { score: 0, together: false, seats: [] };
  return { score: seats.reduce((t, x) => t + x.s, 0) / seats.length, together: false, seats: seats.map(({ r, c }) => ({ r, c })) };
}

function loadTaken() {
  const local = occupancy(state.film.id, state.time);
  const held = state.held[`${state.film.id}|${state.time}`];
  if (held) held.forEach((k) => { const [r, c] = k.split("-").map(Number); local[r][c] = true; });
  return local;
}

/* ---------------- helpers ---------------- */
const $ = (sel) => document.querySelector(sel);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const phone = matchMedia("(max-width: 640px)");   // map is view-only on small phones
phone.addEventListener("change", () => renderMap());

/* ---------------- hero: programme + curved screen ---------------- */
function buildProgramme() {
  const list = $("#programme");
  FILMS.forEach((f) => {
    const li = el("li");
    const b = el("button", "film");
    b.type = "button";
    b.dataset.id = f.id;
    b.append(el("span", "film-title", f.title), el("span", "film-meta", `${f.genre} · ${f.hall}`));
    b.addEventListener("click", () => pickFilm(f.id, true));
    li.append(b);
    list.append(li);
  });
}

function buildBand() {
  const track = $("#band-track");
  [...FILMS, ...FILMS].forEach((f, i) => {
    const card = el("button", "card");
    card.type = "button";
    card.dataset.id = f.id;
    card.setAttribute("aria-label", f.title);
    if (i >= FILMS.length) card.tabIndex = -1;
    const img = el("img");
    img.src = still(f.id); img.alt = ""; img.width = 600; img.height = 400;
    card.append(img);
    card.addEventListener("click", () => pickFilm(f.id, true));
    track.append(card);
  });

  const cards = [...track.children];
  const band = $("#band");
  let offset = 0, last = performance.now(), raf = 0, visible = true;

  const layout = () => {
    const W = band.clientWidth || window.innerWidth;
    const cw = Math.max(170, Math.min(300, W * 0.2));
    const gap = cw * 0.06;
    const span = cards.length * (cw + gap);
    cards.forEach((card, i) => {
      let x = i * (cw + gap) - offset;
      x = ((x % span) + span) % span - cw;      // wrap around
      const u = Math.max(-1.3, Math.min(1.3, (x + cw / 2 - W / 2) / (W / 2)));
      card.style.width = `${cw}px`;
      card.style.transform = `translate3d(${x}px,-50%,0) perspective(900px) rotateY(${-u * 26}deg) scale(${1 + u * u * 0.22})`;
    });
  };
  const tick = (now) => {
    const dt = Math.min(64, now - last);
    last = now;
    if (!reduced.matches) offset += dt * 0.045;
    layout();
    raf = visible ? requestAnimationFrame(tick) : 0;
  };
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible && !raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
  }).observe(band);
  window.addEventListener("resize", layout);
  layout();
  raf = requestAnimationFrame(tick);
}

function pickFilm(id, scroll) {
  state.film = FILMS.find((f) => f.id === id) || FILMS[0];
  document.querySelectorAll(".film").forEach((b) => b.setAttribute("aria-current", String(b.dataset.id === id)));
  document.querySelectorAll(".card").forEach((c) => c.classList.toggle("is-on", c.dataset.id === id));
  document.documentElement.style.setProperty("--film", state.film.color);
  $("#now-title").textContent = state.film.title;
  $("#now-meta").textContent = `${state.film.genre} · ${state.film.runtime} · ${state.film.hall}`;
  refreshShow();
  if (scroll && innerWidth < 900) $("#allocate").scrollIntoView({ behavior: reduced.matches ? "auto" : "smooth" });
}

/* ---------------- controls ---------------- */
function buildControls() {
  TIMES.forEach((t) => {
    const b = el("button", "seg", t);
    b.type = "button";
    b.addEventListener("click", () => { state.time = t; refreshShow(); });
    $("#times").append(b);
  });
  $("#minus").addEventListener("click", () => setN(state.n - 1));
  $("#plus").addEventListener("click", () => setN(state.n + 1));
  document.querySelectorAll("[data-pref]").forEach((input) => {
    input.addEventListener("change", () => { state.prefs[input.dataset.pref] = input.checked; clearResult(); });
  });
  document.querySelectorAll("[data-tier]").forEach((b) => {
    b.addEventListener("click", () => {
      state.prefs.tier = b.dataset.tier;
      document.querySelectorAll("[data-tier]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      clearResult();
    });
  });
  $("#heat").addEventListener("change", (e) => { state.heat = e.target.checked; renderMap(); });
  $("#find").addEventListener("click", find);
  $("#hold").addEventListener("click", hold);
}

function setN(n) {
  state.n = Math.max(1, Math.min(MAX_GROUP, n));
  $("#count").textContent = String(state.n);
  $("#minus").disabled = state.n === 1;
  $("#plus").disabled = state.n === MAX_GROUP;
  clearResult();
}

function refreshShow() {
  document.querySelectorAll("#times .seg").forEach((b) => b.setAttribute("aria-pressed", String(b.textContent === state.time)));
  $("#cap-film").textContent = state.film.title;
  $("#cap-time").textContent = `Tonight, ${state.time}`;
  $("#cap-hall").textContent = state.film.hall;
  state.taken = loadTaken();
  clearResult();
}

/* ---------------- seat map ---------------- */
let seatEls = [];

function buildMap() {
  const grid = $("#seats");
  for (let r = 0; r < ROWS; r++) {
    const row = el("div", "row");
    row.append(el("span", "row-label", String.fromCharCode(65 + r)));
    const rowSeats = [];
    for (let c = 0; c < COLS; c++) {
      if (c === 8) row.append(el("span", "aisle"));
      const s = el("button", `seat ${seatKind(r, c)}`);
      s.type = "button";
      s.addEventListener("click", () => toggleSeat(r, c));
      row.append(s);
      rowSeats.push(s);
    }
    row.append(el("span", "row-label", String.fromCharCode(65 + r)));
    grid.append(row);
    seatEls.push(rowSeats);
  }
}

function heatColor(score) {
  const t = Math.max(0, Math.min(1, (score - 30) / 70));
  return `hsla(${345 + t * 57}, ${55 + t * 30}%, ${18 + t * 42}%, ${0.4 + t * 0.6})`;
}

function renderMap() {
  const chosen = new Set(state.chosen.map((s) => `${s.r}-${s.c}`));
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++) {
      const s = seatEls[r][c];
      const taken = state.taken[r]?.[c];
      const on = chosen.has(`${r}-${c}`);
      s.classList.toggle("taken", !!taken);
      s.classList.toggle("on", on);
      s.disabled = !!taken || phone.matches;
      s.style.background = state.heat && !taken && !on ? heatColor(seatScore(r, c, state.prefs)) : "";
      const kind = seatKind(r, c);
      s.setAttribute("aria-label", `${seatName(r, c)}${kind !== "standard" ? `, ${kind}` : ""}${taken ? ", taken" : on ? ", selected" : ""}`);
      s.setAttribute("aria-pressed", String(on));
    }
}

function clearResult() {
  state.chosen = [];
  state.result = null;
  $("#result").hidden = true;
  $("#empty").hidden = false;
  renderMap();
}

function toggleSeat(r, c) {
  if (state.taken[r][c]) return;
  const i = state.chosen.findIndex((s) => s.r === r && s.c === c);
  if (i >= 0) state.chosen.splice(i, 1);
  else if (state.chosen.length < MAX_GROUP) state.chosen.push({ r, c });
  if (!state.chosen.length) { clearResult(); return; }
  const score = state.chosen.reduce((t, s) => t + seatScore(s.r, s.c, state.prefs), 0) / state.chosen.length;
  const cs = state.chosen.map((s) => s.c).sort((a, b) => a - b);
  const together = state.chosen.every((s) => s.r === state.chosen[0].r) &&
    cs.every((c2, k) => k === 0 || c2 === cs[k - 1] + 1) && sectionOf(cs[0]) === sectionOf(cs[cs.length - 1]);
  state.result = { score, together, seats: [...state.chosen], manual: true };
  renderMap();
  showResult(false);
}

const wait = (ms) => new Promise((res) => setTimeout(res, ms));
let sweeping = false;

async function find() {
  if (sweeping) return;
  sweeping = true;
  $("#find").disabled = true;
  state.chosen = [];
  renderMap();
  const result = allocate(state.taken, state.n, state.prefs);

  if (!reduced.matches) {        // light sweeps down the rows
    $("#map").classList.add("scanning");
    for (const row of document.querySelectorAll("#seats .row")) {
      row.classList.add("lit");
      await wait(70);
      setTimeout(() => row.classList.remove("lit"), 220);
    }
    await wait(160);
    $("#map").classList.remove("scanning");
  }

  state.result = result;
  state.chosen = result.seats;
  renderMap();
  if (!reduced.matches) {
    result.seats.forEach((s, k) => {
      const e = seatEls[s.r][s.c];
      e.style.animationDelay = `${k * 70}ms`;
      e.classList.remove("pop");
      void e.offsetWidth;
      e.classList.add("pop");
    });
  }
  showResult(true);
  $("#find").disabled = false;
  sweeping = false;
}

function reasonsFor(res) {
  const out = [];
  if (!res.seats.length) return ["This show is full for that seat type"];
  const rows = [...new Set(res.seats.map((s) => s.r))];
  const r = rows[0];
  if (rows.length === 1) {
    const d = r - IDEAL_ROW;
    const letter = String.fromCharCode(65 + r);
    out.push(d === 0 ? `Row ${letter}, the sweet spot of the hall`
      : `Row ${letter}, ${Math.abs(d)} ${Math.abs(d) === 1 ? "row" : "rows"} ${d < 0 ? "in front of" : "behind"} the sweet spot`);
    const mid = res.seats.reduce((t, s) => t + s.c, 0) / res.seats.length;
    const off = Math.abs(mid - 7.5);
    out.push(off <= 1 ? "Dead centre of the screen" : `${Math.round(off)} seats off centre`);
  } else {
    out.push(`Spread over rows ${rows.map((x) => String.fromCharCode(65 + x)).join(", ")}`);
  }
  if (res.seats.length > 1) out.push(res.together ? `All ${res.seats.length} side by side` : "Not everyone could sit together");
  if (res.seats.some((s) => isAisle(s.c))) out.push("Next to an aisle");
  if (res.seats.some((s) => seatKind(s.r, s.c) === "accessible")) out.push("Includes a wheelchair space");
  if (res.seats.some((s) => seatKind(s.r, s.c) === "recliner")) out.push("Recliner row");
  return out;
}

function showResult(animate) {
  const res = state.result;
  $("#empty").hidden = true;
  $("#result").hidden = false;
  const target = Math.max(0, Math.min(100, Math.round(res.score)));
  const scoreEl = $("#score");
  if (animate && !reduced.matches) {     // count the score up
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 700);
      scoreEl.textContent = String(Math.round(target * (1 - Math.pow(1 - k, 3))));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  } else scoreEl.textContent = String(target);

  const sorted = res.seats.slice().sort((a, b) => a.r - b.r || a.c - b.c);
  $("#seat-list").textContent = sorted.map((s) => seatName(s.r, s.c)).join("  ");
  const total = res.seats.reduce((t, s) => t + (seatKind(s.r, s.c) === "recliner" ? PRICE.recliner : PRICE.standard), 0);
  $("#total").textContent = `₹${total.toLocaleString("en-IN")}`;
  $("#reasons").replaceChildren(...reasonsFor(res).map((t) => el("li", "", t)));
  $("#hold").disabled = !res.seats.length;
  $("#result-label").textContent = res.manual ? "Your pick" : "Best match";
}

/* ---------------- ticket ---------------- */
function hold() {
  const res = state.result;
  if (!res || !res.seats.length) return;
  const key = `${state.film.id}|${state.time}`;
  const set = state.held[key] || new Set();
  res.seats.forEach((s) => set.add(`${s.r}-${s.c}`));
  state.held[key] = set;
  const names = res.seats.slice().sort((a, b) => a.r - b.r || a.c - b.c).map((s) => seatName(s.r, s.c));

  $("#t-img").src = still(state.film.id);
  $("#t-film").textContent = state.film.title;
  $("#t-time").textContent = `Tonight, ${state.time}`;
  $("#t-hall").textContent = state.film.hall;
  $("#t-seats").textContent = names.join("  ");
  $("#t-total").textContent = $("#total").textContent;
  $("#t-code").textContent = `SCA-${(fnv1a(key + names.join("")) % 1000000).toString().padStart(6, "0")}`;
  $("#ticket").showModal();
  state.taken = loadTaken();
  clearResult();
}

/* ---------------- start ---------------- */
buildProgramme();
buildBand();
buildControls();
buildMap();
setN(state.n);
pickFilm(state.film.id, false);

$("#ticket-close").addEventListener("click", () => $("#ticket").close());
$("#ticket").addEventListener("click", (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });