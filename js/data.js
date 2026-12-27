// Chargement et normalisation de data/family.yaml — partagé par l'arbre et la carte.

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet',
  'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** Durée de vie supposée quand une personne est manifestement décédée sans date connue. */
const ASSUMED_LIFESPAN = 75;
const MAX_PLAUSIBLE_AGE = 105;

export function nowAsYear() {
  const d = new Date();
  const start = new Date(d.getFullYear(), 0, 1);
  return d.getFullYear() + (d - start) / (365.25 * 864e5);
}

export function escapeHTML(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Une valeur vide, « - » ou « ? » signifie « inconnu ». */
export const known = v => (v == null || ['', '-', '?'].includes(String(v).trim()) ? null : v);

/** Accepte 1898, "1898", "1898-05" ou "1898-05-06". `end` place une année seule en fin d'année. */
function parseDate(value, end = false) {
  if (known(value) == null) return null;
  const m = String(value).trim().match(/^(\d{3,4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/);
  if (!m) return null;
  const year = +m[1];
  const month = m[2] ? Math.min(12, Math.max(1, +m[2])) : null;
  const day = m[3] ? Math.min(31, Math.max(1, +m[3])) : null;
  let t = year;
  if (month) t += (month - 1) / 12 + ((day ?? (end ? 28 : 1)) - 1) / 365;
  else if (end) t += 0.99;
  return { year, month, day, t };
}

export function formatDate(d) {
  if (!d) return 'Date inconnue';
  if (d.day) return `${d.day === 1 ? '1er' : d.day} ${MONTHS[d.month - 1]} ${d.year}`;
  if (d.month) return `${MONTHS[d.month - 1]} ${d.year}`;
  return String(d.year);
}

/** Âge entre deux dates ; `exact` indique si le jour était connu des deux côtés. */
export function ageBetween(from, to) {
  if (!from || !to) return null;
  const exact = !!(from.month && to.month);
  let age = to.year - from.year;
  if (exact && (to.month < from.month || (to.month === from.month && (to.day ?? 1) < (from.day ?? 1)))) age--;
  return { age, exact };
}

export function today() {
  const d = new Date();
  return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), t: nowAsYear() };
}

/** « 1898 – 1971 » pour une personne décédée, « 1982 » pour une personne en vie. */
export function lifeLabel(p) {
  const b = p.birth?.date?.year;
  if (p.alive) return b ? String(b) : '';
  const d = p.death?.date?.year;
  if (b && d) return `${b} – ${d}`;
  if (b) return `${b} – ?`;
  return d ? `? – ${d}` : '';
}

/**
 * Portraits utilisés pour les personnes sans photo : un pour les hommes, un pour
 * les femmes (champ « sex »), un neutre sinon. Modifiables via « defaultPhoto ».
 */
const defaultPhotos = { M: 'assets/portrait-homme.svg', F: 'assets/portrait-femme.svg', other: 'assets/portrait.svg' };
// Fiches pas encore vérifiées (« verified: false ») : mêmes silhouettes, autres couleurs.
const unverifiedPhotos = {
  M: 'assets/portrait-homme-a-verifier.svg', F: 'assets/portrait-femme-a-verifier.svg', other: 'assets/portrait-a-verifier.svg',
};

export function readSex(value) {
  const s = String(value ?? '').trim().toLowerCase();
  if (/^(m|h|homme|masculin|male)$/.test(s)) return 'M';
  if (/^(f|femme|féminin|feminin|female)$/.test(s)) return 'F';
  return null;
}

export function avatarHTML(p, extraClass = '') {
  const set = p.unverified ? unverifiedPhotos : defaultPhotos;
  const fallback = set[p.sex] ?? set.other;
  return `<span class="avatar ${extraClass}" data-initials="${escapeHTML(p.initials)}">` +
    `<img src="${escapeHTML(p.photo ?? fallback)}" data-default="${escapeHTML(fallback)}" alt="" draggable="false" loading="lazy"></span>`;
}

// Photo introuvable : on se rabat sur le portrait par défaut, puis sur les initiales placées dessous.
document.addEventListener('error', e => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.closest('.avatar')) return;
  if (img.dataset.fallback || !img.dataset.default) return img.remove();
  img.dataset.fallback = 'true';
  img.src = img.dataset.default;
}, true);

