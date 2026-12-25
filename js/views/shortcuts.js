// Il foglio "Scorciatoie da tastiera" (4.2, tasto ?): tutte le scorciatoie di `Shortcuts`, per posto
// in cui servono, con i tasti come sono scritti sulla tastiera (⌘ e ⌥ sui Mac).

import { listGroup } from '../components.js';
import { hasKeyboard, keyCaps, Shortcuts } from '../keyboard.js';
import { esc } from '../util.js';

export const SHORTCUTS_SHEET = 'shortcuts';

/** Una combinazione di tasti: "Ctrl" "K". */
const caps = (spec) => `<span class="keys">${keyCaps(spec).map((key) => `<kbd>${esc(key)}</kbd>`).join('')}</span>`;

/** I tasti di una scorciatoia accanto a un campo; niente senza una tastiera vera. */
export const keyHint = (id) => (hasKeyboard() ? `<span class="key-hint" aria-hidden="true">${caps(Shortcuts[id].keys[0])}</span>` : '');

const row = (title, ...specs) => `<div class="list-item shortcut-row"><span class="li-text"><strong>${esc(title)}</strong></span><span class="shortcut-keys">${specs.map(caps).join('<span class="or">o</span>')}</span></div>`;
const rowOf = (id, title = Shortcuts[id].title) => row(title, Shortcuts[id].keys[0]);

/** `sections`: le sezioni con il loro numero (`{ number, title }`), come sono adesso nella barra; `hasTimetable`: l'Orario si può usare. */
export function shortcutsSheet(sections, hasTimetable = true) {
  const timetable = hasTimetable && sections.some(({ title }) => title === 'Orario');
  const groups = [
    listGroup([
      row('Cerca nel registro', 'mod+k', '/'), rowOf('help'), rowOf('refresh'), rowOf('account'), rowOf('settings'), rowOf('rail'),
      row('Chiudi, o torna alla pagina di prima', 'esc'),
    ], { header: 'Ovunque' }),
    listGroup([
      row('Giorno precedente o successivo', 'left', 'right'), row('Settimana precedente o successiva', 'shift+left', 'shift+right'),
      rowOf('defaultDay', timetable ? undefined : 'Torna a domani'), rowOf('pickDate'), rowOf('view'),
    ], { header: timetable ? 'Dashboard e Orario' : 'Dashboard' }),
    timetable ? listGroup([rowOf('newEvent'), rowOf('editTimetable'), rowOf('endEditing')], { header: 'Orario' }) : '',
    listGroup([...sections.map(({ number, title }) => row(title, `alt+${number}`)), rowOf('content')], { header: 'Sezioni' }),
    listGroup([
      row('Elemento successivo o precedente', 'tab', 'shift+tab'), row('Voci di elenchi, menu e risultati', '↑', '↓'),
      row('Apri o scegli', 'enter', 'space'), rowOf('itemMenu'),
    ], { header: 'Menu ed elenchi' }),
    listGroup([row('Ingrandisci o riduci', '+', '-'), row('Dimensione adattata', '0')], { header: 'Immagini aperte' }),
  ];
  return {
    id: SHORTCUTS_SHEET,
    render: () => ({
      title: 'Scorciatoie da tastiera',
      size: 'shortcuts',
      body: `<div class="sheet-pad"><div class="shortcut-groups">${groups.join('')}</div>
        <p class="list-footer">Con la tastiera italiana ? è Maiusc + ', con quella americana Maiusc + /. Mentre scrivi, le lettere restano lettere: Esc esce dal campo.</p></div>`,
    }),
  };
}
