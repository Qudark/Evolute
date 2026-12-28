/* ============================================================
   board/fit-cards.js — автоподгонка размера карт-видов под
   РЕАЛЬНО доступное место в зоне (стол соперника / стол игрока).

   Раньше размер карты (--card-w/--card-h) считался только от
   vh/vw всего экрана (01-tokens.css) — это не учитывало, сколько
   именно места этой конкретной зоне оставили её соседи (шапка,
   колода/сброс, рука). Из-за этого на зону могло просто не
   хватать места, и подпись/теги под картой обрезались.

   Здесь мы вместо гадания меряем DOM напрямую: берём уже
   отрисованные карточки вида, узнаём, сколько места у них
   реально съедают подпись+теги+отступы (то, что НЕ сама
   картинка карты), и от фактической высоты зоны вычитаем именно
   это — остаток и есть честный размер карты. Найденный размер
   пишем в CSS-переменные прямо на контейнере зоны — они
   каскадом уходят вниз, на .minicard и на min-height самой
   зоны (07-game-table.css / 08-player-area.css).
   ============================================================ */

const CARD_ASPECT = 82 / 112; // ширина/высота — как у клампов в 01-tokens.css
const MIN_CARD_H = 44;
const MAX_CARD_H = 132;

// Рука и панель хода могут изменить высоту рядов уже после рендера.
const resizeRows = new ResizeObserver(entries => {
  for (const { target } of entries) {
    if (!target.clientHeight) continue;
    fitCardsToZone(target);
    if (target.id === 'playerTable') alignScrollableRow(target);
    else target.querySelectorAll('.opponent-table').forEach(alignScrollableRow);
  }
});

export function fitCardsToZone(zoneEl){
  if (!zoneEl) return;
  resizeRows.observe(zoneEl);

  // У соперника имя внутри слота занимает место до начала ряда.
  // В карусели фиксированное имя уже исключено из высоты opponentScroll.
  const rows = zoneEl.id === 'playerTable' ? [zoneEl] : zoneEl.querySelectorAll('.opponent-table');
  const zoneTop = zoneEl.getBoundingClientRect().top;
  const height = zoneEl.clientHeight;
  let available = Infinity;
  for (const row of rows){
    const style = getComputedStyle(row);
    const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    const before = row === zoneEl ? 0 : row.getBoundingClientRect().top - zoneTop + zoneEl.scrollTop;
    for (const card of row.querySelectorAll('.species .minicard')){
      const reserve = card.closest('.species').offsetHeight - card.offsetHeight;
      available = Math.min(available, height - before - padding - reserve);
    }
  }
  if (!Number.isFinite(available)) return;
  available = Math.floor(available) - 1;
  const h = Math.max(MIN_CARD_H, Math.min(MAX_CARD_H, available));
  const w = Math.round(h * CARD_ASPECT);

  if (zoneEl.style.getPropertyValue('--card-h') === h + 'px') return;
  zoneEl.style.setProperty('--card-h', h + 'px');
  zoneEl.style.setProperty('--card-w', w + 'px');
}

/**
 * Ряд с горизонтальным скроллом (.opponent-table / .player-table)
 * по умолчанию центрирует карточки, пока они помещаются целиком —
 * так выглядит аккуратнее, если карточек мало. Но стоило раньше
 * положиться на CSS `justify-content: safe center` (он должен сам
 * откатываться на выравнивание по краю, когда контент не влезает),
 * и это оказалось ненадёжно: при переполнении ряд всё равно мог
 * оказаться отцентрирован, из-за чего первая карточка пряталась
 * слева непонятным отступом, а последняя вылезала за правый край
 * экрана — визуально казалось, что ряд "сдвинут не туда".
 * Проверяем сами через реальные размеры DOM и явно переключаем
 * класс — либо контент помещается (центр), либо нет (по левому
 * краю, и тогда именно скролл, а не центрирование, показывает
 * остальное). Вызывать ПОСЛЕ того, как размер карточек уже
 * подогнан (fitCardsToZone), иначе scrollWidth ещё не окончательный.
 *
 * @param {HTMLElement} rowEl — сам скроллящийся ряд (.opponent-table
 *   или .player-table), НЕ его внешняя зона.
 */
export function alignScrollableRow(rowEl){
  if (!rowEl) return;
  const overflowing = rowEl.scrollWidth > rowEl.clientWidth + 1; // +1 — запас на субпиксельное округление
  rowEl.classList.toggle('row-overflow', overflowing);
}