function splitName(raw) {
  if (raw.firstName || raw.lastName) {
    return { firstName: String(raw.firstName ?? '').trim(), lastName: String(raw.lastName ?? '').trim() };
  }
  // Surnoms et variantes — "Kristes", (ou Klien), « , Johanns » — sont mis de côté.
  const notes = [];
  let text = String(raw.name ?? raw.id ?? '')
    .replace(/"([^"]+)"|«\s*([^»]+?)\s*»/g, (_, a, b) => { notes.push(`« ${a ?? b} »`); return ' '; })
    .replace(/\(([^)]+)\)/g, (_, a) => { notes.push(a.trim()); return ' '; });
  const comma = text.indexOf(',');
  if (comma > 0) {
    notes.push(text.slice(comma + 1).trim());
    text = text.slice(0, comma);
  }
  const alias = notes.filter(Boolean).join(' · ');
  // Le dernier mot est le nom de famille, précédé de ses particules éventuelles.
  const words = text.trim().split(/\s+/);
  if (words.length < 2) return { firstName: words[0], lastName: '', alias };
  let i = words.length - 1;
  while (i > 1 && PARTICLES.has(words[i - 1].toLowerCase())) i--;
  return { firstName: words.slice(0, i).join(' '), lastName: words.slice(i).join(' '), alias };
}

/** Étapes de vie : [{ 1979: Vif }, …], { 1979: Vif, 1991: Moirans } ou [{ year: 1979, place: Vif }, …]. */
export function readMoves(raw) {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : [];
  return list.flatMap(m => {
    if (!m || typeof m !== 'object') return [];
    if ('place' in m) return [{ date: m.year ?? m.date, place: m.place }];
    return Object.entries(m).map(([date, place]) => ({ date, place }));
  });
}

/**
 * Photos déposées dans photos/ et nommées d'après l'identifiant de la personne,
 * sans avoir à les déclarer dans le fichier : photos/12.jpg est le portrait de
 * la personne 12, photos/12-2.jpg, photos/12-3.jpg… ses autres photos.
 * Remplit `p.photos` (portrait en premier) et `p.photo`.
 */
async function findPhotos(people) {
  const EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp'];
  const ids = new Set(people.map(p => p.id));
  const found = new Map();          // id → [[rang, url], …]
  let listed = false;
  try {
    // Le serveur local renvoie la liste des fichiers du dossier.
    const res = await fetch('photos/', { cache: 'no-cache' });
    const html = res.ok ? await res.text() : '';
    listed = /index of|directory listing/i.test(html);
    for (const [, href] of html.matchAll(/href="([^"?#]+)"/g)) {
      const file = decodeURIComponent(href.split('/').pop());
      const m = file.match(/^(.+)\.(jpe?g|png|webp|gif|avif)$/i);
      if (!m) continue;
      // « 12-3 » : troisième photo de la personne 12 — sauf si quelqu'un porte cet identifiant.
      const extra = ids.has(m[1]) ? null : m[1].match(/^(.+)-(\d+)$/);
      const [id, rank] = extra ? [extra[1], Number(extra[2])] : [m[1], 1];
      if (!found.has(id)) found.set(id, []);
      found.get(id).push([rank, `photos/${encodeURIComponent(file)}`]);
    }
  } catch { /* pas de liste : on essaie les noms un à un ci-dessous */ }

  let byId = {};
  if (found.size || listed) {
    for (const [id, list] of found) byId[id] = list.sort((a, b) => a[0] - b[0]).map(([, url]) => url);
  } else {
    // Hébergement qui ne liste pas les dossiers (GitHub Pages…) : on essaie les
    // extensions courantes, une fois par visite — le résultat est gardé pour l'autre page.
    let cached = null;
    try { cached = JSON.parse(sessionStorage.getItem('famille-photos-2')); } catch { /* stockage indisponible */ }
    if (!cached) {
      cached = {};
      const probe = async stem => {
        for (const ext of EXTENSIONS) {
          const url = `photos/${encodeURIComponent(stem)}.${ext}`;
          try { if ((await fetch(url, { method: 'HEAD' })).ok) return url; } catch { /* extension suivante */ }
        }
        return null;
      };
      await Promise.all(people.map(async p => {
        const list = [];
        const main = await probe(p.id);
        if (main) list.push(main);
        // Les photos suivantes sont numérotées sans trou : on s'arrête à la première absente.
        for (let n = 2; (main || p.photo) && n <= 30; n++) {
          const url = await probe(`${p.id}-${n}`);
          if (!url) break;
          list.push(url);
        }
        if (list.length) cached[p.id] = list;
      }));
      try { sessionStorage.setItem('famille-photos-2', JSON.stringify(cached)); } catch { /* idem */ }
    }
    byId = cached;
  }
  for (const p of people) {
    // Une photo indiquée dans le fichier reste le portrait ; celles du dossier suivent.
    p.photos = [...new Set([p.photo, ...(byId[p.id] ?? [])].filter(Boolean))];
    p.photo = p.photos[0] ?? null;
  }
}

const PARTICLES = new Set(['de', 'du', 'des', "d'", 'le', 'la', 'von', 'van', 'der', 'den', 'zu']);

// ─── Brouillon ──────────────────────────────────────────────────────────────
//
// Les fiches modifiées depuis la page restent dans le navigateur du visiteur
// (localStorage) et s'appliquent par-dessus le fichier publié, jusqu'à ce que
// celui-ci les contienne à son tour.

const DRAFT_KEY = 'famille-brouillon';

export function readDraft() {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY));
    if (d && typeof d === 'object') return { edits: d.edits ?? {}, places: d.places ?? {} };
  } catch { /* stockage indisponible ou brouillon illisible */ }
  return { edits: {}, places: {} };
}

