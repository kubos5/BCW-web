// Impostazioni › Aspetto › Barra laterale (4.2, solo sugli schermi larghi): ogni sezione si trascina dalla
// maniglia, anche in un altro gruppo, e si mostra o si nasconde; accanto la barra cambia subito. Lo stesso si
// fa dal menu di una voce della barra (`railMenuItems`). La logica è in `js/sidebar.js`.

import { iconBadge, iconButton, listItem, toggle } from '../components.js';
import { data } from '../dom.js';
import { icon } from '../icons.js';
import { canHide, groupTitle, moveGroup, moveSection, placeSection, savedSidebar, setHidden, sidebarLayout, sidebarSections, turnedOffIn } from '../sidebar.js';
import { esc } from '../util.js';
import { sections } from './sections-meta.js';

const layoutOf = (prefs) => sidebarLayout(prefs.get('sidebarLayout'));
const save = (prefs, layout) => prefs.set('sidebarLayout', savedSidebar(layout));

// MARK: - Pagina

export function sidebarPane(ctx) {
  const layout = layoutOf(ctx.prefs);
  return `<p class="sidebar-intro">Trascina una sezione dalla maniglia per spostarla. Quelle nascoste le trovi sempre in Tu.</p>
    <div class="sidebar-editor">${layout.groups.map((group, index) => groupEditor(ctx, layout, group, index)).join('')}</div>
    ${ctx.prefs.get('sidebarLayout') ? `<button class="btn text sidebar-reset" data-action="sidebar-reset">${icon('refresh')}<span>Ripristina la barra di serie</span></button>` : ''}`;
}

function groupEditor(ctx, layout, { id, items }, index) {
  const title = groupTitle(id);
  const arrow = (delta, iconName, label, disabled) => iconButton(iconName, { action: 'sidebar-group-move', params: { group: id, delta }, label: `${label} ${title}`, disabled, cls: 'small' });
  // Il primo gruppo è la cima della barra: non ha titolo e non si sposta.
  const arrows = title ? `<span class="sidebar-group-arrows">${arrow(-1, 'arrowUp', 'Sposta su', index === 1)}${arrow(1, 'arrowDown', 'Sposta giù', index === layout.groups.length - 1)}</span>` : '';
  const rows = items.map((key, i) => sectionEditor(ctx, layout, key, `${i + 1} di ${items.length}, ${title ?? 'in alto'}`)).join('');
  return `<section class="list-section" data-key="sidebar-${id}" data-group="${id}">
    <header class="sidebar-group-head" data-move="edit-group-${id}"><h3 class="list-header">${esc(title ?? 'In alto')}</h3>${arrows}</header>
    <div class="list-group">${rows || '<div class="list-item sidebar-empty">Trascina qui una sezione</div>'}</div></section>`;
}

function sectionEditor(ctx, layout, key, position) {
  const s = sections[key];
  const off = turnedOffIn(ctx.prefs, key);
  const subtitle = off ? `Spenta in Impostazioni › ${off}` : (canHide(key) ? null : 'Sempre in vista');
  return listItem({
    title: s.title, subtitle, cls: `form-row sidebar-row ${off || layout.hidden.includes(key) ? 'off' : ''}`,
    attrs: data({ key: `sidebar-${key}`, move: `edit-${key}`, section: key }),
    leading: `<button class="sidebar-handle" data-keydown="sidebar-handle-key" data-section="${key}" aria-label="Sposta ${esc(s.title)}, ${esc(position)}" title="Trascina, o sposta con ↑ e ↓">${icon('drag')}</button>${iconBadge(s.icon, s.tint, 40)}`,
    trailing: toggle(!off && !layout.hidden.includes(key), 'sidebar-show', { label: `Mostra ${s.title} nella barra laterale`, disabled: !!off || !canHide(key), params: { section: key } }),
  });
}

// MARK: - Menu di una voce della barra

