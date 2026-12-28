/* ============================================================
   rules/evolution.js — модель партии и общие расчёты по
   правилам настольной «Эволюции» (базовая игра + заготовка
   для сценария «Катаклизм»).

   Модуль ЧИСТЫЙ: никакого DOM, Storage и побочных эффектов,
   кроме нормализации переданного объекта комнаты. Его можно
   запускать и в браузере, и в Node для юнит-тестов.

   Что здесь живёт:
   - схема новых полей комнаты (room.game), вида (food, fat,
     usedProps, sleptTurn) и нормализация старых комнат;
   - формулы кормовой базы и броска кубиков;
   - потребность вида в еде и статус «накормлен / полон»;
   - подсчёт очков и тай-брейк;
   - порядок хода (следующий игрок, порядок от первого);
   - короткий журнал действий.

   ВАЖНО: на этапе 0 это только модель и расчёты. Игровые
   действия (кормление, эффекты свойств, запреты) подключаются
   на следующих этапах; до этого стол остаётся «песочницей».
   ============================================================ */
import { getFace } from '../data/deck.js';

/* ---------- Фазы хода (совпадают с порядком в data/phases.js) ---------- */
export const PHASE = Object.freeze({
  DEVELOPMENT: 0,
  FOOD_BASE: 1,
  FEEDING: 2,
  EXTINCTION: 3,
});
export const PHASE_COUNT = 4;

export const GAME_MODE = Object.freeze({
  BASE: 'base',
  CATACLYSM: 'cataclysm',
});

/* ---------- Базовые константы правил ---------- */
export const BASE_FOOD_NEED = 1; // любое животное требует хотя бы 1 еду
export const ANIMAL_POINTS = 2; // 2 очка за каждое выжившее животное
export const PROPERTY_POINTS = 1; // 1 очко за каждое свойство
export const LOG_LIMIT = 100;

/* Канонические ключи свойств. Имена граней в data/cards.js —
   русские, а расчёты и будущие механики удобнее вести по
   стабильным латинским ключам, совпадающим с id типов карт. */
export const PROPERTY_KEY_BY_NAME = Object.freeze({
  'Камуфляж': 'camouflage',
  'Норное': 'burrow',
  'Острое зрение': 'sharpvision',
  'Симбиоз': 'symbiosis',
  'Пиратство': 'piracy',
  'Топотун': 'stomper',
  'Отбрасывание хвоста': 'taildrop',
  'Спячка': 'hibernation',
  'Ядовитое': 'poisonous',
  'Взаимодействие': 'interaction',
  'Падальщик': 'scavenger',
  'Быстрое': 'fast',
  'Мимикрия': 'mimicry',
  'Водоплавающее': 'aquatic',
  'Паразит': 'parasite',
  'Хищник': 'predator',
  'Жировой запас': 'fat',
  'Сотрудничество': 'cooperation',
  'Большой': 'big',
});

export const ALL_PROPERTY_KEYS = Object.freeze(Object.values(PROPERTY_KEY_BY_NAME));

/* Свойства, повышающие потребность в еде (число в левом верхнем
   углу карты по правилам):
   «Большой» +1, «Хищник» +1, «Паразит» +2. */
export const FOOD_NEED_MODIFIERS = Object.freeze({
  big: 1,
  predator: 1,
  parasite: 2,
});

/* Дополнительные очки за свойства, требующие дополнительной еды:
   «Хищник» +1, «Большой» +1, «Паразит» +2. */
export const PROPERTY_POINT_BONUSES = Object.freeze({
  predator: 1,
  big: 1,
  parasite: 2,
});

/* Формула кормовой базы базовой игры по числу игроков:
   2 — 1 кубик +2, 3 — 2 кубика, 4 — 2 кубика +2;
   5–8 — игра с двумя наборами (3к6+2 / 3к6+4 / 4к6+2 / 4к6+4). */
