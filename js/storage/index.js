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

export async function saveRoom(code, room){
  room.updatedAt = Date.now();
  const key = roomKey(code);
  if (mode === 'firebase') return Firebase.saveRoom(key, room);
  if (mode === 'claude') return ClaudeKV.saveRoom(key, room);
  return Local.saveRoom(key, room);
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

/* Читает свежую копию, применяет мутатор, сохраняет.
   На Firebase — атомарная транзакция RTDB (защищает и от гонки
   между разными вкладками/устройствами). На «claude»/«local»
   остаётся read-modify-write, но последовательный в рамках вкладки. */
export function updateRoom(code, mutatorFn){
  return enqueueUpdate(async () => {
    if (mode === 'firebase') return Firebase.updateRoom(roomKey(code), mutatorFn);
    const room = await getRoom(code);
    if (!room) return null;
    mutatorFn(room);
    await saveRoom(code, room);
    return room;
  });
}

/* Подписка на изменения комнаты.
   Firebase — настоящий realtime (мгновенно).
   Claude/local — обычный опрос раз в 2.5 сек.
   Возвращает функцию отписки. */
export function subscribe(code, onChange){
  if (mode === 'firebase'){
    return Firebase.subscribe(roomKey(code), onChange);
  }
  let lastTs = 0;
  const timer = setInterval(async () => {
    const room = await getRoom(code);
    if (room && room.updatedAt !== lastTs){
      lastTs = room.updatedAt;
      onChange(room);
    }
  }, POLL_INTERVAL_MS);
  return () => clearInterval(timer);
}