/** Tasto destro (o pressione prolungata) su una sezione o sul titolo di un gruppo. */
function railMenuItems(ctx, { keyName: key, group }) {
  const layout = layoutOf(ctx.prefs);
  const shown = sidebarSections(ctx.prefs);
  const moved = (delta) => (group ? moveGroup(layout, group, delta) : moveSection(layout, key, delta, (x) => shown.includes(x)));
  const move = (delta, label, iconName) => {
    const next = moved(delta);
    return { label, icon: iconName, disabled: next === layout, run: () => save(ctx.prefs, next) };
  };
  const items = [move(-1, 'Sposta su', 'arrowUp'), move(1, 'Sposta giù', 'arrowDown')];
  if (!group && canHide(key)) {
    items.push({
      label: 'Nascondi dalla barra', icon: 'visibilityOff',
      run: () => {
        save(ctx.prefs, setHidden(layout, key, true));
        ctx.toast(`${sections[key].title}: ora si apre da Tu.`, 'you');
      },
    });
  }
  return [...items, { divider: true }, { label: 'Personalizza la barra…', icon: 'edit', run: () => ctx.run('sidebar-customize') }];
}

// MARK: - Trascinamento

/** La sezione che si sta trascinando: dove la si è presa, dov'è il puntatore e la disposizione di partenza. */
let drag = null;

const editorRow = (key) => document.querySelector(`.sidebar-row[data-section="${key}"]`);

/** Il bordo superiore di un elemento nell'editor, senza le trasformazioni delle animazioni in corso. */
function topOf(el, editor) {
  let top = 0;
  for (let node = el; node && node !== editor; node = node.offsetParent) top += node.offsetTop;
  return top;
}

/**
 * Il posto sotto la riga trascinata: quante sezioni e quanti titoli ha già superato con metà della sua
 * altezza. Le posizioni si contano come se la riga non ci fosse, così il risultato non dipende da dove si
 * trova ora e la riga non va avanti e indietro tra due posti.
 */
function dropPlace(editor, row, top) {
  const slot = row.offsetHeight + 2;
  const from = topOf(row, editor);
  let removed = 0;
  let place = null;
  for (const el of editor.querySelectorAll('.sidebar-group-head, .sidebar-row, .sidebar-empty')) {
    if (el === row) continue;
    const start = topOf(el, editor) - removed - (topOf(el, editor) > from ? slot : 0);
    if (el.matches('.sidebar-empty')) {
      removed += slot;
      continue;
    }
    const passed = start + el.offsetHeight / 2 < top;
    if (el.matches('.sidebar-group-head')) {
      if (place && !passed) break;
      place = { group: el.parentElement.dataset.group, index: 0 };
    } else {
      if (!passed) break;
      place.index += 1;
    }
  }
  return place;
}

/** La riga segue il puntatore; se passa su un altro posto le altre si spostano subito, qui e nella barra. */
function followPointer() {
  if (!drag) return;
  const row = editorRow(drag.key);
  const editor = row?.closest('.sidebar-editor');
  if (!editor) {
    endDrag();
    return;
  }
  row.classList.add('dragging');
  const top = drag.y - drag.grab - editor.getBoundingClientRect().top;
  row.style.transform = `translateY(${top - topOf(row, editor)}px)`;
  const prefs = window.bcw.model.preferences;
  const place = dropPlace(editor, row, top);
  const layout = layoutOf(prefs);
  const group = layout.groups.find((g) => g.items.includes(drag.key));
  if (place && (group.id !== place.group || group.items.indexOf(drag.key) !== place.index)) {
    navigator.vibrate?.(4);
    save(prefs, placeSection(layout, drag.key, place.group, place.index));
    window.bcw.afterRender.push(followPointer);
  }
}

/** Vicino ai bordi la pagina scorre da sola, più in fretta quanto più ci si avvicina. */
function scrollAtEdges() {
  if (!drag) return;
  const scroller = editorRow(drag.key)?.closest('[data-scroll]');
  if (scroller) {
    const box = scroller.getBoundingClientRect();
    const past = Math.max(0, drag.y - (box.bottom - 72)) - Math.max(0, box.top + 72 - drag.y);
    if (past) scroller.scrollTop += Math.max(-14, Math.min(14, past / 5));
  }
  // A ogni fotogramma: anche un disegno per altri motivi (dati appena arrivati) rimette la riga al suo posto.
  followPointer();
  if (drag) drag.frame = requestAnimationFrame(scrollAtEdges);
}

