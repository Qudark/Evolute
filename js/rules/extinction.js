import { isFed, playerById, turnOrderIds, scoreGame } from './evolution.js';
import { discardAnimal } from './predation.js';
import { clearFood } from './feeding.js';

export const dies = (room, sp) => !!sp.poisoned || !isFed(room,sp);

// Сначала фиксируем весь список погибших, чтобы порядок снятия парных
// свойств не влиял на выживание. В сброс идёт одна копия каждой пары.
export function resolveExtinction(room){
  const g = room.game;
  const order = turnOrderIds(room,g.firstPlayerId);
  const report = order.map(playerId => {
    const player = playerById(room,playerId);
    const lost = player.table.filter(sp => dies(room,sp));
    for (const sp of lost) discardAnimal(player,sp.card.uid);
    const survived = player.table.length;
    const quota = !survived && !player.hand.length ? 6 : survived + 1;
    return {playerId, lost:lost.length, survived, requested:g.isLastTurn ? 0 : quota, dealt:0};
  });
  g.lastDeal = report;
  if (g.isLastTurn){
    const {scores,winners} = scoreGame(room);
    Object.assign(g,{scores,winners,finished:true,step:g.step + 1});
    return;
  }

  // По одной карте каждому за круг, пока хватает колоды.
  for (let pass = 0; room.deck.length && report.some(row => row.requested > pass); pass++){
    for (const row of report){
      if (!room.deck.length) break;
      if (row.requested <= pass) continue;
      playerById(room,row.playerId).hand.push(room.deck.pop());
      row.dealt++;
    }
  }
  g.isLastTurn = room.deck.length === 0;
  for (const player of room.players){
    for (const sp of player.table){
      clearFood(sp);
      sp.usedProps = [];
      delete sp.wasHungry;
    }
  }
}