export const FOOD_BASE_TABLE = Object.freeze({
  2: { dice: 1, bonus: 2 },
  3: { dice: 2, bonus: 0 },
  4: { dice: 2, bonus: 2 },
  5: { dice: 3, bonus: 2 },
  6: { dice: 3, bonus: 4 },
  7: { dice: 4, bonus: 2 },
  8: { dice: 4, bonus: 4 },
});

/* ============================================================
   Свойства и потребности вида
   ============================================================ */

/* Канонический ключ свойства для экземпляра карты-свойства
   (card = { typeId, face }). Возвращает null, если грань
   неизвестна. */
export function getPropertyKey(card){
  if (!card) return null;
  const face = getFace(card);
  return face ? (PROPERTY_KEY_BY_NAME[face.name] || null) : null;
}

export function hasProperty(species, key){
  return (species?.props || []).some(pc => getPropertyKey(pc) === key);
}

export function countProperties(species, key){
  return (species?.props || []).filter(pc => getPropertyKey(pc) === key).length;
}

/* Сколько фишек еды нужно виду, чтобы считаться накормленным:
   1 (база) + модификаторы всех его свойств. */
export function foodNeed(species){
  let need = BASE_FOOD_NEED;
  for (const pc of species?.props || []){
    const key = getPropertyKey(pc);
    if (key && FOOD_NEED_MODIFIERS[key]) need += FOOD_NEED_MODIFIERS[key];
  }
  return need;
}

/* Вместимость «Жирового запаса»: по одной жёлтой фишке на каждую
   карту свойства «Жировой запас». */
export function fatCapacity(species){
  return countProperties(species, 'fat');
}

/* Спячка в текущем ходу: sleptTurn хранит номер хода, в который
   вид использовал Спячку. Совпадение с game.turn = спит сейчас. */
export function isHibernating(room, species){
  const turn = room?.game?.turn;
  return !!turn && (species?.sleptTurn || 0) === turn;
}

/* Накормлен ли вид: хватает еды или он в Спячке. Жёлтые фишки
   жирового запаса НЕ считаются едой (правило «Норного»). */
export function isFed(room, species){
  if (!species) return false;
  if (isHibernating(room, species)) return true;
  return nonNegInt(species.food, 0) >= foodNeed(species);
}

export function isFatFull(species){
  return nonNegInt(species.fat, 0) >= fatCapacity(species);
}

/* Вид больше не может получать еду: накормлен и жир заполнен
   (либо спит — спящий не получает еду даже при незаполненном жире). */
export function isFull(room, species){
  if (!isFed(room, species)) return false;
  if (isHibernating(room, species)) return true;
  return isFatFull(species);
}

/* ============================================================
   Кормовая база и кубики
   ============================================================ */

/* { dice, bonus } для числа игроков и режима. null — если число
   игроков для этого режима не поддерживается. */
export function foodBaseFormula(playerCount, mode = GAME_MODE.BASE){
  const n = toInt(playerCount, 0);
  if (mode === GAME_MODE.CATACLYSM){
    // «Катаклизм»: 2 кубика + число игроков (сценарий для 2–6).
    return (n >= 2 && n <= 6) ? { dice: 2, bonus: n } : null;
  }
  const row = FOOD_BASE_TABLE[n];
  return row ? { dice: row.dice, bonus: row.bonus } : null;
}

/* Бросок кормовой базы. rng можно подменить в тестах (функция,
   возвращающая число в [0, 1)). Возвращает:
   { mode, dice: [...], diceSum, bonus, total }. */
export function rollFoodBase(playerCount, options = {}){
  const { mode = GAME_MODE.BASE, rng = Math.random } = options;
  const formula = foodBaseFormula(playerCount, mode);
  if (!formula) return null;

  const dice = [];
  for (let i = 0; i < formula.dice; i++){
    const raw = typeof rng === 'function' ? Number(rng()) : 0;
    const r = Number.isFinite(raw) ? Math.min(0.999999999, Math.max(0, raw)) : 0;
    dice.push(Math.floor(r * 6) + 1);
  }
  const diceSum = dice.reduce((sum, v) => sum + v, 0);
  return {
    mode,
    dice,
    diceSum,
    bonus: formula.bonus,
    total: diceSum + formula.bonus,
  };
}

