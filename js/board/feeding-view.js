import { getRoom, mutate, myPlayer } from './state.js';
import { PHASES } from '../data/phases.js';
import { foodNeed, fatCapacity, isFed, isFull, isHibernating, setPhase } from '../rules/evolution.js';
import { applyRoll, prepareRoll, feed, convertFat, clearFood } from '../rules/feeding.js';

const byId = id => document.getElementById(id);
let target = null;

export function foodBadge(sp, owner){
  const mine = owner === 'player';
  const badge = document.createElement(mine ? 'button' : 'span');
  const room = getRoom();
  badge.className = 'food-badge';
  badge.classList.toggle('fed', isFed(room, sp));
  const capacity = fatCapacity(sp);
  const red = sp.food - sp.blueFood;
  const need = foodNeed(sp);
  const token = (color, value) => {
    const dot = document.createElement('i');
    dot.className = 'token ' + color;
    badge.append(dot, String(value));
  };
  if (red || !sp.blueFood) token('red', red);
  if (red && sp.blueFood) badge.append('+');
  if (sp.blueFood) token('blue', sp.blueFood);
  badge.append('/' + need);
  if (capacity) token('yellow', sp.fat + '/' + capacity);
  if (isHibernating(room, sp)) badge.append(' 💤');
  badge.title = (mine ? 'Кормить · ' : '') + 'Еда ' + sp.food + '/' + need +
    ' · красных ' + red + ', синих ' + sp.blueFood + ' · жир ' + sp.fat + '/' + capacity;
  badge.setAttribute('aria-label', badge.title);
  if (mine){
    // Не запускать перетаскивание и долгое нажатие на вид.
    badge.onpointerdown = e => e.stopPropagation();
    badge.onclick = () => {
      target = { playerId: myPlayer().id, uid: sp.card.uid };
      byId('feeding').showModal();
      renderFeeding(getRoom(), myPlayer());
    };
  }
  return badge;
}

// Искать вид заново при каждом повторе транзакции: порядок мог измениться.
function act(action){
  if (!target) return;
  const { playerId, uid } = target;
  return mutate(room => {
    const player = room.players.find(p => p.id === playerId);
    const species = player?.table.find(sp => sp.card.uid === uid);
    if (species) action(room, species);
  });
}

export function setupFeeding(){
  byId('rollFood').onclick = () => {
    const roll = prepareRoll(getRoom());
    if (roll) mutate(room => applyRoll(room, roll));
  };
  byId('phaseSelect').onclick = e => e.stopPropagation();
  byId('phaseSelect').onchange = e => {
    const phase = Number(e.target.value);
    mutate(room => setPhase(room, phase));
  };
  byId('feeding').onclose = () => { target = null; };
  byId('takeRed').onclick = () => act((room, sp) => feed(room, sp, 'red'));
  byId('takeBlue').onclick = () => act((room, sp) => feed(room, sp, 'blue'));
  byId('useFat').onclick = () => {
    const count = Number(byId('fatAmount').value);
    act((room, sp) => convertFat(room, sp, count));
  };
  byId('clearFood').onclick = () => act((room, sp) => clearFood(sp));
}

export function renderFeeding(room, me){
  const g = room.game;
  for (const id of ['bankTotal', 'foodCount', 'feedBank']) byId(id).textContent = g.foodBase;
  const phase = byId('phaseSelect');
  if (!phase.options.length) PHASES.forEach((p, i) => phase.add(new Option(p.title, i)));
  phase.value = g.phase;
  byId('rollResult').textContent = g.dice.length
    ? 'Бросок ' + g.dice.join(' + ') + (g.diceBonus ? ' + ' + g.diceBonus : '') + ' = ' + g.diceTotal
    : '';

  const dialog = byId('feeding');
  if (!dialog.open || !target) return;
  const idx = me.table.findIndex(sp => sp.card.uid === target.uid);
  if (me.id !== target.playerId || idx < 0) return dialog.close();
  const sp = me.table[idx];
  const status = isHibernating(room, sp) ? 'Спячка' : isFull(room, sp) ? 'Сыт'
    : isFed(room, sp) ? 'Еда пойдёт в запас' : 'Голоден';
  byId('feedingTitle').textContent = 'Вид ' + (idx + 1) + ' · ' + status;
  byId('feedStatus').replaceChildren(foodBadge(sp, 'preview'));
  byId('fatExchange').hidden = !sp.fat;
  const amount = byId('fatAmount');
  if (amount.options.length !== sp.fat){
    const previous = Number(amount.value);
    amount.replaceChildren();
    for (let n = 1; n <= sp.fat; n++) amount.add(new Option(n, n));
    amount.value = Math.min(previous || 1, sp.fat);
  }
}
