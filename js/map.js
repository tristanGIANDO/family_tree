// Page « Carte » : chaque personne apparaît à sa naissance, se déplace au fil de
// sa vie jusqu'à son lieu de décès (ou de résidence), puis s'efface.

import { loadFamily, showFatal, avatarHTML, escapeHTML, nowAsYear } from './data.js';
import { createPanel } from './panel.js';

const SAMPLES = 24;          // finesse des trajectoires courbes
const ARC = 0.16;            // courbure des trajectoires
const PIN = 42;              // diamètre d'un portrait sur la carte
const FULL_RUN_SECONDS = 80; // durée de toute la frise à vitesse ×1
const SPEEDS = [1, 2, 4];
const EVENT_LINGER = 3;      // années pendant lesquelles un événement reste affiché
const TRAVEL_YEARS = 0.9;    // un déménagement se fait dans l'année qui précède sa date
const GLIDE = 4;             // vivacité du portrait qui rattrape sa position, par seconde

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = f => f * f * (3 - 2 * f);

// ─── Trajectoires ───────────────────────────────────────────────────────────

/** Point à la fraction f d'un arc léger entre deux [lat, lng]. */
function arcPoint(a, b, f) {
  const dLat = b[0] - a[0], dLng = b[1] - a[1];
  const c = Math.cos(((a[0] + b[0]) / 2) * Math.PI / 180);
  const bulge = ARC * Math.sin(Math.PI * f);
  return [a[0] + dLat * f + dLng * c * bulge, a[1] + dLng * f - (dLat / c) * bulge];
}

function buildTrack(p) {
  if (!p.birth.date || !p.birth.coords || p.endT == null) return null;
  const start = p.birth.date.t;
  const end = Math.max(p.endT, start);
  const stops = [{ t: start, ll: p.birth.coords, place: p.birth.place }];
  for (const m of p.moves) {
    if (m.date.t >= start && m.date.t < end) stops.push({ t: m.date.t, ll: m.coords, place: m.place });
  }
  const last = p.alive ? p.residence : p.death;
  stops.push({ t: end, ll: last?.coords ?? stops.at(-1).ll, place: last?.place ?? stops.at(-1).place });

  const legs = stops.slice(1).map((to, i) => {
    const from = stops[i];
    const moving = from.ll[0] !== to.ll[0] || from.ll[1] !== to.ll[1];
    return {
      // On reste sur place jusqu'au départ, peu avant la date d'arrivée.
      t0: from.t, t1: to.t, depart: Math.max(from.t, to.t - TRAVEL_YEARS), a: from.ll, b: to.ll, moving,
      samples: moving ? Array.from({ length: SAMPLES + 1 }, (_, k) => arcPoint(from.ll, to.ll, k / SAMPLES)) : null,
    };
  });
  return { start, end: p.alive ? Infinity : end, stops, legs, travels: legs.some(l => l.moving) };
}

/** Avancement le long du parcours à la date t : n° d'étape + fraction du trajet accomplie. */
function progress(track, t) {
  const { legs } = track;
  let i = 0;
  while (i < legs.length - 1 && t > legs[i].t1) i++;
  const leg = legs[i];
  if (!leg.moving) return i + (t >= leg.t1 ? 1 : 0);
  return i + (leg.t1 > leg.depart ? ease(clamp((t - leg.depart) / (leg.t1 - leg.depart), 0, 1)) : t >= leg.t1 ? 1 : 0);
}

/** Position sur la carte pour un avancement donné. */
function pointAt(track, s) {
  const i = clamp(Math.floor(s), 0, track.legs.length - 1);
  const f = clamp(s - i, 0, 1);
  const leg = track.legs[i];
  return { i, f, ll: leg.moving ? arcPoint(leg.a, leg.b, f) : leg.b };
}

const locate = (track, t) => pointAt(track, progress(track, t));

/** Chemin parcouru jusqu'à la position `pos` (ou chemin complet si pos est absent). */
function trailPoints(track, pos) {
  const pts = [];
  track.legs.forEach((leg, i) => {
    if (!leg.moving || (pos && i > pos.i)) return;
    if (!pos || i < pos.i) return pts.push(...leg.samples);
    pts.push(...leg.samples.filter((_, k) => k / SAMPLES < pos.f), pos.ll);
  });
  return pts;
}

