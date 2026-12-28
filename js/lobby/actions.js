/* ============================================================
   lobby/actions.js — «Создать комнату» / «Войти в комнату»:
   валидация полей, запись в storage, обновление сессии.
   ============================================================ */
import * as Storage from '../storage/index.js';
import { setSession, getSavedPlayerId } from '../session.js';
import { genCode, genId } from './codegen.js';

function newPlayer(id, name){
  return { id, name, hand: [], table: [], discard: [] };
}

export async function onCreate({ name, maxPlayers, onError, onSuccess }){
  if (!name){ onError('Введите имя.'); return; }

  const playerId = genId();
  for (let attempt = 0; attempt < 5; attempt++){
    const code = genCode();
    const room = {
      code, maxPlayers, status: 'lobby',
      players: [newPlayer(playerId, name)],
      deck: [], foodCount: 0, phase: 0, createdAt: Date.now(),
    };
    try {
      if (!await Storage.createRoom(code, room)) continue;
    } catch {
      break;
    }
    setSession({ code, playerId, name });
    onSuccess(room);
    return;
  }
  onError('Не удалось создать комнату, попробуйте ещё раз.');
}

export async function onJoin({ code, name, onError, onSuccess }){
  code = (code || '').replace(/\s/g, '').toUpperCase();
  if (code.length !== 4) return onError('Введите код комнаты из четырёх символов.');
  if (!name) return onError('Введите имя.');
  const playerId = genId();
  const sameName = p => p.name.toLowerCase() === name.toLowerCase();
  let room;
  try {
    // Повторяем только идемпотентный вход. У KV нет транзакций между устройствами.
    for (let attempt = 0; attempt < 3; attempt++){
      room = await Storage.updateRoom(code, current => {
        if (current.status !== 'lobby' || current.players.length >= current.maxPlayers ||
            current.players.some(sameName)) return false;
        current.players.push(newPlayer(playerId, name));
      });
      if (Storage.getMode() !== 'claude' || !room?.players.some(p => p.id === playerId)) break;
      room = await Storage.getRoom(code);
      if (!room || room.players.some(sameName)) break;
    }
  } catch {
    return onError('Не удалось подключиться, попробуйте ещё раз.');
  }
  if (!room) return onError('Комната с таким кодом не найдена.');
  const existing = room.players.find(sameName);
  if (!existing){
    if (room.status !== 'lobby') return onError('Игра уже началась, подключиться новым игроком нельзя.');
    if (room.players.length >= room.maxPlayers) return onError('Комната заполнена.');
    return onError('Не удалось подтвердить вход, попробуйте ещё раз.');
  }
  if (existing.id !== playerId && room.status !== 'lobby' && getSavedPlayerId(code, name) !== existing.id){
    return onError('Это имя уже занято в игре. Продолжить партию под ним можно только из того браузера, где вы её начинали.');
  }
  setSession({ code, playerId: existing.id, name: existing.name });
  onSuccess(room);
}