export function writeDraft(draft) {
  try {
    if (Object.keys(draft.edits).length) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else localStorage.removeItem(DRAFT_KEY);
  } catch { /* stockage indisponible */ }
}

/** Forme d'une fiche indépendante de l'ordre des champs et du type des valeurs (1832 ou "1832"). */
export function canon(v) {
  if (v == null) return null;
  if (Array.isArray(v)) return v.map(canon);
  if (typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])]));
  return String(v);
}

function applyDraft(raw) {
  const draft = readDraft();
  const upstream = new Map((raw.people ?? []).filter(r => r && r.id != null).map(r => [String(r.id), r]));
  let stale = false;
  // Une fiche que le fichier publié a changée depuis (modification intégrée, ou autre) n'est plus à jour.
  for (const [id, edit] of Object.entries(draft.edits)) {
    if (JSON.stringify(canon(upstream.get(id))) !== JSON.stringify(edit.base ?? null)) {
      delete draft.edits[id];
      stale = true;
    }
  }
  for (const name of Object.keys(draft.places)) {
    if (name in (raw.places ?? {})) { delete draft.places[name]; stale = true; }
  }
  if (stale) writeDraft(draft);

  const people = (raw.people ?? []).map(r => (r && r.id != null && draft.edits[String(r.id)]?.record) || r);
  for (const [id, edit] of Object.entries(draft.edits)) if (!upstream.has(id)) people.push(edit.record);
  const places = { ...(raw.places ?? {}) };
  for (const [name, coords] of Object.entries(draft.places)) if (coords) places[name] = coords;
  return { data: { ...raw, people, places }, upstream, edited: new Set(Object.keys(draft.edits)) };
}

