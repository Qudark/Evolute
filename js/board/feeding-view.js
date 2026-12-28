import { getRoom, mutate, myPlayer } from './state.js';
import { PHASES } from '../data/phases.js';
import { PHASE, foodNeed, fatCapacity, isFed, isFull, isHibernating, setPhase } from '../rules/evolution.js';
import { takeFood, extraFood } from '../rules/turns.js';
import { now } from '../storage/index.js';
import { applyRoll, prepareRoll, feed, convertFat, clearFood, canReceive } from '../rules/feeding.js';

const byId = id => document.getElementById(id);
let target = null;

export function foodBadge(sp, owner){
  const mine = owner === 'player';
  const badge = document.createElement(mine ? 'button' : 'span');
  const room = getRoom();
  badge.className = 'food-badge';
  if (sp.wasHungry && room.game.phase === PHASE.DEVELOPMENT){
    badge.classList.add('hungry');
    badge.append('⚠');
  }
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
  if (sp.poisoned) badge.append(' ☠');
  badge.title = (mine ? 'Кормить · ' : '') + 'Еда ' + sp.food + '/' + need +
    ' · красных ' + red + ', синих ' + sp.blueFood + ' · жир ' + sp.fat + '/' + capacity;
  if (badge.classList.contains('hungry')) badge.title += ' · Недокормлен в прошлом ходу';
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
    if (species && !room.game.hunt && !room.game.pendingPairs.length) action(room, species);
  });
}

function meal(fatCount = null){
  const g = getRoom().game;
  if (!g.autoTurns){
    return act((room, sp) => fatCount === null ? feed(room, sp, 'red') : convertFat(room, sp, fatCount));
  }
  if (!target) return;
  const {playerId, uid} = target;
  byId('feeding').close();
  return mutate(room => takeFood(room, playerId, uid, g.step, now(), fatCount));
}

export function setupFeeding(){
  byId('rollFood').onclick = () => {
    const roll = prepareRoll(getRoom());
    if (roll) mutate(room => { if (!room.game.autoTurns) applyRoll(room, roll); });
  };
  byId('phaseSelect').onclick = e => e.stopPropagation();
  byId('phaseSelect').onchange = e => {
    const phase = Number(e.target.value);
    mutate(room => { if (!room.game.autoTurns) setPhase(room, phase); });
  };
  byId('feeding').onclose = () => { target = null; };
  byId('takeRed').onclick = () => meal();
  byId('takeBlue').onclick = () => act((room, sp) => extraFood(room, sp, now()));
  byId('useFat').onclick = () => {
    const count = Number(byId('fatAmount').value);
    meal(count);
  };
  byId('clearFood').onclick = () => act((room, sp) => clearFood(sp));
}

export function renderFeeding(room, me){
  const g = room.game;
  for (const id of ['bankTotal', 'foodCount', 'feedBank']) byId(id).textContent = g.foodBase;
  const phase = byId('phaseSelect');
  phase.hidden = byId('rollFood').hidden = g.autoTurns;
  const manual = !g.autoTurns || (g.phase === PHASE.FEEDING && !g.hunt && !g.pendingPairs.length);
  byId('foodMinus').hidden = byId('foodPlus').hidden = !manual;
  const hint = byId('turnMenuHint');
  hint.hidden = !g.autoTurns;
  hint.textContent = manual ? 'Нажмите на фишки в центре стола и выберите вид.'
    : 'База определяется автоматически после готовности всех игроков.';
  if (!phase.options.length) PHASES.forEach((p, i) => phase.add(new Option(p.title, i)));
  phase.value = g.phase;
  byId('rollResult').textContent = g.dice.length && manual
    ? 'Бросок ' + g.dice.join(' + ') + (g.diceBonus ? ' + ' + g.diceBonus : '') + ' = ' + g.diceTotal
    : '';

  const dialog = byId('feeding');
  if (!dialog.open || !target) return;
  const idx = me.table.findIndex(sp => sp.card.uid === target.uid);
  if (me.id !== target.playerId || idx < 0) return dialog.close();
  const sp = me.table[idx];
  const myMeal = g.phase === PHASE.FEEDING && g.activePlayerId === me.id && !g.hunt && !g.pendingPairs.length;
  byId('takeRed').hidden = g.autoTurns && (!myMeal || !g.foodBase || !canReceive(room,me,sp));
  const status = isHibernating(room, sp) ? 'Спячка' : isFull(room, sp) ? 'Сыт'
    : isFed(room, sp) ? 'Еда пойдёт в запас' : 'Голоден';
  byId('feedingTitle').textContent = 'Вид ' + (idx + 1) + ' · ' + status;
  byId('feedStatus').replaceChildren(foodBadge(sp, 'preview'));
  byId('fatExchange').hidden = !sp.fat || (g.autoTurns && !myMeal);
  const amount = byId('fatAmount');
  if (amount.options.length !== sp.fat){
    const previous = Number(amount.value);
    amount.replaceChildren();
    for (let n = 1; n <= sp.fat; n++) amount.add(new Option(n, n));
    amount.value = Math.min(previous || 1, sp.fat);
  }
}
