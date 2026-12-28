import { getRoom, myPlayer, mutate } from './state.js';
import { now } from '../storage/index.js';
import { PHASE, isFed } from '../rules/evolution.js';
import { canReceive } from '../rules/feeding.js';
import { takeFood } from '../rules/turns.js';

let selection = null;
const el = id => document.getElementById(id);

export function refreshSelection(){
  const room = getRoom();
  const g = room.game;
  const me = myPlayer();
  if (!selection || room.code !== selection.code || g.step !== selection.step ||
      g.activePlayerId !== me.id || g.phase !== PHASE.FEEDING || !g.foodBase ||
      g.hunt || g.pendingPairs.length) selection = null;

  const table = el('playerTable');
  table.classList.toggle('selecting-food', !!selection);
  el('foodPool').setAttribute('aria-pressed',String(!!selection));
  el('foodTip').hidden = !selection;
  el('turnPrompt').hidden = !!selection;
  for (const card of table.querySelectorAll('.player-species')){
    const sp = me.table.find(s => s.card.uid === card.dataset.speciesUid);
    const eligible = selection && sp && canReceive(room,me,sp);
    card.classList.toggle('meal-target',!!eligible);
    card.classList.toggle('needs-food',!!eligible && !isFed(room,sp));
    card.classList.toggle('stores-fat',!!eligible && isFed(room,sp));
  }
}

export function setupFoodSelection(){
  const pool = el('foodPool');
  const table = el('playerTable');
  function cancel(){
    if (!selection) return;
    selection = null;
    refreshSelection();
  }
  pool.onclick = () => {
    if (selection) return cancel();
    const room = getRoom();
    selection = {code:room.code, step:room.game.step};
    refreshSelection();
  };
  table.addEventListener('click', event => {
    if (!selection) return;
    const card = event.target.closest('.player-species');
    if (!card) return;
    // Работает и для счётчика, который обычно открывает меню вида.
    event.stopPropagation();
    if (!card.classList.contains('meal-target')) return;
    const {step} = selection;
    const id = myPlayer().id;
    const uid = card.dataset.speciesUid;
    cancel();
    mutate(r => takeFood(r,id,uid,step,now()));
  },true);
  document.addEventListener('click', event => {
    if (!pool.contains(event.target) && !table.contains(event.target)) cancel();
  },true);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') cancel();
  });
}
