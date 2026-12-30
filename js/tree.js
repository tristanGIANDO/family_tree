// Page « Arbre » : mise en page de l'arbre, navigation (glisser / zoomer) et sélection.

import { loadFamily, showFatal, avatarHTML, escapeHTML, lifeLabel, fold } from './data.js';
import { createPanel } from './panel.js';

const NODE_W = 136;      // largeur réservée à une personne
const ROW_H = 232;       // hauteur d'une génération
const AVATAR = 84;       // diamètre du portrait
const NODE_H = 164;      // hauteur approximative portrait + nom + dates
const UNIT_GAP = 30;     // espace entre deux foyers voisins
const TREE_GAP = 70;     // espace entre deux lignées sans ancêtre commun
const PAD = 90;          // marge autour de l'arbre

// ─── Mise en page ───────────────────────────────────────────────────────────
//
// Les personnes sont regroupées en « foyers » (une personne et ses conjoints),
// reliés entre eux par les filiations. On part du foyer le plus central (celui
// qui a le plus d'ancêtres et de descendants connus) puis on assemble l'arbre
// de proche en proche : les enfants sous leurs parents, les parents de chaque
// conjoint au-dessus de lui, les frères et sœurs vers l'extérieur. Chaque bloc
// est glissé contre les autres jusqu'à ne plus rien chevaucher.

function buildUnits(people) {
  const unitOf = new Map();
  const units = [];
  for (const p of people) {
    if (unitOf.has(p)) continue;
    const unit = { members: [], ups: [], downs: [], kids: [], from: null, gen: 0 };
    const stack = [p];
    while (stack.length) {
      const q = stack.pop();
      if (unitOf.has(q)) continue;
      unitOf.set(q, unit);
      unit.members.push(q);
      stack.push(...q.partners);
    }
    unit.members.sort((a, b) => a.index - b.index);
    if (unit.members.length > 2) {
      // Unions multiples : la personne commune au centre, ses conjoints autour.
      const hub = unit.members.reduce((a, b) => (b.partners.length > a.partners.length ? b : a));
      const others = unit.members.filter(m => m !== hub);
      unit.members = [others[0], hub, ...others.slice(1)];
    }
    units.push(unit);
  }
  // Filiations entre foyers : `ups` vers les parents d'un membre, `downs` vers les enfants.
  for (const u of units) {
    for (const m of u.members) {
      const pu = m.parents.length ? unitOf.get(m.parents[0]) : null;
      if (!pu || pu === u) continue;
      if (!u.ups.some(e => e.unit === pu)) u.ups.push({ unit: pu, member: m });
      if (!pu.downs.some(e => e.unit === u)) pu.downs.push({ unit: u, member: m });
    }
  }
  return units;
}

/** Nombre de foyers atteints en ne suivant que les liens `key` (ancêtres ou descendants). */
function reach(u, key) {
  const seen = new Set([u]);
  const stack = [u];
  while (stack.length) {
    for (const e of stack.pop()[key]) {
      if (!seen.has(e.unit)) { seen.add(e.unit); stack.push(e.unit); }
    }
  }
  return seen.size - 1;
}

/**
 * Pour chaque ensemble de foyers reliés entre eux : choisit le foyer central,
 * déploie l'arbre à partir de lui et numérote les générations (une par ligne).
 */
function buildForest(units) {
  const seen = new Set();
  const roots = [];
  for (const start of units) {
    if (seen.has(start)) continue;
    const group = [start];
    seen.add(start);
    for (let i = 0; i < group.length; i++) {
      for (const e of [...group[i].ups, ...group[i].downs]) {
        if (!seen.has(e.unit)) { seen.add(e.unit); group.push(e.unit); }
      }
    }
    let root = group[0], best = -1;
    for (const u of group) {
      const score = reach(u, 'ups') + reach(u, 'downs');
      if (score > best) { best = score; root = u; }
    }
    const placed = new Set([root]);
    const queue = [root];
    for (let i = 0; i < queue.length; i++) {
      const u = queue[i];
      const visit = (e, kind) => {
        if (placed.has(e.unit)) return;
        placed.add(e.unit);
        e.unit.gen = u.gen + (kind === 'down' ? 1 : -1);
        e.unit.from = { kind: kind === 'down' ? 'above' : 'below', unit: u, member: e.member };
        u.kids.push({ kind, unit: e.unit, member: e.member });
        queue.push(e.unit);
      };
      u.downs.forEach(e => visit(e, 'down'));
      u.ups.forEach(e => visit(e, 'up'));
    }
    // Un ancêtre commun à deux branches de longueurs différentes (mariages entre
    // cousins éloignés) remonte jusqu'à se trouver au-dessus de tous ses enfants.
    for (let moved = true, guard = 0; moved && guard < 1000; guard++) {
      moved = false;
      for (const u of group) {
        for (const e of u.ups) {
          if (e.unit.gen >= u.gen) { e.unit.gen = u.gen - 1; moved = true; }
        }
      }
    }
    const top = Math.min(...group.map(u => u.gen));
    group.forEach(u => { u.gen -= top; });
    roots.push(root);
  }
  return roots;
}