/** `restores`: la disposizione di quando il trascinamento è cominciato (Esc, tocco interrotto). */
function endDrag(restores = false) {
  if (!drag) return;
  const { key, start, frame } = drag;
  drag = null;
  cancelAnimationFrame(frame);
  document.documentElement.classList.remove('sidebar-dragging');
  if (restores) window.bcw.model.preferences.set('sidebarLayout', start);
  const row = editorRow(key);
  if (!row) return;
  const from = row.style.transform;
  row.classList.remove('dragging');
  row.style.transform = '';
  const style = getComputedStyle(document.documentElement);
  row.animate([{ transform: from || 'none' }, { transform: 'none' }], { duration: parseFloat(style.getPropertyValue('--spring-fast-dur')) || 360, easing: style.getPropertyValue('--spring-fast').trim() || 'ease-out' });
}

document.addEventListener('pointerdown', (event) => {
  const handle = event.target.closest?.('.sidebar-handle');
  if (!handle || event.button !== 0 || drag) return;
  const row = handle.closest('.sidebar-row');
  drag = {
    key: handle.dataset.section, id: event.pointerId, y: event.clientY,
    grab: event.clientY - row.getBoundingClientRect().top, start: window.bcw.model.preferences.get('sidebarLayout'),
  };
  document.documentElement.classList.add('sidebar-dragging');
  navigator.vibrate?.(10);
  followPointer();
  drag.frame = requestAnimationFrame(scrollAtEdges);
});

document.addEventListener('pointermove', (event) => {
  if (drag?.id !== event.pointerId) return;
  drag.y = event.clientY;
  followPointer();
});

document.addEventListener('pointerup', (event) => { if (drag?.id === event.pointerId) endDrag(); });
document.addEventListener('pointercancel', (event) => { if (drag?.id === event.pointerId) endDrag(true); });
document.addEventListener('keydown', (event) => {
  if (!drag || event.key !== 'Escape') return;
  event.preventDefault();
  endDrag(true);
}, true);

// MARK: - Azioni

export const sidebarSettingsActions = {
  'sidebar-show': (ctx, el) => save(ctx.prefs, setHidden(layoutOf(ctx.prefs), el.dataset.section, !el.checked)),
  'sidebar-group-move': (ctx, el) => save(ctx.prefs, moveGroup(layoutOf(ctx.prefs), el.dataset.group, Number(el.dataset.delta))),
  'sidebar-handle-key': (ctx, el, event) => {
    const delta = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (!delta || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    const { section } = el.dataset;
    const layout = layoutOf(ctx.prefs);
    const moved = moveSection(layout, section, delta);
    if (moved === layout) return;
    save(ctx.prefs, moved);
    ctx.afterRender(() => {
      const handle = editorRow(section)?.querySelector('.sidebar-handle');
      handle?.focus({ preventScroll: true });
      handle?.scrollIntoView({ block: 'nearest' });
    });
  },
  'sidebar-reset': (ctx) => ctx.confirm({
    title: 'Ripristinare la barra laterale?',
    message: `Tornano l'ordine di serie e le sezioni nascoste${ctx.model.isCloud && ctx.prefs.syncs('appearance') ? ', su tutti i dispositivi con il tuo account BCW' : ''}.`,
    confirmLabel: 'Ripristina',
    onConfirm: () => ctx.prefs.set('sidebarLayout', null),
  }),
  'sidebar-customize': (ctx) => {
    ctx.selectSection('settings');
    ctx.state('settings', {}).pane = 'appearance';
    ctx.run('settings-sub', { dataset: { pane: 'sidebar' } });
    // Il pulsante è in fondo alla barra: con un elenco lungo la cima, da cui si comincia, non si vedrebbe.
    document.querySelector('.rail-scroll')?.scrollTo({ top: 0, behavior: 'smooth' });
  },
  'context-rail': (ctx, el, event) => ctx.openMenu({ x: event?.clientX ?? 0, y: event?.clientY ?? 0 }, railMenuItems(ctx, el.dataset), { align: 'start' }),
};