function normalize(raw) {
  const places = new Map();
  for (const [name, coords] of Object.entries(raw.places ?? {})) {
    if (Array.isArray(coords) && coords.length >= 2 && coords.every(Number.isFinite)) {
      places.set(name, [coords[0], coords[1]]);
    } else console.warn(`[famille] Lieu « ${name} » : coordonnées attendues sous la forme [latitude, longitude].`);
  }
  const missingPlaces = new Set();
  const place = name => {
    if (known(name) == null) return { place: null, coords: null };
    const coords = places.get(String(name)) ?? null;
    if (!coords && !missingPlaces.has(name)) {
      missingPlaces.add(name);
      console.warn(`[famille] Lieu « ${name} » absent de la section « places » : il n'apparaîtra pas sur la carte.`);
    }
    return { place: String(name), coords };
  };

  const now = nowAsYear();
  const byId = new Map();
  const people = [];

  (raw.people ?? []).forEach((r, index) => {
    if (!r || r.id == null) return console.warn('[famille] Personne sans « id » ignorée :', r);
    const id = String(r.id);
    if (byId.has(id)) return console.warn(`[famille] Identifiant « ${id} » en double : seule la première personne est conservée.`);

    const { firstName, lastName, alias } = splitName(r);
    const birthDate = parseDate(r.birth?.date);
    const hasDeath = r.deceased === true || known(r.death?.date) != null || known(r.death?.place) != null;
    const tooOld = !hasDeath && birthDate && now - birthDate.t > MAX_PLAUSIBLE_AGE;
    const alive = !hasDeath && !tooOld;

    const person = {
      id, index, firstName, lastName, alias, raw: r,
      sex: readSex(r.sex ?? r.gender ?? r.sexe),
      name: [firstName, lastName].filter(Boolean).join(' '),
      initials: ((firstName[0] ?? '') + (lastName.replace(/^(de|du|von|van|le|la)\s+/i, '')[0] ?? '')).toUpperCase(),
      photo: known(r.photo) != null ? String(r.photo) : null,
      unverified: /^(false|no|non)$/i.test(String(r.verified ?? '').trim()),
      remarkable: /^(true|yes|oui)$/i.test(String(r.remarkable ?? '').trim()),
      sources: [].concat(r.source ?? r.sources ?? []).map(s => String(s).trim()).filter(s => known(s) != null),
      bio: known(r.bio) != null ? String(r.bio).trim() : '',
      birth: { date: birthDate, ...place(r.birth?.place) },
      death: alive ? null : { date: parseDate(r.death?.date, true), ...place(r.death?.place) },
      alive,
      wedding: r.wedding ? { date: parseDate(r.wedding.date), ...place(r.wedding.place) } : null,
      residence: known(r.residence?.place ?? r.residence) != null ? place(r.residence?.place ?? r.residence) : null,
      moves: readMoves(r.moves)
        .map(m => ({ date: parseDate(m.date), ...place(m.place) }))
        .filter(m => m.date && m.coords)
        .sort((a, b) => a.date.t - b.date.t),
      parents: [], partners: [], children: [],
      _parents: [].concat(r.parents ?? []).map(String),
      _partners: [].concat(r.partners ?? [], r.spouse ?? []).map(String),
    };
    // Borne de fin de vie utilisée par la carte.
    person.endT = alive ? now
      : person.death.date?.t ?? (birthDate ? Math.min(now, birthDate.t + ASSUMED_LIFESPAN) : null);

    byId.set(id, person);
    people.push(person);
  });

  const link = (list, other) => { if (!list.includes(other)) list.push(other); };
  for (const p of people) {
    for (const pid of p._parents) {
      const parent = byId.get(pid);
      if (!parent || parent === p) { console.warn(`[famille] ${p.id} : parent « ${pid} » introuvable.`); continue; }
      link(p.parents, parent);
      link(parent.children, p);
    }
    for (const sid of p._partners) {
      const partner = byId.get(sid);
      if (!partner || partner === p) { console.warn(`[famille] ${p.id} : conjoint « ${sid} » introuvable.`); continue; }
      link(p.partners, partner);
      link(partner.partners, p);
    }
  }
  // Deux personnes qui ont un enfant ensemble forment un couple, même sans « spouse ».
  for (const p of people) {
    if (p.parents.length === 2) {
      link(p.parents[0].partners, p.parents[1]);
      link(p.parents[1].partners, p.parents[0]);
    }
  }
  // Un mariage noté chez l'un des époux vaut pour les deux.
  for (const p of people) {
    if (!p.wedding || p.wedding.partner) continue;
    if (!p.wedding.date && !p.wedding.place) { p.wedding = null; continue; }
    const partner = byId.get(p._partners[0]) ?? p.partners[0];
    if (!partner) continue;
    p.wedding.partner = partner;
    partner.wedding ??= { ...p.wedding, partner: p };
  }
  for (const p of people) {
    delete p._parents;
    delete p._partners;
  }
  // Époux apparentés (mariages entre cousins, même éloignés) : on retient leurs
  // ancêtres communs les plus proches (« kin ») et on marque les filiations qui
  // relient chacun des deux à ces ancêtres (« kinLine »), colorées dans l'arbre.
  const ancestors = new Map();
  const ancestorsOf = (p, seen = new Set()) => {
    if (ancestors.has(p)) return ancestors.get(p);
    const set = new Set();
    if (!seen.has(p)) {
      seen.add(p);
      for (const parent of p.parents) {
        set.add(parent);
        for (const a of ancestorsOf(parent, seen)) set.add(a);
      }
    }
    ancestors.set(p, set);
    return set;
  };
  for (const p of people) {
    for (const partner of p.partners) {
      if (partner.index < p.index) continue;
      const [mine, theirs] = [ancestorsOf(p), ancestorsOf(partner)];
      if (mine.has(partner) || theirs.has(p)) continue;
      const common = [...mine].filter(a => theirs.has(a));
      if (!common.length) continue;
      const nearest = common.filter(a => !common.some(o => o !== a && ancestorsOf(o).has(a)));
      (p.kin ??= new Map()).set(partner, nearest);
      (partner.kin ??= new Map()).set(p, nearest);
      for (const c of new Set([p, partner, ...mine, ...theirs])) {
        if (!common.includes(c) && common.some(a => ancestorsOf(c).has(a))) c.kinLine = true;
      }
    }
  }
  const byBirth = (a, b) => (a.birth.date?.t ?? Infinity) - (b.birth.date?.t ?? Infinity) || a.index - b.index;
  for (const p of people) p.children.sort(byBirth);

  return {
    title: raw.title ? String(raw.title) : 'Notre famille',
    subtitle: raw.subtitle ? String(raw.subtitle) : '',
    map: raw.map ?? {},
    people, byId, places,
  };
}

