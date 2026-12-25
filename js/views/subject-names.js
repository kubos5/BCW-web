// I nomi delle materie (4.2, come in BCW per Android): la proposta di quelli più corti in cima a Materie e il
// foglio per cambiarli. Valgono ovunque in BCW; sul registro non cambia nulla.

import { spinner } from '../components.js';
import { data } from '../dom.js';
import { icon } from '../icons.js';
import { shape } from '../shapes.js';
import { MAX_SUBJECT_NAME, subjectNameProposals } from '../smart/names.js';
import { joined } from '../smart/text.js';
import { esc, normalized } from '../util.js';

/** I nomi proposti per le materie (`Map` id → nome): subito quelli delle regole, poi anche quelli del modello, se c'è. */
function proposalsFor(ctx) {
  const { model } = ctx;
  if (ctx.prefs.subjectProposalsHidden || !model.subjects.length) return new Map();
  const found = subjectNameProposals(model.subjects);
  const { hasAnswers, canWrite } = model.smart;
  if (!hasAnswers) return found;
  const s = ctx.state('subject-proposals', { subjects: null, canWrite: false, names: null });
  // Dopo una pausa il modello risponde a ciò che era rimasto indietro.
  if (s.subjects !== model.subjects || s.canWrite !== canWrite) {
    s.subjects = model.subjects;
    s.canWrite = canWrite;
    model.shortSubjectNames().then((names) => { s.names = names; ctx.update(); });
  }
  return s.names ?? found;
}

/** In cima a Materie: i nomi più corti che BCW propone, da guardare prima di usarli. */
export function subjectNamesCard(ctx) {
  const proposals = [...proposalsFor(ctx).values()];
  if (!proposals.length) return '';
  const names = proposals.slice(0, 3);
  const more = proposals.length - names.length;
  const list = more ? `${names.join(', ')} e ${more === 1 ? "un'altra" : `altre ${more}`}` : joined(names);
  return `<div class="names-card" data-key="names-card"><div class="row gap-14"><span class="shaped">${shape('cookie9Sided')}${icon('sparkles')}</span>
      <div class="grow"><strong>Nomi più corti</strong><p>${esc(list)} al posto dei nomi lunghi del registro.</p></div></div>
    <div class="names-actions"><button class="btn text xs" data-action="subject-names-hide">Non ora</button><button class="btn filled xs" data-action="subject-names" data-proposals="1">Vedi i nomi</button></div></div>`;
}

const STATE = 'subject-names';

/** Il nome scritto per una materia; vuoto = quello del registro. */
const nameOf = (s, subject) => s.names.get(subject.id)?.trim() || subject.registerName;

/** Due materie con lo stesso nome non si distinguerebbero più. */
function isDuplicate(model, s, subject) {
  const mine = nameOf(s, subject);
  return mine !== subject.registerName && model.subjects.some((x) => x.id !== subject.id && normalized(s.names.has(x.id) ? nameOf(s, x) : x.name) === normalized(mine));
}

/**
 * I nomi delle materie, uno per campo: si scrivono a mano o si parte da quelli proposti (`proposals`, id → nome).
 * Un campo vuoto vale il nome del registro.
 */
