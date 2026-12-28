/* ============================================================
   board/state.js — текущая комната в памяти вкладки, поиск
   "себя" среди игроков и mutate() — read-modify-write в
   storage с последующим автоматическим перерисовыванием.
   render.js регистрируется через setRenderCallback() из
   board/index.js при входе в комнату, чтобы избежать
   циклического импорта state.js <-> render.js.
   ============================================================ */
import * as Storage from '../storage/index.js';
import { getSession } from '../session.js';
import { ensureGame, normalizeRoom, PHASE } from '../rules/evolution.js';

let room = null;
let renderCallback = () => {};

export function getRoom(){ return room; }

export function setRoom(next){ room = normalizeRoom(next); }

// Подписка Firebase и результат транзакции могут прийти в любом порядке.
export function acceptSnapshot(next){
  if (next.code === room?.code && next.revision && room.revision &&
      (next.revision < room.revision ||
       (next.revision === room.revision && next.updatedAt === room.updatedAt))) return false;
  setRoom(next);
  return true;
}

export function setRenderCallback(fn){ renderCallback = fn; }

export function myPlayer(){
  const session = getSession();
  return room.players.find(p => p.id === session.playerId);
}

export async function mutate(mutatorFn, {transition = false} = {}){
  const session = getSession();
  const turn = room?.game?.turn;
  const locked = g => g?.finished || (g?.autoTurns && !transition &&
    (g.phase === PHASE.EXTINCTION || g.turn !== turn));
  if (locked(room?.game)) return;
  const errorTag = document.getElementById('syncError');
  let updated;
  try {
    updated = await Storage.updateRoom(session.code, raw => {
      // Firebase не хранит пустые массивы. Каждый повтор транзакции
      // получает свежий снимок, включая комнаты прежних версий.
      ensureGame(raw);
      if (locked(raw.game)) return false;
      mutatorFn(raw);
      normalizeRoom(raw); // в том числе только что выложенные виды
    });
    if (!updated) throw Error('Room unavailable');
    if (getSession()?.code !== session.code) return;
    errorTag.hidden = true;
  } catch (error) {
    if (getSession()?.code !== session.code) return;
    console.warn('Room update failed', error);
    errorTag.textContent = 'Не удалось подтвердить ход. Проверьте соединение и состояние стола.';
    errorTag.hidden = false;
    // Не повторять действие: запись могла пройти до обрыва связи.
    updated = await Storage.getRoom(session.code).catch(() => null);
    if (transition && getSession()?.code === session.code &&
        (!updated || updated.game?.step === room.game?.step)) throw error;
  }
  if (updated && getSession()?.code === session.code && acceptSnapshot(updated)){
    renderCallback();
  }
}
