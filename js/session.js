/* ============================================================
   session.js — данные о том, кто мы в текущей вкладке:
   { code, playerId, name }. Живёт только в памяти, не хранится
   на сервере отдельно от комнаты.

   Дополнительно запоминаем в localStorage, каким playerId игрок
   входил в комнату (code + имя). Это нужно, чтобы после старта
   партии под существующим именем мог войти только тот же браузер,
   где игрок начинал игру (см. lobby/actions.js).
   ============================================================ */
const SAVED_KEY = 'evo_saved_players_v1';

let session = null;

function storageKey(code, name){
  return String(code || '').trim().toUpperCase() + '|' + String(name || '').trim().toLowerCase();
}

function readSavedPlayers(){
  try {
    const raw = localStorage.getItem(SAVED_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch(e){
    return {};
  }
}

export function getSession(){ return session; }

export function rememberPlayer(code, playerId, name){
  if (!code || !playerId || !name) return;
  try {
    const all = readSavedPlayers();
    all[storageKey(code, name)] = { playerId, name: String(name).trim(), savedAt: Date.now() };
    localStorage.setItem(SAVED_KEY, JSON.stringify(all));
  } catch(e){ /* localStorage может быть недоступен — просто не запоминаем */ }
}

export function getSavedPlayerId(code, name){
  const entry = readSavedPlayers()[storageKey(code, name)];
  return entry && entry.playerId ? entry.playerId : null;
}

export function setSession(next){
  session = next;
  if (next && next.code && next.playerId && next.name){
    rememberPlayer(next.code, next.playerId, next.name);
  }
}