function buildEvents(entries, family) {
  const events = [];
  const couples = new Set();
  for (const p of family.people) {
    const w = p.wedding;
    if (!w?.date || !w.partner) continue;
    const key = [p.id, w.partner.id].sort().join('+');
    if (couples.has(key)) continue;
    couples.add(key);
    events.push({ t: w.date.t, text: `Mariage — ${p.name} & ${w.partner.name}${w.place ? ` · ${w.place}` : ''}` });
  }
  for (const { p, track } of entries) {
    const text = (kind, place) => `${kind} — ${p.name}${place ? ` · ${place}` : ''}`;
    events.push({ t: track.start, text: text('Naissance', p.birth.place) });
    track.stops.slice(1, -1).forEach((stop, i) => {
      const prev = track.stops[i];
      if (stop.place && stop.place !== prev.place) events.push({ t: stop.t, text: text('Installation', stop.place) });
    });
    if (!p.alive && p.death.date) events.push({ t: p.death.date.t, text: text('Décès', p.death.place) });
  }
  return events.sort((a, b) => a.t - b.t);
}

// ─── Carte ──────────────────────────────────────────────────────────────────

const label = (className, text) => L.divIcon({ className, iconSize: [0, 0], html: `<span>${escapeHTML(text)}</span>` });

async function createMap(entries, family) {
  const map = L.map('map', {
    zoomControl: false, attributionControl: false,
    zoomSnap: 0.25, zoomDelta: 0.5, wheelPxPerZoomLevel: 90, minZoom: 4, maxZoom: 11,
    maxBounds: [[27, -25], [72, 45]], maxBoundsViscosity: 0.9,
  });
  L.control.zoom({ position: 'topright', zoomInTitle: 'Zoomer', zoomOutTitle: 'Dézoomer' }).addTo(map);
  for (const [name, zIndex] of [['land', 200], ['labels', 350]]) {
    const pane = map.createPane(name);
    pane.style.zIndex = zIndex;
    pane.style.pointerEvents = 'none';
  }

  const stops = entries.flatMap(e => e.track.stops);
  const bounds = L.latLngBounds(stops.map(s => s.ll));
  // Une famille très localisée garde tout de même un peu de contexte autour d'elle.
  const c = bounds.getCenter();
  bounds.extend([c.lat - 2.2, c.lng - 4]).extend([c.lat + 2.2, c.lng + 4]);
  map.fitBounds(bounds.pad(0.06), {
    paddingTopLeft: [50, 90], paddingBottomRight: [50, 170], animate: false,
  });

  if (family.map.tiles) {
    // Fond de carte externe, si « map.tiles » est renseigné dans le fichier de configuration.
    L.control.attribution({ prefix: false, position: 'bottomright' }).addTo(map);
    L.tileLayer(family.map.tiles, { attribution: family.map.attribution ?? '' }).addTo(map);
  } else {
    // Fond par défaut : contours des pays (Natural Earth), dessinés localement.
    try {
      const geo = await (await fetch('assets/europe.geo.json')).json();
      L.geoJSON(geo, {
        pane: 'land', renderer: L.svg({ pane: 'land', padding: 1 }), interactive: false,
        style: { className: 'land', weight: 1 },
      }).addTo(map);
      for (const { properties: c } of geo.features) {
        if (!c.label) continue;
        L.marker(c.label, { pane: 'labels', interactive: false, keyboard: false, icon: label(`country-label rank-${c.rank}`, c.name) }).addTo(map);
      }
    } catch (err) {
      console.warn('[carte] Fond de carte indisponible :', err);
    }
  }

  // Les villes citées dans la vie des personnes.
  const cities = [...new Map(stops.filter(s => s.place).map(s => [s.place, s.ll]))].map(([name, ll]) => ({
    name, ll,
    weight: stops.filter(s => s.place === name).length,
    el: L.marker(ll, { pane: 'labels', interactive: false, keyboard: false, icon: label('city-label', name) })
      .addTo(map).getElement(),
  })).sort((a, b) => b.weight - a.weight);

  const onZoom = () => {
    map.getContainer().classList.toggle('zoom-far', map.getZoom() < 5.5);
    // Quand deux noms de villes se chevauchent, seul le lieu le plus fréquenté garde le sien.
    const placed = [];
    for (const c of cities) {
      const pt = map.latLngToContainerPoint(c.ll);
      const box = { l: pt.x - 6, r: pt.x + 16 + c.name.length * 7.2, t: pt.y - 10, b: pt.y + 10 };
      const crowded = placed.some(o => box.l < o.r && box.r > o.l && box.t < o.b && box.b > o.t);
      c.el.classList.toggle('crowded', crowded);
      if (!crowded) placed.push(box);
    }
  };
  map.on('zoomend', onZoom);
  onZoom();
  return map;
}

