// Modification des fiches depuis la page.
//
// Rien n'est envoyé nulle part : les fiches modifiées restent dans le navigateur
// (voir « Brouillon » dans data.js). Le bouton « Télécharger family.yaml »
// produit le fichier complet, à transmettre à la personne qui publie le site.

import { escapeHTML, lifeLabel, known, readSex, readMoves, readDraft, writeDraft, canon } from './data.js';

const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const asId = v => (/^\d+$/.test(String(v)) ? Number(v) : String(v));

// ─── Lecture et écriture d'une fiche ────────────────────────────────────────

/** Valeurs du formulaire correspondant à une fiche du fichier. */
function readRecord(r = {}) {
  const text = v => (known(v) != null && typeof v !== 'object' ? String(v).trim() : '');
  const event = e => ({ date: text(e?.date), place: text(e?.place) });
  return {
    name: text(r.name) || [r.firstName, r.lastName].map(text).filter(Boolean).join(' '),
    sex: readSex(r.sex ?? r.gender ?? r.sexe) ?? '',
    birth: event(r.birth),
    death: event(r.death),
    deceased: r.deceased === true,
    wedding: event(r.wedding),
    parents: [].concat(r.parents ?? []).map(String),
    spouses: [].concat(r.partners ?? [], r.spouse ?? []).map(String),
    residence: text(r.residence?.place ?? r.residence),
    moves: readMoves(r.moves).map(m => ({ year: text(m.date), place: text(m.place) })),
    bio: text(r.bio),
  };
}

/** Fiche à écrire dans le fichier, à partir des valeurs du formulaire. Les champs non gérés sont conservés. */
function buildRecord(base, v, id) {
  const r = base ? JSON.parse(JSON.stringify(base)) : { id: asId(id) };
  const set = (key, value) => {
    if (value == null || value === '' || (Array.isArray(value) && !value.length)) delete r[key];
    else r[key] = value;
  };
  const event = e => (e.date || e.place ? { ...(e.date && { date: e.date }), ...(e.place && { place: e.place }) } : null);

  if (r.firstName == null && r.lastName == null) r.name = v.name;
  else if (v.name !== readRecord(r).name) { delete r.firstName; delete r.lastName; r.name = v.name; }
  delete r.gender; delete r.sexe;
  set('sex', v.sex);
  set('birth', event(v.birth));
  set('death', event(v.death));
  if (v.deceased && !r.death) r.deceased = true; else delete r.deceased;
  set('wedding', event(v.wedding));
  set('parents', v.parents.map(asId));
  delete r.partners;
  set('spouse', v.spouses.length === 1 ? asId(v.spouses[0]) : v.spouses.map(asId));
  set('residence', v.residence);
  set('moves', v.moves.map(m => ({ [m.year]: m.place })));
  set('bio', v.bio);
  return r;
}

