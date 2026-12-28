import { getType } from '../data/deck.js';

const el = id => document.getElementById(id);
let active = null;
let stepKey = '';

// Общая зона действий на столе. Только обязательная защита ждёт ответа.
export function isOpen(id){
  return active?.id === id;
}

export function closePanel(id){
  if (!active || (id && !isOpen(id))) return;
  const {id:current, cleanup} = active;
  active = null;
  el(current).hidden = true;
  el('inlineActions').hidden = true;
  cleanup?.();
}

export function openPanel(id, cleanup){
  if (isOpen('defense') || isOpen(id)) return;
  closePanel();
  active = {id,cleanup};
  el(id).hidden = false;
  el('inlineActions').hidden = false;
  el('inlineActions').scrollTop = 0;
}

export function syncPanel(room,me){
  const {step,turn,phase,activePlayerId} = room.game;
  const key = JSON.stringify([room.code,me.id,turn,phase,step,activePlayerId]);
  if (stepKey !== key && (room.game.autoTurns || !isOpen('tableSettings'))) closePanel();
  stepKey = key;
}

export function setupActions(){
  el('menuDots').onclick = () => {
    if (isOpen('tableSettings')) closePanel();
    else openPanel('tableSettings');
  };
  el('inlineActions').addEventListener('click', event => {
    if (event.target.closest('[data-cancel]')) closePanel();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !isOpen('defense')) closePanel();
  });
}

function choices(title, items, cleanup){
  closePanel('cardChoice');
  el('choiceTitle').textContent = title;
  el('cardOptions').replaceChildren(...items.map(([name,select]) => {
    const button = document.createElement('button');
    button.textContent = name;
    button.onclick = () => {
      closePanel('cardChoice');
      select();
    };
    return button;
  }));
  openPanel('cardChoice',cleanup);
}

export function chooseFace(typeId, onChoose){
  choices('Выберите свойство',getType(typeId).faces.map((face,i) =>
    [face.icon + ' ' + face.name, () => onChoose(i)]));
}

export function chooseSymbiontSide(onChoose){
  choices('Кто станет симбионтом?',[
    ['← Левый вид', () => onChoose('left')],
    ['Правый вид →', () => onChoose('right')],
  ]);
}

export function chooseDiscard(card, discard){
  if (isOpen('defense')) return;
  choices('Вид ' + (Number(card.dataset.zoneSpecies) + 1) + ' со свойствами',
    [['В сброс', discard]], () => card.classList.remove('marked-discard'));
  card.classList.add('marked-discard');
}
