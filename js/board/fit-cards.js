// Оба ряда получают один размер карты. Считаем его после построения
// обоих рядов, включая имя соперника, счётчики и отступы.
const CARD_ASPECT = 82 / 112;
const resizeRows = new ResizeObserver(fitBoardCards);
let observedBoard;

export function fitBoardCards(){
  const player = document.getElementById('playerTable');
  const opponents = document.getElementById('opponentScroll');
  const board = player.closest('.game-table');
  if (observedBoard !== board){
    observedBoard = board;
    resizeRows.observe(player);
    resizeRows.observe(opponents);
  }
  if (!player.clientHeight || !opponents.clientHeight) return;

  const rows = [player, ...opponents.querySelectorAll('.opponent-table')];
  const top = opponents.getBoundingClientRect().top - opponents.scrollTop;
  let space = Infinity;
  let overhead = 0;
  for (const row of rows){
    const style = getComputedStyle(row);
    const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    const height = row === player ? player.clientHeight :
      opponents.clientHeight - (row.getBoundingClientRect().top - top);
    space = Math.min(space, height - padding);
    for (const card of row.querySelectorAll('.species .minicard')){
      overhead = Math.max(overhead, card.closest('.species').offsetHeight - card.offsetHeight);
    }
  }

  const h = Math.max(44, Math.min(132, Math.floor(space - overhead) - 1));
  if (board.style.getPropertyValue('--card-h') !== h + 'px'){
    board.style.setProperty('--card-h', h + 'px');
    board.style.setProperty('--card-w', Math.round(h * CARD_ASPECT) + 'px');
  }
  for (const row of rows){
    row.classList.toggle('row-overflow', row.scrollWidth > row.clientWidth + 1);
  }
}