// Place occupée par un bloc : pour chaque génération, une liste d'intervalles [gauche, droite].

function addOcc(target, occ, dx = 0) {
  for (const [g, list] of occ) {
    let t = target.get(g);
    if (!t) target.set(g, t = []);
    for (const [l, r] of list) t.push([l + dx, r + dx]);
  }
  return target;
}

/** Glisse `occ` depuis x dans la direction `dir` jusqu'à ne plus toucher `acc`. */
function slide(acc, occ, x, dir, gap = UNIT_GAP) {
  for (let guard = 0; guard < 5000; guard++) {
    let push = 0;
    for (const [g, list] of occ) {
      const others = acc.get(g);
      if (!others) continue;
      for (const [l, r] of list) {
        for (const [al, ar] of others) {
          if (l + x < ar + gap - 0.01 && r + x > al - gap + 0.01) {
            push = Math.max(push, dir > 0 ? ar + gap - (l + x) : r + x - (al - gap));
          }
        }
      }
    }
    if (!push) return x;
    x += dir * push;
  }
  return x;
}

function nearest(acc, occ, x) {
  const l = slide(acc, occ, x, -1), r = slide(acc, occ, x, 1);
  return x - l < r - x ? l : r;
}

function orient(u, flip = false) {
  if (flip) u.members.reverse();
  const n = u.members.length;
  u.x = new Map(u.members.map((m, i) => [m, (i - (n - 1) / 2) * NODE_W]));
  u.width = n * NODE_W;
}

const rowOf = (u, x = 0) => new Map([[u.gen, [[x - u.width / 2, x + u.width / 2]]]]);

/**
 * Dispose tout ce qui dépend du foyer `u` (hormis le foyer d'où l'on vient),
 * en coordonnées relatives au centre de `u`.
 */