export async function loadFamily(url = 'data/family.yaml') {
  let text;
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    text = await res.text();
  } catch (err) {
    throw new Error(location.protocol === 'file:'
      ? `Impossible de lire ${url} en ouvrant le fichier directement. Lancez un petit serveur local (voir README) puis ouvrez http://localhost:8000.`
      : `Impossible de charger ${url} (${err.message}).`);
  }
  let raw;
  try {
    // CORE_SCHEMA : les dates restent du texte, on les interprète nous-mêmes.
    raw = url.endsWith('.json') ? JSON.parse(text) : jsyaml.load(text, { schema: jsyaml.CORE_SCHEMA });
  } catch (err) {
    throw new Error(`Erreur de syntaxe dans ${url} : ${err.message}`);
  }
  raw ??= {};
  const { data, upstream, edited } = applyDraft(raw);
  const family = normalize(data);
  // Le fichier tel qu'il est publié, pour pouvoir en produire une version modifiée.
  family.source = { text, raw, byId: upstream };
  for (const p of family.people) p.edited = edited.has(p.id);
  // « defaultPhoto: chemin » remplace les trois portraits ; « defaultPhoto: { M: …, F: … } » un par un.
  const custom = raw?.defaultPhoto;
  if (custom && typeof custom === 'object') {
    for (const [key, path] of Object.entries(custom)) {
      if (known(path) != null) defaultPhotos[readSex(key) ?? 'other'] = String(path);
    }
  } else if (known(custom) != null) {
    defaultPhotos.M = defaultPhotos.F = defaultPhotos.other = String(custom);
  }
  await findPhotos(family.people);
  document.title = `${family.title} — ${document.title}`;
  document.querySelectorAll('[data-title]').forEach(el => { el.textContent = family.title; });
  document.querySelectorAll('[data-subtitle]').forEach(el => { el.textContent = family.subtitle; });
  return family;
}

export function showFatal(message) {
  const el = document.createElement('div');
  el.className = 'fatal';
  el.innerHTML = `<h2>Oups</h2><p>${escapeHTML(message)}</p>`;
  document.body.append(el);
}
