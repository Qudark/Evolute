/* ============================================================
   drag/index.js — перетаскивание карт указателем (мышь и палец).
   Нативный HTML5 drag-and-drop плохо работает на телефонах,
   поэтому тут всё сделано на Pointer Events вручную:
   зажали карту -> она "приклеивается" к пальцу -> отпустили
   над зоной с классом .dropzone -> вызывается колбэк.
   ============================================================ */
import { createGhost, moveGhost, removeGhost } from './ghost.js';
import { zoneUnder, highlightZone, clearZoneHighlight, zoneToPayload } from './dropzone.js';

let active = false;
const activeListeners = new Set();

function setDragging(v){
  const next = !!v;
  if (next === active) return;
  active = next;
  activeListeners.forEach(fn => {
    try { fn(active); } catch(err){ console.error(err); }
  });
}

export function isDragging(){ return active; }

/* Подписка на начало/окончание любого перетаскивания (карта из руки,
   вид на столе, колода). Возвращает функцию отписки. */
export function onActiveChange(fn){
  activeListeners.add(fn);
  return () => activeListeners.delete(fn);
}

/* Позволяет другим модулям (например, жесту руки-гармошки в
   hand-view.js, у которого своя, более сложная логика перетаскивания)
   пометить "идёт перетаскивание" без использования makeDraggable(). */
export function setActive(v){ setDragging(v); }

export function makeDraggable(el, data, onDrop, onTap){
  el.setAttribute('data-draggable', 'true');
  el.addEventListener('pointerdown', (e) => startDrag(e, el, data, onDrop, onTap));
}

function startDrag(e, el, payload, onDropCb, onTap){
  if (e.button === 2) return; // правая кнопка мыши — игнор
  e.preventDefault();
  setDragging(true);

  const pointerId = e.pointerId;
  let moved = false;
  const outsideTap = ev => Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > 6;
  try { el.setPointerCapture(pointerId); } catch(err){ /* не критично */ }

  const rect = el.getBoundingClientRect();
  const ghost = createGhost(el, rect);
  el.style.opacity = '0.35';

  const offX = e.clientX - rect.left;
  const offY = e.clientY - rect.top;

  function move(ev){
    if (ev.pointerId !== pointerId) return;
    moved ||= outsideTap(ev);
    moveGhost(ghost, ev.clientX - offX, ev.clientY - offY);
    const zone = zoneUnder(ev.clientX, ev.clientY, ghost);
    highlightZone(zone);
  }

  function up(ev){
    if (ev.pointerId !== pointerId) return;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    try { el.releasePointerCapture(pointerId); } catch(err){ /* не критично */ }
    clearZoneHighlight();

    const zone = zoneUnder(ev.clientX, ev.clientY, ghost);

    // Сначала вызываем колбэк, ПОТОМ чистим ghost/opacity.
    if (ev.type !== 'pointercancel'){
      if (!moved && !outsideTap(ev) && onTap) onTap();
      else if (zone && onDropCb) onDropCb(payload, zoneToPayload(zone));
    }

    removeGhost(ghost);
    el.style.opacity = '';
    setDragging(false);
  }

  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}