function layoutBlock(u) {
  const born = p => p.birth.date?.t ?? Infinity;
  /** Abscisse, dans le foyer, du milieu des parents de `child`. */
  const anchor = child => {
    const xs = child.parents.filter(p => u.x.has(p)).map(p => u.x.get(p));
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
  };

  // 1. Les enfants, côte à côte. Si l'on arrive par un enfant, sa place est
  //    réservée à l'extrémité : ses frères et sœurs s'étendent vers l'extérieur.
  const items = u.kids.filter(k => k.kind === 'down').map(k => ({ unit: k.unit, child: k.member, rank: 0 }));
  let slot = null;
  if (u.from?.kind === 'below') {
    slot = { slot: u.from.unit, child: u.from.member, rank: -Math.sign(u.from.unit.x.get(u.from.member)) };
    items.push(slot);
  }
  for (const it of items) it.anchor = anchor(it.child);
  items.sort((a, b) => a.anchor - b.anchor || a.rank - b.rank || born(a.child) - born(b.child) || a.child.index - b.child.index);

  const packed = new Map(), real = new Map();
  let prev = null;
  items.forEach((it, i) => {
    let occ;
    if (it.slot) occ = rowOf(it.slot);
    else {
      const [a, b] = it.unit.members;
      if (it.unit.members.length === 2) {
        // L'enfant d'abord, son conjoint ensuite — sauf si la belle-famille est
        // connue et que le foyer est à gauche : elle se place alors à l'extérieur.
        const spouse = a === it.child ? b : a;
        const first = spouse.parents.length && items.length > 1 && i < items.length / 2 ? spouse : it.child;
        orient(it.unit, a !== first);
      } else orient(it.unit);
      layoutBlock(it.unit);
      occ = it.unit.occ;
    }
    it.dx = prev == null ? 0 : slide(packed, occ, prev, 1);
    prev = it.dx;
    addOcc(packed, occ, it.dx);
    if (!it.slot) addOcc(real, occ, it.dx);
    it.attach = it.dx + (it.slot ?? it.unit).x.get(it.child);
  });

  // 2. Le foyer se centre au-dessus de ses enfants (union par union).
  let center = 0;
  if (items.length) {
    const spans = new Map();
    for (const it of items) {
      const s = spans.get(it.anchor) ?? [Infinity, -Infinity];
      spans.set(it.anchor, [Math.min(s[0], it.attach), Math.max(s[1], it.attach)]);
    }
    center = [...spans].reduce((sum, [a, [l, r]]) => sum + (l + r) / 2 - a, 0) / spans.size;
    center = nearest(real, rowOf(u), center);
    items.forEach(it => { it.dx -= center; });
  }
  // Un enfant placé plusieurs lignes plus bas : la colonne par où descend son trait reste libre.
  const stems = new Map();
  for (const it of items) {
    for (let g = u.gen + 1; g < (it.slot ?? it.unit).gen; g++) {
      addOcc(stems, new Map([[g, [[it.anchor - NODE_W / 2, it.anchor + NODE_W / 2]]]]));
    }
  }
  const acc = addOcc(addOcc(addOcc(new Map(), real, -center), rowOf(u)), stems);
  if (slot) addOcc(acc, rowOf(slot.slot, slot.dx));
  if (u.from?.kind === 'above') {
    // Place réservée aux parents par lesquels on arrive, juste au-dessus de leur enfant.
    const xv = u.x.get(u.from.member);
    addOcc(acc, new Map([[u.gen - 1, [[xv - NODE_W, xv + NODE_W]]]]));
  }

  // 3. Les parents de chaque membre, au-dessus de lui ; deux ascendances
  //    voisines s'écartent de part et d'autre.
  const ups = u.kids.filter(k => k.kind === 'up').sort((a, b) => u.x.get(a.member) - u.x.get(b.member));
  const among = new Map();
  ups.forEach((k, i) => {
    orient(k.unit);
    layoutBlock(k.unit);
    k.ideal = -k.unit.slotX;
    k.dx = i ? slide(among, k.unit.occ, k.ideal, 1) : k.ideal;
    addOcc(among, k.unit.occ, k.dx);
  });
  const drift = ups.reduce((sum, k) => sum + k.dx - k.ideal, 0) / (ups.length || 1);
  ups.forEach((k, i) => {
    k.dx -= drift;
    k.dir = u.from?.kind === 'above' ? Math.sign(u.x.get(k.member) - u.x.get(u.from.member)) || 1
      : ups.length === 1 ? Math.sign(u.x.get(k.member))
      : i < ups.length / 2 ? -1 : 1;
  });
  const outward = [...ups.filter(k => k.dir > 0), ...ups.filter(k => k.dir < 0).reverse(), ...ups.filter(k => !k.dir)];
  for (const k of outward) {
    k.dx = k.dir ? slide(acc, k.unit.occ, k.dx, k.dir) : nearest(acc, k.unit.occ, k.dx);
    addOcc(acc, k.unit.occ, k.dx);
  }

  u.occ = addOcc(addOcc(addOcc(new Map(), real, -center), rowOf(u)), stems);
  ups.forEach(k => addOcc(u.occ, k.unit.occ, k.dx));
  u.slotX = slot ? slot.dx : 0;
  u.placed = [...items.filter(it => !it.slot), ...ups].map(k => ({ unit: k.unit, dx: k.dx }));
}