function addPerson(map, entry, accent) {
  const { p, track } = entry;
  entry.trail = track.travels
    ? L.polyline([], { color: accent, weight: 1.6, opacity: 0, lineCap: 'round', interactive: false, smoothFactor: 0 }).addTo(map)
    : null;
  entry.marker = L.marker(track.stops[0].ll, {
    icon: L.divIcon({
      className: 'pin',
      iconSize: [0, 0],
      html: `<div class="pin-offset">
        <div class="pin-body"><span class="pin-pulse"></span>${avatarHTML(p)}</div>
        <span class="pin-label">${escapeHTML(p.name)}</span>
      </div>`,
    }),
    keyboard: false, riseOnHover: true,
  }).addTo(map);
  entry.el = entry.marker.getElement();
  entry.offsetEl = entry.el.querySelector('.pin-offset');
  entry.state = 'unborn';
  entry.ox = entry.oy = 0;
}

/** Les n cases d'un nid d'abeilles les plus proches de son centre, recentrées sur leur milieu. */
const honeycombs = new Map();
function honeycomb(n) {
  if (honeycombs.has(n)) return honeycombs.get(n);
  let rings = 0;
  while (1 + 3 * rings * (rings + 1) < n) rings++;
  const cells = [];
  for (let q = -rings; q <= rings; q++) {
    for (let r = Math.max(-rings, -q - rings); r <= Math.min(rings, -q + rings); r++) {
      const x = q + r / 2, y = r * Math.sqrt(3) / 2;
      cells.push({ x, y, d: Math.round((x * x + y * y) * 1e6), a: (Math.atan2(y, x) + 2 * Math.PI) % (2 * Math.PI) });
    }
  }
  const picked = cells.sort((u, v) => u.d - v.d || u.a - v.a).slice(0, n);
  const mx = picked.reduce((s, c) => s + c.x, 0) / n, my = picked.reduce((s, c) => s + c.y, 0) / n;
  const centred = picked.map(c => ({ x: c.x - mx, y: c.y - my }));
  honeycombs.set(n, centred);
  return centred;
}

/**
 * Serre en grappe, sur leur lieu, les portraits qui se superposent à l'écran. La
 * grappe flotte juste au-dessus du point pour que le nom de la ville reste lisible ;
 * au-delà de sept portraits ils se chevauchent un peu, pour ne pas s'en éloigner.
 */
function spread(map, alive) {
  const lift = -(PIN / 2 + 9);
  const clusters = [];
  for (const e of alive) {
    e.pt = map.latLngToContainerPoint(e.pos.ll);
    const c = clusters.find(c => Math.hypot(c.x - e.pt.x, c.y - e.pt.y) < PIN * 0.8);
    if (c) c.items.push(e); else clusters.push({ x: e.pt.x, y: e.pt.y, items: [e] });
  }
  for (const c of clusters) {
    const n = c.items.length;
    if (n === 1) { c.items[0].tx = 0; c.items[0].ty = lift; continue; }
    const gap = Math.max(PIN * 0.62, (PIN + 2) * Math.min(1, Math.sqrt(7 / n)));
    const cx = c.items.reduce((s, e) => s + e.pt.x, 0) / n;
    const cy = c.items.reduce((s, e) => s + e.pt.y, 0) / n + lift;
    const cells = honeycomb(n);
    c.items.forEach((e, i) => {
      e.tx = cx + cells[i].x * gap - e.pt.x;
      e.ty = cy + cells[i].y * gap - e.pt.y;
    });
  }
}