/* ============================================================
   Подсчёт очков
   ============================================================ */

/* Уникальные карты свойств на выживших видах игрока. Парная карта
   лежит копией в props обоих видов с одним и тем же uid — считаем
   её один раз; «висящая» копия без живого партнёра не считается. */
export function collectScoringProperties(table){
  const species = Array.isArray(table) ? table : [];
  const aliveUids = new Set(species.map(sp => sp?.card?.uid).filter(Boolean));
  const seen = new Set();
  const props = [];
  for (const sp of species){
    for (const pc of sp?.props || []){
      if (pc?.pairWith && !aliveUids.has(pc.pairWith)) continue;
      const uid = pc?.uid;
      if (uid){
        if (seen.has(uid)) continue;
        seen.add(uid);
      }
      props.push(pc);
    }
  }
  return props;
}

export function scorePlayer(player){
  const table = Array.isArray(player?.table) ? player.table : [];
  const props = collectScoringProperties(table);
  let bonus = 0;
  for (const pc of props){
    bonus += PROPERTY_POINT_BONUSES[getPropertyKey(pc)] || 0;
  }
  const animals = table.length;
  const properties = props.length;
  const animalsPoints = animals * ANIMAL_POINTS;
  const propertiesPoints = properties * PROPERTY_POINTS;
  const total = animalsPoints + propertiesPoints + bonus;
  return {
    playerId: player?.id ?? null,
    name: player?.name || '',
    animals,
    animalsPoints,
    properties,
    propertiesPoints,
    bonus,
    total,
    discard: Array.isArray(player?.discard) ? player.discard.length : 0,
  };
}

/* Итоговый подсчёт по всем игрокам: сортировка по очкам, при
   равенстве — больше карт в сбросе. Возвращает { scores, winners };
   у каждой строки scores есть place (1, 2, ...; равные по обоим
   показателям делят место). */
export function scoreGame(room){
  const scores = (room?.players || []).map(scorePlayer);
  scores.sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total;
    if (b.discard !== a.discard) return b.discard - a.discard;
    return String(a.name).localeCompare(String(b.name));
  });
  let prev = null;
  scores.forEach((row, i) => {
    const tied = prev && row.total === prev.total && row.discard === prev.discard;
    row.place = tied ? prev.place : i + 1;
    prev = row;
  });
  const best = scores[0] || null;
  const winners = best
    ? scores.filter(s => s.total === best.total && s.discard === best.discard).map(s => s.playerId)
    : [];
  return { scores, winners };
}

/* ============================================================
   Игроки и порядок хода
   ============================================================ */

export function playerById(room, playerId){
  return (room?.players || []).find(p => p.id === playerId) || null;
}

export function playerIndex(room, playerId){
  return (room?.players || []).findIndex(p => p.id === playerId);
}

/* Следующий по часовой стрелке (по порядку посадки в players). */
export function nextPlayerId(room, playerId){
  const players = room?.players || [];
  if (!players.length) return null;
  const idx = players.findIndex(p => p.id === playerId);
  if (idx < 0) return players[0].id;
  return players[(idx + 1) % players.length].id;
}

/* Порядок обхода всех игроков, начиная с первого игрока. */
export function turnOrderIds(room, firstPlayerId){
  const players = room?.players || [];
  if (!players.length) return [];
  let idx = players.findIndex(p => p.id === firstPlayerId);
  if (idx < 0) idx = 0;
  return players.slice(idx).concat(players.slice(0, idx)).map(p => p.id);
}

/* ============================================================
   Схема данных и нормализация
   ============================================================ */