function layout(family) {
  const { people } = family;
  const units = buildUnits(people);
  const roots = buildForest(units);

  const all = new Map();
  let prev = null;
  for (const r of roots) {
    orient(r);
    layoutBlock(r);
    r.dx = prev == null ? 0 : slide(all, r.occ, prev, 1, TREE_GAP);
    prev = r.dx;
    addOcc(all, r.occ, r.dx);
  }
  const edges = [...all.values()].flat();
  const minX = Math.min(...edges.map(e => e[0]));
  const maxX = Math.max(...edges.map(e => e[1]));
  const place = (u, x) => {
    for (const m of u.members) {
      m.gen = u.gen;
      m.x = x + u.x.get(m) - minX + PAD;
      m.y = PAD + m.gen * ROW_H;
    }
    u.placed.forEach(c => place(c.unit, x + c.dx));
  };
  roots.forEach(r => place(r, r.dx));

  const maxGen = Math.max(...people.map(p => p.gen));
  const recent = people.filter(p => p.gen >= maxGen - 2);
  return {
    units,
    width: maxX - minX + PAD * 2,
    height: PAD * 2 + maxGen * ROW_H + NODE_H,
    // Point de départ de la vue : les générations les plus récentes.
    focusX: recent.reduce((s, p) => s + p.x, 0) / recent.length,
  };
}

// ─── Traits ─────────────────────────────────────────────────────────────────

function elbow(x1, y1, x2, y2, busY) {
  if (Math.abs(x2 - x1) < 1) return `M${x1},${y1}V${y2}`;
  const dir = Math.sign(x2 - x1);
  const r = Math.max(0, Math.min(14, Math.abs(x2 - x1) / 2, y2 - busY, busY - y1));
  return `M${x1},${y1}V${busY - r}Q${x1},${busY} ${x1 + dir * r},${busY}H${x2 - dir * r}Q${x2},${busY} ${x2},${busY + r}V${y2}`;
}

function buildLinks(family, units) {
  const paths = [];
  const cy = p => p.y + AVATAR / 2;

  // Couples
  for (const u of units) {
    for (let i = 0; i < u.members.length; i++) {
      for (const partner of u.members[i].partners) {
        const j = u.members.indexOf(partner);
        if (j <= i) continue;
        const [a, b] = [u.members[i], partner];
        const pad = j - i === 1 ? AVATAR / 2 + 7 : 0;
        const cls = a.kin?.has(b) ? 'link couple cousin' : 'link couple';
        paths.push({ d: `M${a.x + pad},${cy(a)}H${b.x - pad}`, cls, ids: [a.id, b.id] });
      }
    }
  }

  // Filiations : un tracé par enfant, regroupés par couple de parents.
  const families = new Map();
  for (const child of family.people) {
    if (!child.parents.length) continue;
    const key = child.parents.map(p => p.id).sort().join('+');
    if (!families.has(key)) families.set(key, { parents: child.parents, children: [] });
    families.get(key).children.push(child);
  }
  const groups = [...families.values()].map(f => {
    const [a, b] = f.parents;
    const from = b ? { x: (a.x + b.x) / 2, y: cy(a) } : { x: a.x, y: a.y + NODE_H };
    const xs = [from.x, ...f.children.map(c => c.x)];
    return { ...f, from, top: Math.min(...f.children.map(c => c.y)), l: Math.min(...xs), r: Math.max(...xs) };
  }).sort((p, q) => p.top - q.top || p.l - q.l);
  // Deux fratries dont les traits horizontaux se croiseraient passent à des hauteurs différentes.
  const rows = new Map();
  for (const f of groups) {
    const row = rows.get(f.top) ?? rows.set(f.top, []).get(f.top);
    f.level = 0;
    while (row.some(o => o.level === f.level && f.l < o.r + 18 && f.r > o.l - 18)) f.level++;
    row.push(f);
    const busY = f.top - 34 - f.level * 12;
    for (const child of f.children) {
      paths.push({
        d: elbow(f.from.x, f.from.y, child.x, child.y - 9, busY),
        cls: child.kinLine ? 'link descent cousin' : 'link descent',
        ids: [...f.parents.map(p => p.id), child.id],
        child,
      });
    }
  }
  // Les traits colorés (époux apparentés) passent au-dessus des autres.
  const cousin = l => l.cls.endsWith('cousin');
  return [...paths.filter(l => !cousin(l)), ...paths.filter(cousin)];
}

// ─── Rendu ──────────────────────────────────────────────────────────────────

