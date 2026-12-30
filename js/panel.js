// Fiche détaillée d'une personne — panneau latéral partagé par l'arbre et la carte.

import { avatarHTML, escapeHTML, formatDate, ageBetween, today, lifeLabel } from './data.js';
import { initEditor, editFormHTML, bindEditForm } from './edit.js';

const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;

function fact(label, main, place, note) {
  return `<div class="fact">
    <dt>${label}</dt>
    <dd>${escapeHTML(main)}${place ? `<span class="fact-place">${escapeHTML(place)}</span>` : ''}${note ? `<span class="fact-note">${escapeHTML(note)}</span>` : ''}</dd>
  </div>`;
}

/** Source de la fiche : un lien quand c'est une adresse, le texte tel quel sinon. */
function sourceFact(p) {
  if (!p.sources.length) return '';
  const items = p.sources.map(s => {
    if (!/^https?:\/\//i.test(s)) return escapeHTML(s);
    let host = s;
    try { host = new URL(s).hostname.replace(/^www\./, ''); } catch { /* adresse gardée telle quelle */ }
    return `<a href="${escapeHTML(s)}" target="_blank" rel="noopener">${escapeHTML(host)}<span aria-hidden="true"> ↗</span></a>`;
  });
  return `<div class="fact">
    <dt>${items.length > 1 ? 'Sources' : 'Source'}</dt>
    <dd class="fact-source">${items.join('<br>')}</dd>
  </div>`;
}

function chips(label, persons) {
  if (!persons.length) return '';
  return `<div class="relation">
    <h3>${label}</h3>
    <div class="chips">${persons.map(p =>
      `<button class="chip" data-person="${escapeHTML(p.id)}">${avatarHTML(p)}<span>${escapeHTML(p.name)}</span></button>`).join('')}</div>
  </div>`;
}

function render(p, link) {
  const facts = [];
  if (p.birth.date || p.birth.place) {
    facts.push(fact('Naissance', p.birth.date ? formatDate(p.birth.date) : 'Date inconnue', p.birth.place));
  }
  if (p.wedding) {
    const w = p.wedding;
    facts.push(fact('Mariage', w.date ? formatDate(w.date) : 'Date inconnue', w.place, w.partner ? `avec ${w.partner.name}` : ''));
  }
  if (p.alive) {
    const a = ageBetween(p.birth.date, today());
    if (a) facts.push(fact('Âge', plural(a.age, 'an')));
    if (p.residence?.place) facts.push(fact('Vit à', p.residence.place));
  } else if (p.death.date || p.death.place) {
    const a = ageBetween(p.birth.date, p.death.date);
    const note = a ? `${a.exact ? 'à' : 'vers'} ${plural(a.age, 'an')}` : '';
    facts.push(fact('Décès', p.death.date ? formatDate(p.death.date) : 'Date inconnue', p.death.place, note));
  }

  const siblings = [...new Set(p.parents.flatMap(parent => parent.children))].filter(s => s !== p);

  return `
    <button class="panel-close" data-close aria-label="Fermer la fiche">
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
    </button>
    <div class="panel-scroll">
      <header class="panel-head">
        ${p.photo
          ? `<button class="photo-open" data-zoom="0" aria-label="Agrandir la photo de ${escapeHTML(p.name)}">${avatarHTML(p, 'avatar-xl')}</button>`
          : avatarHTML(p, 'avatar-xl')}
        ${p.photos.length > 1 ? `<div class="panel-photos" aria-label="Autres photos">${p.photos.slice(1).map((url, i) =>
          `<button data-zoom="${i + 1}" aria-label="Photo ${i + 2} sur ${p.photos.length}"><img src="${escapeHTML(url)}" alt="" loading="lazy" draggable="false"></button>`).join('')}</div>` : ''}
        <h2 class="panel-name">${escapeHTML(p.firstName)} <span>${escapeHTML(p.lastName)}</span></h2>
        ${p.alias ? `<p class="panel-alias">${escapeHTML(p.alias)}</p>` : ''}
        <p class="panel-life">${escapeHTML(lifeLabel(p).replace('–', '—'))}</p>
        ${p.remarkable ? '<p class="panel-remarkable">Histoire remarquable</p>' : ''}
        ${p.uncertain ? '<p class="panel-uncertain">? Identité ou filiation incertaine</p>' : ''}
        ${p.unverified ? '<p class="panel-unverified">Fiche à vérifier</p>' : ''}
        ${p.edited ? '<p class="panel-edited">Fiche modifiée, pas encore publiée</p>' : ''}
      </header>
      <dl class="facts">${facts.join('')}${sourceFact(p)}</dl>
      ${p.bio ? `<div class="panel-bio">${p.bio.split(/\n+/).filter(s => s.trim()).map(s => `<p>${escapeHTML(s)}</p>`).join('')}</div>` : ''}
      <section class="relations">
        ${chips('Parents', p.parents)}
        ${chips(p.partners.length > 1 ? 'Mariages avec' : 'Mariage avec', p.partners)}
        ${[...p.kin ?? []].map(([partner, shared]) => chips(`Ancêtres communs avec ${escapeHTML(partner.firstName || partner.name)}`, shared)).join('')}
        ${chips('Frères et sœurs', siblings)}
        ${chips('Enfants', p.children)}
      </section>
      ${link ? `<a class="panel-link" href="${link.href}#${encodeURIComponent(p.id)}">${link.label}<span aria-hidden="true">→</span></a>` : ''}
      <div class="panel-tools">
        <button data-edit>Modifier cette fiche</button>
        <button data-edit-new>Ajouter une personne</button>
      </div>
    </div>`;
}

/**
 * @param family  données normalisées
 * @param options.link     { href, label } lien vers l'autre page
 * @param options.onOpen   appelé avec la personne affichée
 * @param options.onClose  appelé à la fermeture
 */
export function createPanel(family, { link, onOpen, onClose } = {}) {
  const el = document.createElement('aside');
  el.className = 'panel';
  el.setAttribute('aria-label', 'Fiche de la personne');
  el.inert = true;
  document.body.append(el);

  // Photos en grand : un clic sur une photo de la fiche l'ouvre, les flèches passent
  // de l'une à l'autre, un clic ailleurs ou Échap referme.
  const arrow = d => `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const viewer = document.createElement('dialog');
  viewer.className = 'viewer';
  viewer.tabIndex = -1;
  viewer.innerHTML = `
    <figure><img alt=""><figcaption></figcaption></figure>
    <button class="viewer-nav viewer-prev" data-step="-1" aria-label="Photo précédente">${arrow('M15 5l-7 7 7 7')}</button>
    <button class="viewer-nav viewer-next" data-step="1" aria-label="Photo suivante">${arrow('M9 5l7 7-7 7')}</button>
    <button class="viewer-close" aria-label="Fermer la photo">${arrow('M6 6l12 12M18 6L6 18')}</button>`;
  document.body.append(viewer);

  let shown = { photos: [], index: 0, caption: '' };

  function showPhoto(p, index = 0) {
    const life = lifeLabel(p).replace('–', '—');
    shown = {
      photos: p.photos,
      index: Math.min(Math.max(index, 0), p.photos.length - 1),
      name: p.name,
      caption: `${escapeHTML(p.name)}${life ? `<span>${escapeHTML(life)}</span>` : ''}`,
    };
    drawPhoto();
    viewer.showModal();
    viewer.focus();             // le clavier va à la visionneuse, sans cerner un bouton
  }

  function drawPhoto() {
    const { photos, index, name, caption } = shown;
    const many = photos.length > 1;
    const img = viewer.querySelector('img');
    img.src = photos[index];
    img.alt = `Photo de ${name}`;
    viewer.querySelector('figcaption').innerHTML = caption
      + (many ? `<small>${index + 1} / ${photos.length}</small>` : '');
    for (const b of viewer.querySelectorAll('.viewer-nav')) b.hidden = !many;
    // La suivante est chargée d'avance pour passer de l'une à l'autre sans attente.
    if (many) new Image().src = photos[(index + 1) % photos.length];
  }

  function stepPhoto(step) {
    const n = shown.photos.length;
    if (n < 2) return;
    shown.index = (shown.index + step + n) % n;
    drawPhoto();
  }

  viewer.addEventListener('click', e => {
    const nav = e.target.closest('[data-step]');
    if (nav) stepPhoto(Number(nav.dataset.step));
    else viewer.close();
  });
  viewer.addEventListener('keydown', e => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();        // la carte et l'arbre ont leurs propres raccourcis
    stepPhoto(step);
  });

  initEditor(family);

  /** Remplace le contenu de la fiche par le formulaire (nouvelle personne si `p` est absent). */
  function edit(p) {
    const scroll = el.querySelector('.panel-scroll');
    scroll.innerHTML = editFormHTML(family, p);
    scroll.scrollTop = 0;
    bindEditForm(scroll, family, p, { onCancel: () => open(current.id, { silent: true }) });
    scroll.querySelector('input').focus();
  }

  let current = null;

  function open(id, { silent = false } = {}) {
    const p = family.byId.get(id);
    if (!p) return;
    current = p;
    el.innerHTML = render(p, link);
    el.inert = false;
    el.classList.add('open');
    document.body.classList.add('panel-open');
    history.replaceState(null, '', `#${encodeURIComponent(p.id)}`);
    if (!silent) onOpen?.(p);
  }

  function close() {
    if (!current) return;
    current = null;
    el.classList.remove('open');
    el.inert = true;
    document.body.classList.remove('panel-open');
    history.replaceState(null, '', location.pathname + location.search);
    onClose?.();
  }

  el.addEventListener('click', e => {
    if (e.target.closest('[data-close]')) return close();
    const zoom = e.target.closest('[data-zoom]');
    if (zoom && current?.photo) return showPhoto(current, Number(zoom.dataset.zoom));
    if (e.target.closest('[data-edit]')) return edit(current);
    if (e.target.closest('[data-edit-new]')) return edit(null);
    const chip = e.target.closest('[data-person]');
    if (chip) open(chip.dataset.person);
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    // Échap referme d'abord la photo agrandie, puis la fiche.
    if (viewer.open) { e.preventDefault(); viewer.close(); }
    else if (!el.querySelector('form.edit')) close();   // on ne perd pas une saisie en cours
  });

  return {
    open, close,
    get current() { return current; },
    /** Identifiant éventuellement présent dans l'URL (page.html#id). */
    get hashId() {
      const id = decodeURIComponent(location.hash.slice(1));
      return family.byId.has(id) ? id : null;
    },
  };
}
