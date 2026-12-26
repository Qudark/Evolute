/* ============================================================
   storage/backend-firebase.js — бэкенд комнаты поверх Firebase
   Realtime Database. Настоящий realtime: subscribe отдаёт
   изменения мгновенно через встроенный listener firebase.
   ============================================================ */
import { FIREBASE_CONFIG } from '../config.js';

let db = null;

export function tryInit(){
  if (!FIREBASE_CONFIG.apiKey || !window.firebase) return false;
  try {
    firebase.initializeApp(FIREBASE_CONFIG);
    db = firebase.database();
    return true;
  } catch(e){
    console.warn('Firebase init failed, falling back', e);
    return false;
  }
}

export async function getRoom(key){
  const snap = await db.ref(key).get();
  return snap.exists() ? snap.val() : null;
}

export async function saveRoom(key, room){
  await db.ref(key).set(room);
  return true;
}

/* Атомарное чтение-изменение-запись через транзакцию RTDB.
   Если комната уже удалена или транзакция прервана — возвращаем null. */
export async function updateRoom(key, mutatorFn){
  let aborted = false;
  const result = await db.ref(key).transaction(current => {
    if (!current){ aborted = true; return; } // undefined прерывает транзакцию
    mutatorFn(current);
    current.updatedAt = Date.now();
    return current;
  }, null, false);
  if (aborted || !result || !result.committed) return null;
  return result.snapshot.exists() ? result.snapshot.val() : null;
}

export function subscribe(key, onChange){
  const ref = db.ref(key);
  const handler = snap => { if (snap.exists()) onChange(snap.val()); };
  ref.on('value', handler);
  return () => ref.off('value', handler);
}