export function openSubjectNames(ctx, subjects, proposals = new Map()) {
  const isSingle = subjects.length === 1;
  // Ogni apertura riparte dai nomi di adesso.
  const s = { subjects, isSingle, names: new Map(subjects.map((x) => [x.id, proposals.get(x.id) ?? x.name])), searching: false };
  ctx.app.viewState.set(STATE, s);
  ctx.openSheet({
    id: STATE,
    render: () => {
      const wrong = subjects.some((x) => isDuplicate(ctx.model, s, x));
      const tools = isSingle ? '' : `<div class="names-tools">
        ${ctx.model.plus.isUnlocked ? `<button class="btn tonal m" data-action="subject-names-propose"${s.searching ? ' disabled' : ''}>${s.searching ? spinner() : icon('sparkles')}<span>Proponi</span></button>` : ''}
        <button class="btn tonal m" data-action="subject-names-reset"${subjects.some((x) => nameOf(s, x) !== x.registerName) ? '' : ' disabled'}>${icon('arrowUturn')}<span>Ripristina</span></button></div>`;
      const fields = subjects.map((x) => {
        const isRenamed = nameOf(s, x) !== x.registerName;
        const error = isDuplicate(ctx.model, s, x);
        const note = error ? "Un'altra materia si chiama già così." : isRenamed ? `Sul registro: ${x.registerName}` : '';
        return `<div class="name-field" data-key="name-${x.id}"><div class="name-input"><input class="text-input" type="text" maxlength="${MAX_SUBJECT_NAME}" value="${esc(s.names.get(x.id))}" placeholder="${esc(x.registerName)}" data-input="subject-names-input"${data({ id: x.id })} aria-label="Nome di ${esc(x.registerName)}" aria-invalid="${error}">
          ${isRenamed ? `<button class="icon-btn small" data-action="subject-names-undo"${data({ id: x.id })} aria-label="Torna al nome del registro" title="Torna al nome del registro">${icon('arrowUturn')}</button>` : ''}</div>
          ${note ? `<small class="${error ? 'error' : ''}">${esc(note)}</small>` : ''}</div>`;
      }).join('');
      return {
        title: isSingle ? 'Rinomina la materia' : 'Nomi delle materie',
        size: 'medium',
        trailing: `<button class="btn filled xs" data-action="subject-names-save"${wrong ? ' disabled' : ''}>Salva</button>`,
        body: `<div class="stack gap-16 sheet-pad">${tools}<div class="stack gap-12">${fields}</div>
          <p class="list-footer">I nomi valgono in tutta BCW, anche per le lezioni già nell'orario. Sul registro non cambia nulla.</p></div>`,
      };
    },
  });
}

const stateOf = (ctx) => ctx.app.viewState.get(STATE);

export const subjectNamesActions = {
  'subject-names': (ctx, el) => {
    const { model } = ctx;
    openSubjectNames(ctx, [...model.subjects].sort((a, b) => a.order - b.order), el.dataset.proposals ? proposalsFor(ctx) : undefined);
  },
  'subject-names-hide': (ctx) => ctx.prefs.set('subjectProposalsHidden', true),
  'subject-names-input': (ctx, el) => stateOf(ctx)?.names.set(Number(el.dataset.id), el.value),
  'subject-names-undo': (ctx, el) => stateOf(ctx)?.names.set(Number(el.dataset.id), stateOf(ctx).subjects.find((x) => x.id === Number(el.dataset.id)).registerName),
  'subject-names-reset': (ctx) => { const s = stateOf(ctx); for (const x of s?.subjects ?? []) s.names.set(x.id, x.registerName); },
  'subject-names-propose': async (ctx) => {
    const s = stateOf(ctx);
    if (!s) return;
    s.searching = true;
    ctx.update();
    const extra = await ctx.model.smart.subjectNames(s.subjects.filter((x) => nameOf(s, x) === x.registerName));
    const found = subjectNameProposals(s.subjects.map((x) => ({ ...x, name: nameOf(s, x) })), extra);
    s.searching = false;
    for (const [id, name] of found) s.names.set(id, name);
    if (!found.size) ctx.toast('Non ci sono altri nomi da accorciare.', 'info');
  },
  'subject-names-save': (ctx) => {
    const s = stateOf(ctx);
    if (!s) return;
    const names = new Map(s.subjects.map((x) => [x.id, nameOf(s, x)]));
    const changed = s.subjects.some((x) => names.get(x.id) !== x.name);
    ctx.model.renameSubjects(names);
    ctx.closeSheet();
    if (changed) ctx.toast(s.isSingle ? 'Materia rinominata.' : 'Nomi delle materie aggiornati.');
  },
};
