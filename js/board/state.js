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
  const updated = await Storage.updateRoom(session.code, raw => {
    // Firebase не хранит пустые массивы. Каждый повтор транзакции
    // получает свежий снимок, включая комнаты прежних версий.
    ensureGame(raw);
    if (locked(raw.game)) return;
    mutatorFn(raw);
    normalizeRoom(raw); // в том числе только что выложенные виды
  });
  if (updated){
    room = normalizeRoom(updated);
    renderCallback();
  }
}