// ─── Démarrage ──────────────────────────────────────────────────────────────

async function main() {
  const family = await loadFamily();
  const now = nowAsYear();
  const entries = family.people
    .map(p => ({ p, track: buildTrack(p) }))
    .filter(e => e.track)
    .sort((a, b) => a.track.start - b.track.start);

  if (!entries.length) {
    return showFatal('Aucune personne à placer : il faut une date et un lieu de naissance (présent dans « places »).');
  }

  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#a65a3c';
  const map = await createMap(entries, family);
  entries.forEach(e => addPerson(map, e, accent));
  const byId = new Map(entries.map(e => [e.p.id, e]));
  const events = buildEvents(entries, family);

  const tMin = Math.floor(entries[0].track.start) - 1;
  const tMax = now;
  let t = tMin, playing = false, speed = 0, selected = null;

  // ── Frise ──
  const $ = id => document.getElementById(id);
  const scrub = $('tl-scrub'), yearEl = $('tl-year'), playBtn = $('tl-play'), speedBtn = $('tl-speed');
  const eventEl = $('tl-event'), countEl = $('tl-count');
  scrub.min = tMin; scrub.max = tMax; scrub.value = t;

  const span = tMax - tMin;
  const step = [5, 10, 20, 25, 50, 100].find(s => span / s <= 9) ?? 200;
  for (let y = Math.ceil(tMin / step) * step; y <= tMax; y += step) {
    const tick = document.createElement('span');
    tick.textContent = y;
    tick.style.left = `${((y - tMin) / span) * 100}%`;
    $('tl-ticks').append(tick);
  }

  function setPlaying(value) {
    playing = value;
    if (playing && t >= tMax) t = tMin;
    document.body.classList.toggle('playing', playing);
    playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Lecture');
  }
  playBtn.addEventListener('click', () => setPlaying(!playing));
  speedBtn.addEventListener('click', () => {
    speed = (speed + 1) % SPEEDS.length;
    speedBtn.textContent = `×${SPEEDS[speed]}`;
  });
  scrub.addEventListener('input', () => { t = +scrub.value; });
  document.addEventListener('keydown', e => {
    if (e.target.closest?.('button, input, select, textarea, a, dialog')) return;
    if (e.key === ' ') { e.preventDefault(); setPlaying(!playing); }
    if (e.key === 'ArrowRight') t = clamp(t + 1, tMin, tMax);
    if (e.key === 'ArrowLeft') t = clamp(t - 1, tMin, tMax);
  });

  // ── Fiche ──
  const panel = createPanel(family, {
    link: { href: 'index.html', label: 'Voir dans l\'arbre' },
    onOpen: p => {
      selected = byId.get(p.id) ?? null;
      entries.forEach(e => {
        e.el.classList.toggle('selected', e === selected);
        e.marker.setZIndexOffset(e === selected ? 1000 : 0);
      });
      if (!selected) return;
      // Personne absente à la date affichée : on se place à sa naissance.
      if (t < selected.track.start || t > selected.track.end) {
        setPlaying(false);
        t = selected.track.start + 0.02;
      }
      const ll = locate(selected.track, t).ll;
      if (!map.getBounds().pad(-0.15).contains(ll)) map.panTo(ll);
    },
    onClose: () => {
      selected = null;
      entries.forEach(e => { e.el.classList.remove('selected'); e.marker.setZIndexOffset(0); });
    },
  });
  entries.forEach(e => e.marker.on('click', () => panel.open(e.p.id)));
  map.on('click', () => panel.close());

  // ── Boucle d'animation ──
  let shownEvent = null, shownYear = null, shownCount = null;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  function trailStyle(e) {
    if (e.state === 'unborn') return { opacity: 0 };
    if (e === selected) return { opacity: 0.95, weight: 2.4 };
    return e.state === 'alive' ? { opacity: 0.6, weight: 1.6 } : { opacity: 0.2, weight: 1.2 };
  }

  function update(dt) {
    const alive = [];
    // Un trajet ne dure qu'un instant sur la frise : le portrait le parcourt à son rythme.
    const glide = 1 - Math.exp(-dt * GLIDE);
    const follow = (e, target) => {
      const s = e.s == null || Math.abs(target - e.s) < 0.002 ? target : e.s + (target - e.s) * glide;
      if (s === e.s) return false;
      e.s = s;
      e.pos = pointAt(e.track, s);
      e.marker.setLatLng(e.pos.ll);
      return true;
    };
    for (const e of entries) {
      const state = t < e.track.start ? 'unborn' : t > e.track.end ? 'dead' : 'alive';
      const changed = state !== e.state;
      if (changed) {
        // On ne glisse que dans la continuité d'une vie, pas après un saut dans la frise.
        if (state !== 'dead' || e.state !== 'alive') e.s = null;
        e.fresh = state === 'alive';
        // L'onde de naissance n'accompagne que la lecture, pas les sauts dans la frise.
        e.el.classList.toggle('born', playing && state === 'alive' && e.state === 'unborn');
        e.state = state;
        e.el.classList.toggle('alive', state === 'alive');
        if (e.trail && state !== 'alive') e.trail.setLatLngs(state === 'dead' ? trailPoints(e.track) : []);
      }
      if (state === 'alive') {
        if (follow(e, progress(e.track, t))) e.trail?.setLatLngs(trailPoints(e.track, e.pos));
        alive.push(e);
      } else if (state === 'dead' && e.s != null) {
        // Dernier trajet interrompu par le décès : le portrait l'achève en s'effaçant.
        follow(e, e.track.legs.length);
      }
      if (e.trail) {
        const style = trailStyle(e);
        const key = `${style.opacity}/${style.weight}`;
        if (key !== e.trailKey) { e.trailKey = key; e.trail.setStyle(style); }
      }
    }

    spread(map, alive);
    const k = 1 - Math.exp(-dt * 9);
    for (const e of alive) {
      // Un nouveau-né apparaît directement à sa place, sans glisser depuis le centre.
      if (e.fresh) { e.ox = e.tx; e.oy = e.ty; e.fresh = false; }
      e.ox += (e.tx - e.ox) * k;
      e.oy += (e.ty - e.oy) * k;
      const transform = `translate(${e.ox.toFixed(1)}px, ${e.oy.toFixed(1)}px)`;
      if (transform !== e.transform) { e.transform = transform; e.offsetEl.style.transform = transform; }
    }

    const year = Math.floor(t);
    if (year !== shownYear) { shownYear = year; yearEl.textContent = year; }
    if (alive.length !== shownCount) {
      shownCount = alive.length;
      countEl.textContent = shownCount ? `${shownCount} ${shownCount > 1 ? 'personnes' : 'personne'} en vie` : '';
    }
    scrub.value = t;
    scrub.style.setProperty('--p', `${((t - tMin) / span) * 100}%`);

    let current = null;
    for (const ev of events) { if (ev.t > t) break; current = ev; }
    if (current && t - current.t > EVENT_LINGER) current = null;
    if (current !== shownEvent) {
      shownEvent = current;
      eventEl.classList.toggle('empty', !current);
      if (current) {
        eventEl.innerHTML = `<span>${Math.floor(current.t)}</span>${escapeHTML(current.text)}`;
        if (!reducedMotion) {
          eventEl.animate([{ opacity: 0, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }],
            { duration: 450, easing: 'ease-out' });
        }
      }
    }
  }

  let lastTs = null;
  function frame(ts) {
    const dt = lastTs == null ? 0 : Math.min(0.1, (ts - lastTs) / 1000);
    lastTs = ts;
    if (playing) {
      t += dt * (span / FULL_RUN_SECONDS) * SPEEDS[speed];
      if (t >= tMax) { t = tMax; setPlaying(false); }
    }
    update(dt || 1);
    requestAnimationFrame(frame);
  }

  // carte.html?t=1950 ouvre la carte figée sur une année ; carte.html#id sur une personne.
  const wanted = parseFloat(new URLSearchParams(location.search).get('t'));
  document.body.classList.add('ready');
  if (panel.hashId) panel.open(panel.hashId);
  else if (Number.isFinite(wanted)) t = clamp(wanted, tMin, tMax);
  else setPlaying(true);
  requestAnimationFrame(frame);
}

main().catch(err => { console.error(err); showFatal(err.message); });
