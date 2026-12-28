/* ============================================================
   storage/backend-firebase.js — бэкенд комнаты поверх Firebase
   Realtime Database. Настоящий realtime: subscribe отдаёт
   изменения мгновенно через встроенный listener firebase.
   ============================================================ */
import { FIREBASE_CONFIG } from '../config.js';

let db = null;
let serverOffset = 0;

export function serverNow(){
  return Date.now() + serverOffset;
}

export function tryInit(){
  if (!FIREBASE_CONFIG.apiKey || !window.firebase) return false;
  try {
    firebase.initializeApp(FIREBASE_CONFIG);
    db = firebase.database();
    db.ref('.info/serverTimeOffset').on('value', snap => { serverOffset = snap.val() || 0; });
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

export async function createRoom(key, room){
  const result = await db.ref(key).transaction(current => current === null ? room : undefined, null, false);
  return result.committed;
}

export async function updateRoom(key, mutatorFn){
  const result = await db.ref(key).transaction(current => {
    // При холодном кеше Firebase сначала может передать null.
    // Возвращаем его для сверки с сервером и повтора на актуальных данных.
    if (!current) return null;
    if (mutatorFn(current) === false) return;
    current.revision = (current.revision || 0) + 1;
    current.updatedAt = Date.now();
    return current;
  }, null, false);
  return result.snapshot.val();
}

export function subscribe(key, onChange){
  const ref = db.ref(key);
  const handler = snap => { if (snap.exists()) onChange(snap.val()); };
  ref.on('value', handler);
  return () => ref.off('value', handler);
}