function toInt(value, fallback){
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function nonNegInt(value, fallback = 0){
  return Math.max(0, toInt(value, fallback));
}

function positiveInt(value, fallback = 1){
  const n = toInt(value, fallback);
  return n >= 1 ? n : fallback;
}

function clampPhase(value){
  const n = toInt(value, 0);
  return (n >= 0 && n < PHASE_COUNT) ? n : 0;
}

/* Поля вида, появившиеся на этапе 0:
   - food: число фишек еды на виде (красные + синие, они равнозначны);
   - fat: число жёлтых фишек в «Жировом запасе» (0..fatCapacity);
   - usedProps: uid свойств, использованных в текущем ходу (поворот карты);
   - sleptTurn: номер хода, в который вид погружался в Спячку (0 — никогда). */
export function normalizeSpecies(species){
  if (!species || typeof species !== 'object') return species;
  if (!Array.isArray(species.props)) species.props = [];
  species.food = nonNegInt(species.food, 0);
  // В старых комнатах цвет еды неизвестен. Считаем её красной.
  species.blueFood = Math.min(species.food, nonNegInt(species.blueFood));
  species.fat = Math.min(fatCapacity(species), nonNegInt(species.fat));
  if (!Array.isArray(species.usedProps)) species.usedProps = [];
  species.sleptTurn = nonNegInt(species.sleptTurn, 0);
  return species;
}

export function normalizePlayer(player){
  if (!player || typeof player !== 'object') return player;
  if (!Array.isArray(player.hand)) player.hand = [];
  if (!Array.isArray(player.table)) player.table = [];
  if (!Array.isArray(player.discard)) player.discard = [];
  player.table.forEach(normalizeSpecies);
  return player;
}

/* Состояние партии по умолчанию. turn — номер хода (1 = первый ход);
   phase — одна из PHASE; round — раунд внутри фазы развития/питания;
   firstPlayerId — первый игрок текущего хода; activePlayerId — чей
   сейчас шаг; passed — спасовавшие в фазе развития этого хода;
   foodBase — сколько красных фишек осталось в кормовой базе;
   dice/diceSum/diceBonus/diceTotal — последний бросок кормовой базы;
   isLastTurn — колода пуста, идёт последний ход; finished/scores —
   партия завершена и итоговый подсчёт; log — последние действия. */
export function defaultGameState(room){
  const players = Array.isArray(room?.players) ? room.players : [];
  const first = players[0]?.id ?? null;
  return {
    mode: GAME_MODE.BASE,
    autoTurns: false,
    step: 0,
    phaseStartedAt: 0,
    feedingFirstId: null,
    hunt: null,
    lastHunt: null,
    cooperationUsed: [],
    interactionUsed: [],
    stomped: [],
    pendingPairs: [],
    resumeMeal: false,
    turn: 1,
    phase: PHASE.DEVELOPMENT,
    round: 1,
    firstPlayerId: first,
    activePlayerId: first,
    passed: [],
    foodBase: 0,
    dice: [],
    diceSum: 0,
    diceBonus: 0,
    diceTotal: 0,
    isLastTurn: false,
    finished: false,
    scores: null,
    winners: [],
    lastDeal: [],
    log: [],
  };
}

/* Приводит комнату (в т.ч. созданную старой версией, без room.game
   и без полей вида) к актуальной схеме. Старые поля room.phase и
   room.foodCount читаются как начальные значения новых и затем
   зеркалируются обратно. Функция идемпотентна. */
export function normalizeRoom(room){
  if (!room || typeof room !== 'object') return room;
  if (!Array.isArray(room.players)) room.players = [];
  room.players.forEach(normalizePlayer);
  if (!Array.isArray(room.deck)) room.deck = [];

  const g = (room.game && typeof room.game === 'object') ? room.game : {};
  const first = playerById(room, g.firstPlayerId)
    ? g.firstPlayerId
    : (room.players[0]?.id ?? null);
  const active = playerById(room, g.activePlayerId) ? g.activePlayerId : first;
  const rawPhase = g.phase !== undefined ? g.phase : room.phase;
  const rawFood = g.foodBase !== undefined ? g.foodBase : room.foodCount;

  room.game = {
    mode: g.mode === GAME_MODE.CATACLYSM ? GAME_MODE.CATACLYSM : GAME_MODE.BASE,
    autoTurns: g.autoTurns === true,
    step: nonNegInt(g.step),
    phaseStartedAt: nonNegInt(g.phaseStartedAt),
    feedingFirstId: playerById(room, g.feedingFirstId)?.id ?? null,
    hunt: g.hunt && typeof g.hunt === 'object' ? g.hunt : null,
    lastHunt: g.lastHunt && typeof g.lastHunt.text === 'string' ? g.lastHunt : null,
    cooperationUsed: Array.isArray(g.cooperationUsed) ? g.cooperationUsed : [],
    interactionUsed: Array.isArray(g.interactionUsed) ? g.interactionUsed : [],
    stomped: Array.isArray(g.stomped) ? g.stomped : [],
    pendingPairs: Array.isArray(g.pendingPairs) ? g.pendingPairs : [],
    resumeMeal: !!g.resumeMeal,
    turn: positiveInt(g.turn, 1),
    phase: clampPhase(rawPhase),
    round: positiveInt(g.round, 1),
    firstPlayerId: first,
    activePlayerId: active,
    passed: Array.isArray(g.passed)
      ? g.passed.filter(id => !!playerById(room, id))
      : [],
    foodBase: nonNegInt(rawFood, 0),
    dice: Array.isArray(g.dice)
      ? g.dice.map(n => nonNegInt(n, 0)).filter(n => n >= 1 && n <= 6)
      : [],
    diceSum: nonNegInt(g.diceSum, 0),
    diceBonus: nonNegInt(g.diceBonus, 0),
    diceTotal: nonNegInt(g.diceTotal, 0),
    isLastTurn: !!g.isLastTurn,
    finished: !!g.finished,
    scores: Array.isArray(g.scores) ? g.scores : null,
    winners: Array.isArray(g.winners) ? g.winners : [],
    lastDeal: Array.isArray(g.lastDeal) ? g.lastDeal : [],
    log: Array.isArray(g.log)
      ? g.log.filter(e => e && typeof e === 'object').slice(-LOG_LIMIT)
      : [],
  };

  // Зеркалим старые поля, чтобы старые обработчики/клиенты видели то же.
  room.phase = room.game.phase;
  room.foodCount = room.game.foodBase;
  return room;
}

/* Псевдоним для мутаторов: гарантирует наличие room.game перед
   изменением полей партии. */
export function ensureGame(room){
  return normalizeRoom(room);
}

/* Сброс/инициализация состояния партии в начале игры. Возвращает
   новый room.game. */
export function initGameState(room, options = {}){
  normalizeRoom(room);
  const mode = options.mode === GAME_MODE.CATACLYSM ? GAME_MODE.CATACLYSM : GAME_MODE.BASE;
  const first = room.players[0]?.id ?? null;
  room.game = {
    ...defaultGameState(room),
    mode,
    firstPlayerId: first,
    activePlayerId: first,
  };
  room.phase = room.game.phase;
  room.foodCount = room.game.foodBase;
  return room.game;
}

export function setPhase(room, phase){
  const g = ensureGame(room).game;
  g.phase = clampPhase(phase);
  room.phase = g.phase;
  return g.phase;
}

export function setFoodBase(room, count){
  const g = ensureGame(room).game;
  g.foodBase = nonNegInt(count, 0);
  room.foodCount = g.foodBase;
  return g.foodBase;
}

export function addLogEntry(room, text, meta = {}){
  const g = ensureGame(room).game;
  const entry = {
    turn: g.turn,
    phase: g.phase,
    text: String(text),
    at: Date.now(),
    ...meta,
  };
  g.log = [...(g.log || []), entry].slice(-LOG_LIMIT);
  return entry;
}