/** « 6/5/1898 », « 05/1898 », « 1898-5-6 » → « 1898-05-06 » ; null si la date n'est pas comprise. */
function cleanDate(input) {
  const s = String(input ?? '').trim();
  if (!s) return '';
  let y, m, d, hit;
  if ((hit = s.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{3,4})$/))) [, d, m, y] = hit;
  else if ((hit = s.match(/^(\d{1,2})[/.](\d{3,4})$/))) [, m, y] = hit;
  else if ((hit = s.match(/^(\d{3,4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?$/))) [, y, m, d] = hit;
  else return null;
  if ((m && (+m < 1 || +m > 12)) || (d && (+d < 1 || +d > 31))) return null;
  return [y, m?.padStart(2, '0'), d?.padStart(2, '0')].filter(Boolean).join('-');
}

// ─── Formulaire ─────────────────────────────────────────────────────────────

/** Ordre alphabétique, sans tenir compte des accents ni des majuscules. */
const alpha = (a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base', numeric: true });

function personOptions(family, selected, self) {
  const people = family.people.filter(p => p !== self)
    // Par prénom : c'est par lui que commence chaque ligne de la liste.
    .sort((a, b) => alpha(a.firstName, b.firstName) || alpha(a.lastName, b.lastName) || alpha(a.id, b.id));
  return `<option value="">—</option>` + people.map(p => {
    const life = lifeLabel(p);
    return `<option value="${escapeHTML(p.id)}"${p.id === selected ? ' selected' : ''}>${escapeHTML(p.name)}${life ? ` (${escapeHTML(life)})` : ''} · n° ${escapeHTML(p.id)}</option>`;
  }).join('');
}

const removeButton = `<button type="button" class="row-remove" data-row-remove aria-label="Retirer cette ligne">
  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
</button>`;

const spouseRow = (family, self, id = '') => `<div class="edit-row">
  <select name="spouse" aria-label="Conjoint">${personOptions(family, id, self)}</select>${removeButton}
</div>`;

const moveRow = (m = { year: '', place: '' }) => `<div class="edit-row">
  <input name="moveYear" class="short" inputmode="numeric" placeholder="Année" aria-label="Année d'arrivée" value="${escapeHTML(m.year)}">
  <input name="movePlace" list="edit-places" placeholder="Lieu" aria-label="Lieu" value="${escapeHTML(m.place)}">${removeButton}
</div>`;

function nextId(family) {
  const ids = [...family.byId.keys(), ...family.source.byId.keys()].filter(id => /^\d+$/.test(id)).map(Number);
  return String(Math.max(0, ...ids) + 1);
}

/** Formulaire d'une personne existante, ou d'une nouvelle personne si `person` est absent. */
export function editFormHTML(family, person) {
  const id = person?.id ?? nextId(family);
  const v = readRecord(person?.raw);
  const event = (key, label, e, extra = '') => `<fieldset class="edit-group">
    <legend>${label}</legend>
    <div class="edit-row">
      <input name="${key}Date" class="date" placeholder="1898-05-06" aria-label="${label} : date" value="${escapeHTML(e.date)}">
      <input name="${key}Place" list="edit-places" placeholder="Lieu" aria-label="${label} : lieu" value="${escapeHTML(e.place)}">
    </div>${extra}
  </fieldset>`;
  const sexOption = (value, label) => `<option value="${value}"${v.sex === value ? ' selected' : ''}>${label}</option>`;
  const places = [...new Set([...Object.keys(family.source.raw.places ?? {}), ...Object.keys(readDraft().places)])]
    .sort(alpha);

  return `<form class="edit" novalidate data-id="${escapeHTML(id)}"${person ? '' : ' data-new'}>
    <h2 class="edit-title">${person ? 'Modifier la fiche' : 'Nouvelle personne'}</h2>
    <p class="edit-note">Les modifications restent dans ce navigateur. Pour qu'elles soient publiées, téléchargez ensuite le fichier et envoyez-le à la personne qui s'occupe du site. Une date peut s'écrire 1898, 1898-05 ou 1898-05-06.</p>

    <label class="edit-field"><span>Prénoms et nom</span>
      <input name="name" required autocomplete="off" placeholder="Maria Katarina Natter" value="${escapeHTML(v.name)}"></label>
    <label class="edit-field"><span>Portrait par défaut</span>
      <select name="sex">${sexOption('', '—')}${sexOption('F', 'Femme')}${sexOption('M', 'Homme')}</select></label>

    ${event('birth', 'Naissance', v.birth)}
    ${event('death', 'Décès', v.death, `<label class="edit-check"><input type="checkbox" name="deceased"${v.deceased ? ' checked' : ''}> Personne décédée, date et lieu inconnus</label>`)}
    ${event('wedding', 'Mariage', v.wedding)}

    <fieldset class="edit-group">
      <legend>Parents</legend>
      <select name="parent" aria-label="Premier parent">${personOptions(family, v.parents[0], person)}</select>
      <select name="parent" aria-label="Second parent">${personOptions(family, v.parents[1], person)}</select>
    </fieldset>

    <fieldset class="edit-group">
      <legend>Mariage avec</legend>
      <div data-rows="spouse">${v.spouses.map(s => spouseRow(family, person, s)).join('')}</div>
      <button type="button" class="edit-add" data-row-add="spouse">+ Ajouter un conjoint</button>
    </fieldset>

    <label class="edit-field"><span>Vit à <small>(personne en vie)</small></span>
      <input name="residence" list="edit-places" value="${escapeHTML(v.residence)}"></label>

    <fieldset class="edit-group">
      <legend>Étapes de vie <small>— année d'arrivée et lieu, pour la carte</small></legend>
      <div data-rows="move">${v.moves.map(moveRow).join('')}</div>
      <button type="button" class="edit-add" data-row-add="move">+ Ajouter une étape</button>
    </fieldset>

    <label class="edit-field"><span>Quelques mots sur la personne</span>
      <textarea name="bio" rows="5">${escapeHTML(v.bio)}</textarea></label>

    <p class="edit-note">Photos : à envoyer avec le fichier, nommées <strong>${escapeHTML(id)}.jpg</strong> pour le portrait, puis <strong>${escapeHTML(id)}-2.jpg</strong>, <strong>${escapeHTML(id)}-3.jpg</strong>… pour les suivantes.</p>
    <p class="edit-error" role="alert" hidden></p>

    <div class="edit-actions">
      <button type="submit" class="btn-primary">Enregistrer</button>
      <button type="button" class="btn-quiet" data-edit-cancel>Annuler</button>
    </div>
    ${person?.edited ? `<button type="button" class="edit-revert" data-edit-revert>${family.source.byId.has(id) ? 'Revenir à la fiche publiée' : 'Retirer cette personne'}</button>` : ''}
    <datalist id="edit-places">${places.map(n => `<option value="${escapeHTML(n)}">`).join('')}</datalist>
  </form>`;
}

/** Coordonnées d'un lieu d'après OpenStreetMap ; null si introuvable ou hors ligne. */
async function geocode(name) {
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=fr&q=${encodeURIComponent(name)}`;
    const [hit] = await (await fetch(url)).json();
    if (hit) return [Math.round(hit.lat * 1e4) / 1e4, Math.round(hit.lon * 1e4) / 1e4];
  } catch { /* le lieu sera à compléter à la main */ }
  return null;
}

function reloadOn(id) {
  history.replaceState(null, '', id ? `#${encodeURIComponent(id)}` : location.pathname + location.search);
  location.reload();
}

/**
 * Branche le formulaire affiché dans `container`.
 * @param options.onCancel  appelé quand la personne renonce à modifier
 */
export function bindEditForm(container, family, person, { onCancel } = {}) {
  const form = container.querySelector('form.edit');
  const id = form.dataset.id;
  const errorEl = form.querySelector('.edit-error');
  const fail = (message, field) => {
    errorEl.textContent = message;
    errorEl.hidden = false;
    field?.focus();
  };

  form.addEventListener('click', e => {
    const add = e.target.closest('[data-row-add]');
    if (add) {
      const rows = form.querySelector(`[data-rows="${add.dataset.rowAdd}"]`);
      rows.insertAdjacentHTML('beforeend', add.dataset.rowAdd === 'spouse' ? spouseRow(family, person) : moveRow());
      rows.lastElementChild.querySelector('select, input').focus();
    }
    e.target.closest('[data-row-remove]')?.closest('.edit-row').remove();
    if (e.target.closest('[data-edit-cancel]')) onCancel?.();
    if (e.target.closest('[data-edit-revert]')) {
      const draft = readDraft();
      delete draft.edits[id];
      writeDraft(draft);
      reloadOn(family.source.byId.has(id) ? id : null);
    }
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    errorEl.hidden = true;
    const draft = readDraft();
    const field = name => form.elements[name];
    const all = name => [...form.querySelectorAll(`[name="${name}"]`)];

    // Un lieu déjà connu garde son orthographe, quelle que soit la casse saisie.
    const knownPlaces = [...Object.keys(family.source.raw.places ?? {}), ...Object.keys(draft.places)];
    const place = input => {
      const typed = input.value.trim().replace(/\s+/g, ' ');
      return knownPlaces.find(n => n.toLowerCase() === typed.toLowerCase()) ?? typed;
    };
    const event = key => {
      const date = cleanDate(field(`${key}Date`).value);
      if (date == null) throw fail('Date non comprise. Écrivez-la sous la forme 1898, 1898-05 ou 1898-05-06 (ou 06/05/1898).', field(`${key}Date`));
      return { date, place: place(field(`${key}Place`)) };
    };

    let values;
    try {
      const name = field('name').value.trim().replace(/\s+/g, ' ');
      if (!name) throw fail('Indiquez au moins le nom de la personne.', field('name'));
      const years = all('moveYear'), wheres = all('movePlace');
      const moves = [];
      years.forEach((input, i) => {
        const year = cleanDate(input.value), where = place(wheres[i]);
        if (!input.value.trim() && !where) return;
        if (!year) throw fail('Chaque étape de vie a besoin d\'une année.', input);
        if (!where) throw fail('Chaque étape de vie a besoin d\'un lieu.', wheres[i]);
        moves.push({ year, place: where });
      });
      values = {
        name,
        sex: field('sex').value,
        birth: event('birth'),
        death: event('death'),
        deceased: field('deceased').checked,
        wedding: event('wedding'),
        parents: [...new Set(all('parent').map(s => s.value).filter(Boolean))],
        spouses: [...new Set(all('spouse').map(s => s.value).filter(Boolean))],
        residence: place(field('residence')),
        moves,
        // Un retour à la ligne sépare deux paragraphes.
        bio: field('bio').value.split(/\n+/).map(l => l.trim().replace(/\s+/g, ' ')).filter(Boolean).join('\n'),
      };
    } catch { return; }   // le message est déjà affiché par fail()

    const published = family.source.byId.get(id);
    const unchanged = base => base && JSON.stringify(readRecord(base)) === JSON.stringify(values);
    if (unchanged(published)) delete draft.edits[id];            // revenu à la fiche publiée
    else if (!unchanged(person?.raw)) {
      draft.edits[id] = { record: buildRecord(person?.raw, values, id), base: canon(published) };
    }

    // Les lieux nouveaux reçoivent des coordonnées, pour apparaître sur la carte.
    const cited = [values.birth.place, values.death.place, values.wedding.place, values.residence, ...values.moves.map(m => m.place)];
    const unknown = [...new Set(cited.filter(n => n && !knownPlaces.includes(n)))];
    if (unknown.length && draft.edits[id]) {
      const button = form.querySelector('[type="submit"]');
      button.disabled = true;
      button.textContent = 'Recherche des lieux…';
      for (const [i, name] of unknown.entries()) {
        if (i) await sleep(1100);   // le service demande au plus une recherche par seconde
        draft.places[name] = await geocode(name);
      }
    }
    writeDraft(draft);
    reloadOn(id);
  });
}

// ─── Fichier à télécharger ──────────────────────────────────────────────────

const COMMENT_COL = 30;
const core = () => ({ schema: jsyaml.CORE_SCHEMA });

/** Écrit la valeur telle quelle si YAML la relit à l'identique, entre guillemets sinon. */
function scalar(value, flow = false) {
  const s = String(value).trim();
  try {
    const back = jsyaml.load(flow ? `{ k: ${s} }` : `k: ${s}`, core());
    if (back && Object.keys(back).length === 1 && back.k != null && typeof back.k !== 'object' && String(back.k) === s) return s;
  } catch { /* guillemets */ }
  return JSON.stringify(s);
}

function wrap(text, width) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + word.length > width) { lines.push(line); line = word; }
    else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

const withNames = (line, ids, nameOf) => `${line.padEnd(COMMENT_COL)}# ${ids.map(nameOf).join(', ')}`;

/** Le bloc YAML d'une personne, dans la mise en forme du fichier. */
function renderBlock(r, nameOf) {
  const v = readRecord(r);
  const lines = [`  - id: ${r.id}`];
  if (r.firstName == null && r.lastName == null) lines.push(`    name: ${scalar(v.name)}`);
  else {
    if (known(r.firstName) != null) lines.push(`    firstName: ${scalar(r.firstName)}`);
    if (known(r.lastName) != null) lines.push(`    lastName: ${scalar(r.lastName)}`);
  }
  if (v.sex) lines.push(`    sex: ${v.sex}`);
  if (known(r.photo) != null) lines.push(`    photo: ${scalar(r.photo)}`);
  for (const key of ['birth', 'death', 'wedding']) {
    const parts = ['date', 'place'].filter(k => v[key][k]).map(k => `${k}: ${scalar(v[key][k], true)}`);
    if (parts.length) lines.push(`    ${key}: { ${parts.join(', ')} }`);
  }
  if (v.deceased && !v.death.date && !v.death.place) lines.push('    deceased: true');
  if (v.parents.length) lines.push(withNames(`    parents: [${v.parents.join(', ')}]`, v.parents, nameOf));
  if (v.spouses.length) {
    lines.push(withNames(`    spouse: ${v.spouses.length === 1 ? v.spouses[0] : `[${v.spouses.join(', ')}]`}`, v.spouses, nameOf));
  }
  if (v.residence) lines.push(`    residence: ${scalar(v.residence)}`);
  if (v.moves.length) {
    const steps = v.moves.map(m => `{ ${m.year}: ${scalar(m.place, true)} }`);
    const one = `    moves: [${steps.join(', ')}]`;
    if (one.length <= 100) lines.push(one);
    else lines.push('    moves:', ...steps.map(s => `      - ${s}`));
  }
  if (v.bio) {
    lines.push('    bio: >-');
    v.bio.split(/\n+/).forEach((paragraph, i) => {
      if (i) lines.push('');
      lines.push(...wrap(paragraph, 74).map(l => `      ${l}`));
    });
  }
  const handled = ['id', 'name', 'firstName', 'lastName', 'sex', 'gender', 'sexe', 'photo', 'birth', 'death', 'deceased',
    'wedding', 'parents', 'spouse', 'partners', 'residence', 'moves', 'bio'];
  for (const key of Object.keys(r)) {
    if (handled.includes(key)) continue;
    const dumped = jsyaml.dump({ [key]: r[key] }, { flowLevel: 1, lineWidth: -1 }).trimEnd();
    lines.push(...dumped.split('\n').map(l => `    ${l}`));
  }
  return lines;
}

/** Remet à jour, dans un bloc repris tel quel, les noms cités en commentaire s'ils ont changé. */
function refreshNames(lines, nameOf) {
  return lines.map(line => {
    const m = line.match(/^( {4}(?:parents|spouse|partners):\s*(\[[^\]]*\]|[^#\s]+))\s*#\s*(.*)$/);
    if (!m) return line;
    const ids = m[2].replace(/[[\]\s]/g, '').split(',').filter(Boolean);
    const names = ids.map(nameOf).join(', ');
    return names === m[3].trim() ? line : `${m[1].padEnd(COMMENT_COL)}# ${names}`;
  });
}

/**
 * Le fichier family.yaml complet, modifications comprises. Tout ce qui n'a pas
 * été modifié est repris tel quel, pour que seules les fiches touchées diffèrent.
 */
export function buildYaml(family) {
  const { text, raw, byId: published } = family.source;
  const draft = readDraft();
  const current = new Map([...published].map(([id, r]) => [id, draft.edits[id]?.record ?? r]));
  const added = Object.keys(draft.edits).filter(id => !published.has(id))
    .sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
  for (const id of added) current.set(id, draft.edits[id].record);
  const nameOf = id => (current.has(String(id)) ? readRecord(current.get(String(id))).name : '?');

  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const peopleAt = lines.findIndex(l => /^people:\s*(#.*)?$/.test(l));
  const head = peopleAt < 0 ? [...lines.join('\n').trimEnd().split('\n'), '', 'people:'] : lines.slice(0, peopleAt + 1);

  // Les blocs du fichier publié, un par personne, dans l'ordre.
  const blocks = [];
  let preamble = [];
  if (peopleAt >= 0) {
    for (const line of lines.slice(peopleAt + 1)) {
      const start = line.match(/^ {2}- id:\s*([^\s#]+)/);
      if (start) blocks.push({ id: start[1].replace(/^["']|["']$/g, ''), lines: [line] });
      else if (blocks.length) blocks.at(-1).lines.push(line);
      else preamble.push(line);
    }
  }
  const ids = (raw.people ?? []).filter(r => r && r.id != null).map(r => String(r.id));
  const faithful = blocks.length === ids.length && blocks.every((b, i) => b.id === ids[i]);
  const trimmed = list => { while (list.length && !list.at(-1).trim()) list.pop(); return list; };

  const out = [];
  if (faithful) {
    for (const b of blocks) {
      const edit = draft.edits[b.id];
      // Une fiche modifiée est réécrite ; ses lignes de commentaire sont conservées à la suite.
      out.push(edit
        ? [...renderBlock(edit.record, nameOf), ...trimmed(b.lines).filter(l => /^\s*#/.test(l))]
        : refreshNames(trimmed(b.lines), nameOf));
    }
  } else {
    preamble = [];
    for (const id of ids) out.push(renderBlock(current.get(id), nameOf));
  }
  for (const id of added) out.push(renderBlock(current.get(id), nameOf));

  // Lieux nouveaux cités par les fiches modifiées.
  const cited = new Set(Object.values(draft.edits).flatMap(({ record }) => {
    const v = readRecord(record);
    return [v.birth.place, v.death.place, v.wedding.place, v.residence, ...v.moves.map(m => m.place)];
  }));
  const newPlaces = Object.entries(draft.places).filter(([name]) => cited.has(name) && !(name in (raw.places ?? {})));
  if (newPlaces.length) {
    const placesAt = head.findIndex(l => /^places:\s*(#.*)?$/.test(l));
    let end = head.length - 1;   // la ligne « people: »
    if (placesAt >= 0) {
      const next = head.findIndex((l, i) => i > placesAt && /^\S/.test(l));
      if (next >= 0) end = next;
    }
    let at = end;
    while (at > 0 && !head[at - 1].trim()) at--;
    const bracket = head.map(l => (/^ {2}[^#\s][^[]*\[/.test(l) ? l.indexOf('[') : -1)).find(i => i > 0) ?? 0;
    const entry = ([name, coords]) => {
      const key = `  ${scalar(name)}:`;
      return coords
        ? `${key.padEnd(Math.max(bracket - 1, key.length))} [${coords[0].toFixed(4)}, ${coords[1].toFixed(4)}]`
        : `${key}   # coordinates to fill in: [latitude, longitude]`;
    };
    head.splice(at, 0,
      ...(placesAt >= 0 ? [] : ['places:']),
      '  # Places added from the website — coordinates found automatically, please check',
      ...newPlaces.map(entry),
      ...(placesAt >= 0 ? [] : ['']));
  }

  const result = [...head, ...trimmed(preamble), ...out.flatMap((b, i) => (i || preamble.length ? ['', ...b] : b)), ''].join('\n');

  // Garde-fou : le fichier produit doit se relire et contenir tout le monde.
  const check = jsyaml.load(result, core());
  if ((check?.people ?? []).length !== current.size) throw new Error('Le fichier produit est incomplet.');
  return result;
}

// ─── Barre des modifications en attente ─────────────────────────────────────

/** Affiche, s'il y a des modifications en attente, de quoi les télécharger ou les abandonner. */
export function initEditor(family) {
  const count = Object.keys(readDraft().edits).length;
  if (!count) return;
  const bar = document.createElement('div');
  bar.className = 'editbar';
  bar.setAttribute('role', 'status');
  bar.innerHTML = `
    <span class="editbar-text"><strong>${plural(count, 'fiche')} ${count > 1 ? 'modifiées' : 'modifiée'}</strong>, pas encore ${count > 1 ? 'publiées' : 'publiée'}</span>
    <button class="btn-primary" data-download>Télécharger family.yaml</button>
    <button class="btn-quiet" data-reset>Tout annuler</button>`;
  document.body.append(bar);

  bar.addEventListener('click', e => {
    if (e.target.closest('[data-download]')) {
      let yaml;
      try { yaml = buildYaml(family); } catch (err) {
        console.error(err);
        bar.querySelector('.editbar-text').textContent = `Impossible de produire le fichier : ${err.message}`;
        return;
      }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([yaml], { type: 'text/yaml;charset=utf-8' }));
      link.download = 'family.yaml';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      bar.querySelector('.editbar-text').innerHTML = 'Fichier téléchargé : envoyez-le, avec les photos éventuelles, à la personne qui s\'occupe du site.';
    }
    if (e.target.closest('[data-reset]') && confirm('Abandonner toutes les modifications faites dans ce navigateur ?')) {
      writeDraft({ edits: {}, places: {} });
      location.reload();
    }
  });
}
