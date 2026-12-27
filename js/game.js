// The rules. Every function takes a state and returns a new one, and knows
// nothing about screens or clocks.

const shuffle = (list, rng) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

function drawName(state, rng) {
  let deck = state.deck;
  if (!deck.length) {
    deck = shuffle(state.names, rng);
    // Do not repeat the name that was just played.
    if (deck.length > 1 && deck[0] === state.firstName) deck.push(deck.shift());
  }
  return { ...state, firstName: deck[0], deck: deck.slice(1), answers: [], rejected: [], freshName: true };
}

export function createGroup({ players, lives, names, rng = Math.random }) {
  const state = {
    mode: 'group',
    startLives: lives,
    phase: 'pass', // pass, turn, judge, over
    players: players.map(name => ({ name, lives, total: 0 })),
    turn: 0,
    names,
    deck: shuffle(names, rng),
    firstName: null,
    outcome: null, // how the last turn ended: { player, result: 'safe' | 'lost' | 'out', firstName }
    judging: null,
    winner: null,
  };
  return drawName(state, rng);
}

export function createSolo({ firstName }) {
  return {
    mode: 'solo', phase: 'pass', players: [{ name: 'You', lives: 1, total: 0 }], turn: 0,
    firstName, answers: [], rejected: [], pending: [], judging: null, freshName: true,
  };
}

export const startTurn = state =>
  state.phase === 'pass' ? { ...state, phase: 'turn', turnCount: 0, freshName: false } : state;

const accept = (state, { id, label }) => ({
  ...state,
  turnCount: state.turnCount + 1,
  answers: [...state.answers, { id, label, player: state.turn }],
  players: state.players.map((p, i) => (i === state.turn ? { ...p, total: p.total + 1 } : p)),
});

export const isUsed = (state, id) => state.answers.some(a => a.id === id);

/** A name from the database. Returns { state, result: 'ok' | 'repeat' | 'ignored' }. */
export function answer(state, item) {
  if (state.phase !== 'turn') return { state, result: 'ignored' };
  if (isUsed(state, item.id)) return { state, result: 'repeat' };
  return { state: accept(state, item), result: 'ok' };
}

/** A name that is not in the database. Group play stops to vote; solo saves it for the end. */
export function answerUnknown(state, item) {
  if (state.phase !== 'turn') return { state, result: 'ignored' };
  if (isUsed(state, item.id)) return { state, result: 'repeat' };
  if (state.rejected.includes(item.id)) return { state, result: 'rejected' };
  if (state.mode === 'solo') {
    if (state.pending.some(p => p.id === item.id)) return { state, result: 'repeat' };
    return { state: { ...state, pending: [...state.pending, item] }, result: 'pending' };
  }
  return { state: { ...state, phase: 'judge', judging: item }, result: 'judge' };
}

export function judge(state, counts) {
  if (state.phase !== 'judge') return state;
  const item = state.judging;
  const back = { ...state, phase: 'turn', judging: null };
  return counts ? accept(back, item) : { ...back, rejected: [...back.rejected, item.id] };
}

const nextAlive = state => {
  let i = state.turn;
  do i = (i + 1) % state.players.length; while (!state.players[i].lives);
  return i;
};

/** Hand the phone on. Only allowed after at least one accepted name. */
export function pass(state) {
  if (state.mode !== 'group' || state.phase !== 'turn' || !state.turnCount) return state;
  return {
    ...state, phase: 'pass', turn: nextAlive(state),
    outcome: { player: state.turn, result: 'safe', firstName: state.firstName },
  };
}

/** The clock ran out. */
export function expire(state, rng = Math.random) {
  if (state.phase !== 'turn') return state;
  if (state.mode === 'solo') return { ...state, phase: 'over' };
  if (state.turnCount) return pass(state);
  const players = state.players.map((p, i) => (i === state.turn ? { ...p, lives: p.lives - 1 } : p));
  const lost = {
    ...state, players,
    outcome: { player: state.turn, result: players[state.turn].lives ? 'lost' : 'out', firstName: state.firstName },
  };
  const alive = players.filter(p => p.lives);
  if (alive.length === 1) return { ...lost, phase: 'over', winner: players.indexOf(alive[0]) };
  return drawName({ ...lost, phase: 'pass', turn: nextAlive(lost) }, rng);
}

/** Solo results: include or leave out a name that was not in the database. */
export function togglePending(state, id) {
  return { ...state, pending: state.pending.map(p => (p.id === id ? { ...p, counted: !p.counted } : p)) };
}

export const soloScore = state => state.answers.length + state.pending.filter(p => p.counted).length;
