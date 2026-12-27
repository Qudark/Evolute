import {
  PHASE, isFed, isFull, nextPlayerId, playerById, turnOrderIds, setFoodBase, setPhase,
} from './evolution.js';
import { applyRoll, clearFood, convertFat, feed, prepareRoll } from './feeding.js';

export const ROLL_MS = 4200;
export const EMPTY_MS = 2000;

function pick(ids, rng){
  return ids[Math.floor(rng() * ids.length)];
}

function enterPhase(room, phase, now){
  setPhase(room, phase);
  room.game.phaseStartedAt = now;
  room.game.round = 1;
  room.game.step++;
}

export function startTurns(room, now, rng = Math.random){
  const first = pick(room.players.map(p => p.id), rng);
  Object.assign(room.game, {
    autoTurns:true, firstPlayerId:first, activePlayerId:first, passed:[], step:0,
  });
  enterPhase(room, PHASE.DEVELOPMENT, now);
}

export function ready(room, playerId, step, now, rng = Math.random){
  const g = room.game;
  if (!g.autoTurns || g.phase !== PHASE.DEVELOPMENT || g.step !== step ||
      g.activePlayerId !== playerId || g.passed.includes(playerId)) return;
  g.passed.push(playerId);
  const next = turnOrderIds(room, playerId).find(id => !g.passed.includes(id));
  if (next){
    g.activePlayerId = next;
    g.step++;
    return;
  }
  // Один результат для всего стола. Во время анимации база ещё пуста.
  const roll = prepareRoll(room, rng);
  if (!roll) return;
  applyRoll(room, roll);
  setFoodBase(room, 0);
  enterPhase(room, PHASE.FOOD_BASE, now);
}

export function canEat(room, player){
  return player.table.some(sp => !isFull(room, sp));
}

function eligible(room){
  return room.players.filter(p => canEat(room, p)).map(p => p.id);
}

function nextTurn(room, now){
  for (const player of room.players){
    for (const sp of player.table){
      sp.wasHungry = !isFed(room, sp);
      clearFood(sp);
      sp.usedProps = [];
    }
  }
  const first = nextPlayerId(room, room.game.firstPlayerId);
  setFoodBase(room, 0);
  enterPhase(room, PHASE.DEVELOPMENT, now);
  Object.assign(room.game, {
    turn:room.game.turn + 1, firstPlayerId:first, activePlayerId:first,
    feedingFirstId:null, passed:[],
  });
}

function advanceFeeding(room, now){
  const g = room.game;
  const order = turnOrderIds(room, g.feedingFirstId);
  const current = order.indexOf(g.activePlayerId);
  for (let i = 1; g.foodBase && i <= order.length; i++){
    const index = (current + i) % order.length;
    const player = playerById(room, order[index]);
    if (!canEat(room, player)) continue;
    if (index <= current) g.round++;
    g.activePlayerId = player.id;
    g.step++;
    return;
  }
  // База исчерпана или все сыты и запасы заполнены.
  nextTurn(room, now);
}

// Общий срок перехода позволяет любому клиенту продолжить партию после
// перезагрузки или ухода создателя комнаты.
export function transitionAt(room){
  const g = room.game;
  if (!g.autoTurns) return null;
  if (g.phase === PHASE.FOOD_BASE) return g.phaseStartedAt + ROLL_MS;
  if (g.phase === PHASE.FEEDING && (!g.foodBase || !canEat(room, playerById(room, g.activePlayerId)))){
    return g.phaseStartedAt + EMPTY_MS;
  }
  return null;
}

export function tick(room, step, now, rng = Math.random){
  const deadline = transitionAt(room);
  if (room.game.step !== step || deadline === null || now < deadline) return;
  if (room.game.phase === PHASE.FOOD_BASE){
    const ids = eligible(room);
    const first = ids.length ? pick(ids, rng) : room.game.firstPlayerId;
    setFoodBase(room, room.game.diceTotal);
    enterPhase(room, PHASE.FEEDING, now);
    Object.assign(room.game, { feedingFirstId:first, activePlayerId:first, passed:[] });
  } else {
    advanceFeeding(room, now);
  }
}

// step меняется даже если одним и тем же игроком делается следующий ход.
export function takeFood(room, playerId, uid, step, now, fatCount = null){
  const g = room.game;
  if (!g.autoTurns || g.phase !== PHASE.FEEDING || g.step !== step ||
      g.activePlayerId !== playerId || !g.foodBase) return false;
  const sp = playerById(room, playerId)?.table.find(item => item.card.uid === uid);
  if (!sp) return false;
  const success = fatCount === null ? feed(room, sp, 'red') : convertFat(room, sp, fatCount);
  if (!success) return false;
  advanceFeeding(room, now);
  return true;
}

export function adjustBase(room, delta, step, now){
  const g = room.game;
  if (g.autoTurns && (g.phase !== PHASE.FEEDING || g.step !== step)) return;
  setFoodBase(room, g.foodBase + delta);
  if (g.autoTurns && !room.game.foodBase) nextTurn(room, now);
}
