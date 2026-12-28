/* ============================================================
   storage/index.js — единая точка доступа к "серверу" комнаты.
   Под капотом может быть Firebase (для реального деплоя),
   встроенное хранилище Claude (для теста прямо в этом чате)
   или локальная память (офлайн-заглушка на одном устройстве).
   Остальной код всегда вызывает одни и те же функции и не знает,
   какой бэкенд используется.
   ============================================================ */
import * as Firebase from './backend-firebase.js';
import * as ClaudeKV from './backend-claude-kv.js';
import * as Local from './backend-local.js';

const POLL_INTERVAL_MS = 2500;

let mode = 'local'; // 'firebase' | 'claude' | 'local'

function roomKey(code){ return 'evo_room_' + code; }

export function init(){
  if (Firebase.tryInit()){
    mode = 'firebase';
  } else if (ClaudeKV.isAvailable()){
    mode = 'claude';
  } else {
    mode = 'local';
  }
  return mode;
}

export function getMode(){ return mode; }

export function now(){
  return mode === 'firebase' ? Firebase.serverNow() : Date.now();
}

export async function getRoom(code){
  const key = roomKey(code);
  if (mode === 'firebase') return Firebase.getRoom(key);
  if (mode === 'claude') return ClaudeKV.getRoom(key);
  return Local.getRoom(key);
}

function serialize(code, task){
  if (mode === 'claude' && navigator.locks) {
    return navigator.locks.request(roomKey(code), task);
  }
  return enqueueUpdate(task);
}

async function saveRoom(code, room){
  room.revision = (room.revision || 0) + 1;
  room.updatedAt = Math.max(Date.now(), (room.updatedAt || 0) + 1);
  const backend = mode === 'claude' ? ClaudeKV : Local;
  if (!await backend.saveRoom(roomKey(code), room)) throw Error('Room write failed');
}

export function createRoom(code, room){
  room.updatedAt = Date.now();
  if (mode === 'firebase') return Firebase.createRoom(roomKey(code), room);
  return serialize(code, async () => {
    if (await getRoom(code)) return false;
    await saveRoom(code, room);
    return true;
  });
}

/* Очередь мутаций внутри вкладки: даже если пользователь дважды
   быстро нажал на колоду, вторая мутация не начнётся, пока не
   завершится первая. */
let updateQueue = Promise.resolve();
function enqueueUpdate(task){
  const run = updateQueue.then(task, task);
  updateQueue = run.then(() => {}, () => {});
  return run;
}

export function updateRoom(code, mutatorFn){
  if (mode === 'firebase') {
    return enqueueUpdate(() => Firebase.updateRoom(roomKey(code), mutatorFn));
  }
  return serialize(code, async () => {
    const room = await getRoom(code);
    if (!room) return null;
    if (mutatorFn(room) !== false) await saveRoom(code, room);
    return room;
  });
}

export function subscribe(code, onChange){
  if (mode === 'firebase') return Firebase.subscribe(roomKey(code), onChange);
  let lastTs = 0;
  let stopped = false;
  let timer;
  async function poll(){
    try {
      const room = await getRoom(code);
      if (!stopped && room && room.updatedAt !== lastTs){
        lastTs = room.updatedAt;
        onChange(room);
      }
    } catch (error) {
      console.warn('Room refresh failed', error);
    } finally {
      if (!stopped) timer = setTimeout(poll, POLL_INTERVAL_MS);
    }
  }
  timer = setTimeout(poll, POLL_INTERVAL_MS);
  return () => { stopped = true; clearTimeout(timer); };
}