// Grandes familles : derrière chaque membre, une tache de la couleur de sa
// famille ; les taches se rejoignent le long des filiations et entre conjoints.
// Couleur fondue dans une autre (le papier, ou l'encre pour les noms) : des teintes
// opaques, bien plus légères à dessiner que des calques transparents.
const PAPER = '#f6f2ea', INK = '#2a2622';
function blend(color, into, share) {
  const rgb = hex => { const m = /^#([0-9a-f]{6})$/i.exec(String(hex).trim()); return m && [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)); };
  const [a, b] = [rgb(color), rgb(into)];
  if (!a) return `color-mix(in srgb, ${color} ${Math.round(share * 100)}%, ${into})`;
  return `rgb(${a.map((v, i) => Math.round(b[i] + (v - b[i]) * share)).join(' ')})`;
}

function buildClans(family, units, links) {
  const shapes = new Map(family.clans.map(c => [c, []]));
  const TOP = 16, H = NODE_H + 26, INSET = 5, R = 36;
  for (const p of family.people) {
    if (!p.clan) continue;
    shapes.get(p.clan).push(`<rect x="${p.x - NODE_W / 2 + INSET}" y="${p.y - TOP}" width="${NODE_W - 2 * INSET}" height="${H}" rx="${R}"/>`);
  }
  for (const u of units) {
    for (let i = 1; i < u.members.length; i++) {
      const [a, b] = [u.members[i - 1], u.members[i]];
      if (!a.clan || a.clan !== b.clan) continue;
      shapes.get(a.clan).push(`<rect x="${a.x}" y="${a.y - TOP}" width="${b.x - a.x}" height="${H}"/>`);
    }
  }
  for (const l of links) {
    if (!l.child?.clan || !l.child.parents.some(q => q.clan === l.child.clan)) continue;
    shapes.get(l.child.clan).push(`<path d="${l.d}"/>`);
  }
  // Deux teintes par famille : de près, et plus franche pour la vue d'ensemble.
  const groups = family.clans.map(c => `<g class="clan" style="--near:${escapeHTML(blend(c.color, PAPER, c.crest ? 0.4 : 0.26))}; --far:${escapeHTML(blend(c.color, PAPER, c.crest ? 0.7 : 0.5))}">${shapes.get(c).join('')}</g>`);
  const shield = '<svg viewBox="0 0 24 28" aria-hidden="true"><path d="M2 2h20v11c0 7-4.5 11-10 13C6.500 24 2 20 2 13z" fill="currentColor" fill-opacity=".18" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 3v22M3 11h18" stroke="currentColor" stroke-width="1.6"/></svg>';
  const labels = family.clans.map(c => {
    // Le nom se pose au-dessus du plus ancien ancêtre (et de son conjoint, s'il est de la famille).
    const mates = [c.root, ...c.root.partners.filter(q => q.clan === c)];
    const x = mates.reduce((sum, q) => sum + q.x, 0) / mates.length;
    // … ou au-dessus de la belle-famille rattachée, quand elle est placée juste au-dessus.
    let top = c.root.y;
    while (c.people.some(q => q.y === top - ROW_H && Math.abs(q.x - x) < NODE_W * 2.5)) top -= ROW_H;
    const crest = c.crest === true ? shield : c.crest ? `<img src="${escapeHTML(c.crest)}" alt="">` : '';
    return `<div class="clan-label${c.crest ? ' crested' : ''}" style="left:${x}px; top:${top - TOP - 6}px; color:${escapeHTML(blend(c.color, INK, 0.62))}">${crest}<span>${escapeHTML(c.name)}</span></div>`;
  });
  return { groups, labels };
}

// Vus de loin, les noms de famille grossissent pour rester lisibles : ceux qui se
// chevaucheraient dans la vue d'ensemble montent d'un cran (« --lift »).
const LABEL_FAR = 13, LABEL_MIN = 24, LABEL_STEP = 1.15;   // px à l'écran, px sur l'arbre, en « em »

function liftLabels(viewport, canvas, size) {
  const labels = [...canvas.querySelectorAll('.clan-label')];
  const k = Math.min(1, viewport.clientWidth / size.width, viewport.clientHeight / size.height);
  const font = Math.max(LABEL_MIN, LABEL_FAR / k);
  const boxes = [];
  const items = labels.map(el => {
    const em = parseFloat(getComputedStyle(el).fontSize) || LABEL_MIN;
    return { el, x: parseFloat(el.style.left), y: parseFloat(el.style.top), w: el.offsetWidth / em * font };
  }).sort((a, b) => b.y - a.y || a.x - b.x);
  for (const it of items) {
    let lift = 0;
    const box = () => ({
      l: it.x - it.w / 2 - font * 0.4, r: it.x + it.w / 2 + font * 0.4,
      b: it.y - lift * LABEL_STEP * font, t: it.y - (lift + 1) * LABEL_STEP * font,
    });
    while (lift < 6 && boxes.some(o => box().l < o.r && box().r > o.l && box().t < o.b && box().b > o.t)) lift++;
    boxes.push(box());
    it.el.style.setProperty('--lift', lift);
  }
}

function renderTree(family, canvas) {
  const { units, width, height, focusX } = layout(family);
  const links = buildLinks(family, units);
  const clans = buildClans(family, units, links);
  // Seules les générations récentes, celles qu'on voit en arrivant, entrent en scène
  // (de la plus jeune à la plus ancienne) ; les autres sont déjà en place.
  const ENTER_ROWS = 6;
  const last = Math.max(...family.people.map(p => p.gen));

  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  canvas.innerHTML = `
    <svg class="links" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" aria-hidden="true">
      <g class="clans">${clans.groups.join('')}</g>
      ${links.map(l => `<path class="${l.cls}" d="${l.d}" data-ids="${escapeHTML(l.ids.join(' '))}"/>`).join('')}
    </svg>
    ${clans.labels.join('')}
    ${family.people.map(p => `
      <button class="person${p.remarkable ? ' remarkable' : ''}${last - p.gen <= ENTER_ROWS ? ' enter' : ''}" data-id="${escapeHTML(p.id)}"
              style="left:${p.x - NODE_W / 2}px; top:${p.y}px; width:${NODE_W}px; --d:${last - p.gen}">
        ${avatarHTML(p)}${p.uncertain ? '<span class="doubt" aria-label="Identité ou filiation incertaine">?</span>' : ''}
        <span class="person-name">${escapeHTML(p.firstName)}<small>${escapeHTML(p.lastName)}</small></span>
        <span class="person-life">${escapeHTML(lifeLabel(p))}</span>
      </button>`).join('')}`;
  return { width, height, focusX };
}

// ─── Navigation : glisser, zoomer, recentrer ────────────────────────────────

function createViewport(viewport, canvas, size) {
  const view = { x: 0, y: 0, k: 1 };
  const MIN_K = 0.03, MAX_K = 2.5, HOME_K = 0.55;
  const apply = () => {
    canvas.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`;
    canvas.style.setProperty('--k', view.k);     // les noms de famille gardent une taille lisible à l'écran
    canvas.classList.toggle('far', view.k < 0.3);   // vue d'ensemble : couleurs des familles plus franches
  };

  function animate() {
    canvas.classList.add('animating');
    clearTimeout(animate.timer);
    animate.timer = setTimeout(() => canvas.classList.remove('animating'), 700);
  }

  /** Zone visible, hors bandeau et fiche éventuellement ouverte. */
  function safeArea() {
    const panel = document.querySelector('.panel.open');
    const wide = matchMedia('(min-width: 800px)').matches;
    const right = panel && wide ? panel.offsetWidth : 0;
    const bottom = panel && !wide ? panel.offsetHeight : 0;
    return { left: 0, top: 80, right: viewport.clientWidth - right, bottom: viewport.clientHeight - bottom };
  }

  function fit(animated = false) {
    const area = safeArea();
    const w = area.right - area.left, h = area.bottom - area.top;
    view.k = Math.max(MIN_K, Math.min(1, w / size.width, h / size.height));
    view.x = area.left + (w - size.width * view.k) / 2;
    view.y = area.top + Math.max(0, (h - size.height * view.k) / 2);
    if (animated) animate();
    apply();
  }

  /** Vue de départ : tout l'arbre s'il reste lisible, sinon les générations les plus récentes. */
  function home() {
    fit();
    if (view.k >= HOME_K) return;
    const area = safeArea();
    const w = area.right - area.left;
    const clamp = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)));
    view.k = HOME_K;
    view.x = clamp(area.left + w / 2 - size.focusX * view.k, area.right - size.width * view.k, area.left);
    view.y = Math.min(area.top, area.bottom - size.height * view.k);
    apply();
  }

  function zoomAt(cx, cy, factor, animated = false) {
    const k = Math.max(MIN_K, Math.min(MAX_K, view.k * factor));
    view.x = cx - (cx - view.x) * (k / view.k);
    view.y = cy - (cy - view.y) * (k / view.k);
    view.k = k;
    if (animated) animate();
    apply();
  }

  /** Amène le point (x, y) de l'arbre dans la zone visible s'il n'y est pas déjà. */
  function reveal(x, y, margin = 110) {
    const area = safeArea();
    const sx = view.x + x * view.k, sy = view.y + y * view.k;
    if (sx > area.left + margin && sx < area.right - margin && sy > area.top + margin / 2 && sy < area.bottom - margin) return;
    view.x += (area.left + area.right) / 2 - sx;
    view.y += (area.top + area.bottom) / 2 - sy;
    animate();
    apply();
  }

  // Glisser (un doigt / souris) et pincer (deux doigts)
  const pointers = new Map();
  let dragged = false, last = null, pinch = null;
  viewport.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) { dragged = false; last = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY }; }
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) };
    }
  });
  window.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / pinch.d);
      pinch.d = d;
      dragged = true;
    } else if (pointers.size === 1 && last) {
      if (!dragged && Math.hypot(e.clientX - last.sx, e.clientY - last.sy) < 5) return;
      if (!dragged) { dragged = true; viewport.classList.add('dragging'); }
      view.x += e.clientX - last.x;
      view.y += e.clientY - last.y;
      last.x = e.clientX; last.y = e.clientY;
      canvas.classList.remove('animating');
      apply();
    }
  });
  const release = e => {
    if (!pointers.delete(e.pointerId)) return;
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 1) {
      const [p] = [...pointers.values()];
      last = { x: p.x, y: p.y, sx: p.x, sy: p.y };
    }
    if (pointers.size === 0) { last = null; viewport.classList.remove('dragging'); }
  };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  // Un glissement ne doit pas compter comme un clic sur une personne.
  viewport.addEventListener('click', e => {
    if (dragged) { e.stopPropagation(); e.preventDefault(); dragged = false; }
  }, true);

  viewport.addEventListener('wheel', e => {
    e.preventDefault();
    canvas.classList.remove('animating');
    zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)));
  }, { passive: false });

  const center = () => [viewport.clientWidth / 2, viewport.clientHeight / 2];
  return {
    fit, home, reveal,
    zoomIn: () => zoomAt(...center(), 1.3, true),
    zoomOut: () => zoomAt(...center(), 1 / 1.3, true),
  };
}

// ─── Démarrage ──────────────────────────────────────────────────────────────

function relatives(p) {
  const set = new Set([p, ...p.partners]);
  const up = q => q.parents.forEach(a => { if (!set.has(a)) { set.add(a); up(a); } });
  const down = q => q.children.forEach(c => { if (!set.has(c)) { set.add(c); down(c); } });
  up(p);
  down(p);
  return set;
}

// ─── Recherche ──────────────────────────────────────────────────────────────

function initSearch(family, open) {
  const input = document.getElementById('search');
  const list = document.getElementById('search-results');
  if (!input || !list) return;
  const index = family.people.map(p => ({ p, words: fold(`${p.name} ${p.alias ?? ''}`).split(/[^a-z0-9]+/).filter(Boolean) }));
  let results = [], active = 0;

  function search(query) {
    const tokens = fold(query).split(/[^a-z0-9]+/).filter(Boolean);
    if (!tokens.length) return [];
    const scored = [];
    for (const { p, words } of index) {
      let score = 0;
      for (const t of tokens) {
        const s = words.some(w => w === t) ? 3 : words.some(w => w.startsWith(t)) ? 2 : words.some(w => w.includes(t)) ? 1 : 0;
        if (!s) { score = 0; break; }
        score += s;
      }
      if (score) scored.push({ p, score });
    }
    // À score égal, les plus récents d'abord.
    return scored.sort((a, b) => b.score - a.score || (b.p.birth.date?.t ?? -Infinity) - (a.p.birth.date?.t ?? -Infinity) || a.p.index - b.p.index)
      .slice(0, 8).map(r => r.p);
  }
  function draw() {
    list.hidden = !input.value.trim();
    list.innerHTML = results.length
      ? results.map((p, i) => `<li role="option" aria-selected="${i === active}"><button type="button" data-id="${escapeHTML(p.id)}"${i === active ? ' class="active"' : ''}>
          ${avatarHTML(p)}<span>${escapeHTML(p.name)}<small>${escapeHTML([lifeLabel(p), p.alias].filter(Boolean).join(' · '))}</small></span></button></li>`).join('')
      : '<li class="search-empty">Personne à ce nom</li>';
  }
  function choose(p) {
    if (!p) return;
    input.value = '';
    results = [];
    list.hidden = true;
    input.blur();
    open(p.id);
  }
  input.addEventListener('input', () => { results = search(input.value); active = 0; draw(); });
  input.addEventListener('focus', () => { if (input.value.trim()) draw(); });
  input.addEventListener('blur', () => { list.hidden = true; });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!results.length) return;
      active = (active + (e.key === 'ArrowDown' ? 1 : results.length - 1)) % results.length;
      draw();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(results[active]);
    } else if (e.key === 'Escape') {
      input.value = '';
      input.blur();
    }
    e.stopPropagation();
  });
  // Le clic ne doit pas faire perdre le champ avant d'avoir choisi.
  list.addEventListener('pointerdown', e => e.preventDefault());
  list.addEventListener('click', e => {
    const item = e.target.closest('[data-id]');
    if (item) choose(family.byId.get(item.dataset.id));
  });
  // « / » : aller droit à la recherche.
  document.addEventListener('keydown', e => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^(input|textarea|select)$/i.test(e.target.tagName) || e.target.isContentEditable) return;
    e.preventDefault();
    input.focus();
  });
}

async function main() {
  const family = await loadFamily();
  const viewport = document.getElementById('viewport');
  const canvas = document.getElementById('canvas');

  if (!family.people.length) {
    return showFatal('Aucune personne dans data/family.yaml : ajoutez une entrée dans « people ».');
  }
  const size = renderTree(family, canvas);
  const nav = createViewport(viewport, canvas, size);
  liftLabels(viewport, canvas, size);
  window.addEventListener('resize', () => liftLabels(viewport, canvas, size));
  const nodes = new Map([...canvas.querySelectorAll('.person')].map(el => [el.dataset.id, el]));
  const paths = [...canvas.querySelectorAll('.link')];
  const legend = [
    family.people.some(p => p.remarkable) && '<span><i class="ring"></i>Histoire remarquable</span>',
    family.people.some(p => p.uncertain) && '<span><i class="doubt">?</i>Identité ou filiation incertaine</span>',
    paths.some(path => path.classList.contains('cousin')) && '<span><i></i>Époux apparentés (cousins)</span>',
  ].filter(Boolean);
  if (legend.length) document.body.insertAdjacentHTML('beforeend', `<p class="legend">${legend.join('')}</p>`);

  function highlight(p) {
    const kin = p ? relatives(p) : null;
    canvas.classList.toggle('has-selection', !!p);
    for (const [id, el] of nodes) {
      el.classList.toggle('selected', !!p && id === p.id);
      el.classList.toggle('related', !!kin && kin.has(family.byId.get(id)));
    }
    for (const path of paths) {
      const ids = path.dataset.ids.split(' ');
      path.classList.toggle('related', !!kin && ids.every(id => kin.has(family.byId.get(id))));
    }
  }

  const panel = createPanel(family, {
    link: { href: 'carte.html', label: 'Voir son parcours sur la carte' },
    onOpen: p => {
      highlight(p);
      // Laisse la fiche s'ouvrir avant de mesurer la place restante.
      requestAnimationFrame(() => nav.reveal(p.x, p.y + NODE_H / 2));
    },
    onClose: () => highlight(null),
  });

  canvas.addEventListener('click', e => {
    const node = e.target.closest('.person');
    if (node) panel.open(node.dataset.id);
  });
  viewport.addEventListener('click', e => { if (!e.target.closest('.person')) panel.close(); });

  initSearch(family, id => panel.open(id));

  document.getElementById('zoom-in').addEventListener('click', nav.zoomIn);
  document.getElementById('zoom-out').addEventListener('click', nav.zoomOut);
  document.getElementById('zoom-fit').addEventListener('click', () => nav.fit(true));
  window.addEventListener('resize', () => nav.home());

  nav.home();
  document.body.classList.add('ready');
  if (panel.hashId) panel.open(panel.hashId);
}

main().catch(err => { console.error(err); showFatal(err.message); });
