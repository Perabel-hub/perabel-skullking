import { createTableExecutor, type OptionValues, type Table, type TableGame } from '@perabel-hub/game-core';
import { CARDS, bonusCards, deck, playable, resolve, kindOf, type Play } from './cards.js';

export const options = {
  rounds: { values: [5, 7, 10], default: 10 },
  expansion: { values: [true, false], default: false },
} as const;

/** One trick somebody took: the card that took it, and every card that brought a bonus with what it is worth. */
export interface WonTrick { card: number; as?: Play['as']; bonus: { card: number; points: number }[] }
export interface SkullView {
  round: number;
  rounds: number;
  cards: number;
  /** Hidden until everyone has chosen. */
  bids: (number | null)[];
  won: number[];
  bonus: number[];
  counts: number[];
  trick: Play[];
  /** The seat that leads the first round, drawn by lot. Matches from before that have none and began with seat 0. */
  first?: number;
  lead: number;
  /** The seat that takes the finished trick, null when it was destroyed. */
  taken?: number | null;
  /** The tricks each seat has taken in this round. */
  tricks: WonTrick[][];
  /** The round that has just been counted, kept while the points are shown. `extra` are bonus points beyond those of the tricks. */
  scored?: { round: number; cards: number; seats: { bid: number; won: number; points: number; extra: number; tricks: WonTrick[] }[] };
  history: { bid: number; won: number; points: number }[][];
}
export interface SkullHand { cards: number[]; bid: number | null; playable: number[] }
interface Secret { alliances: [number, number][] }
/** Long enough to see every trick counted, the bids decided and the new points, and then to look at the points for three seconds. */
export const showTime = (most: number) => 2500 + most * 420 + 3000;
/** Everybody first looks at the cards of a finished trick, then its winner is shown, then each bonus, and then the cards are taken. */
const trickTime = (bonuses: number, drama: number) => 3900 + bonuses * 260 + drama;
/** How much longer the last card keeps everybody looking: the Skull King catches pirate after pirate, and the mermaid sings when all three characters have met. */
export function dramaTime(plays: Play[]): number {
  const kinds = plays.map(kindOf), all = (some: typeof kinds) => (['pirate', 'king', 'mermaid'] as const).every(kind => some.includes(kind));
  if (kinds.includes('kraken') || kinds.includes('whale')) return 0;
  if (all(kinds)) return all(kinds.slice(0, -1)) ? 0 : 1900;
  return kinds.at(-1) === 'king' ? kinds.filter(kind => kind === 'pirate').length * 620 : 0;
}
type T = Table<SkullView, SkullHand, Secret, OptionValues<typeof options>>;

function deal(t: T) {
  const v = t.view;
  v.round++;
  const pack = t.shuffle(deck(!!t.options.expansion));
  v.cards = Math.min(v.round, Math.floor(pack.length / t.count));
  t.state.hands = t.seats.map(seat => ({
    cards: pack.slice(seat * v.cards, (seat + 1) * v.cards).sort((a, b) => a - b), bid: null, playable: [],
  }));
  t.secret.alliances = [];
  Object.assign(v, {
    bids: t.seats.map(() => null), won: t.seats.map(() => 0), bonus: t.seats.map(() => 0),
    tricks: t.seats.map(() => []), counts: t.seats.map(() => v.cards), trick: [], taken: undefined, lead: ((v.first ?? 0) + v.round - 1) % t.count,
  });
  t.event('deal', { round: v.round });
  t.ask('bid', t.seats);
}

function next(t: T, seat: number) {
  t.hands.forEach((hand, i) => { hand.playable = i === seat ? playable(hand.cards, t.view.trick) : []; });
  t.ask('play', seat);
}

export function roundPoints(cards: number, bid: number, won: number, bonus: number) {
  if (bid === 0) return won === 0 ? 10 * cards + bonus : -10 * cards;
  return bid === won ? 20 * bid + bonus : -10 * Math.abs(bid - won);
}

function endRound(t: T) {
  const v = t.view, inTricks = [...v.bonus];
  for (const [a, b] of t.secret.alliances) if (v.bids[a] === v.won[a] && v.bids[b] === v.won[b]) {
    v.bonus[a] += 20;
    v.bonus[b] += 20;
  }
  v.history.push(t.seats.map(i => {
    const points = roundPoints(v.cards, v.bids[i]!, v.won[i], v.bonus[i]);
    t.scores[i] += points;
    return { bid: v.bids[i]!, won: v.won[i], points };
  }));
  v.scored = {
    round: v.round, cards: v.cards,
    // A match that began before tricks were kept has none for its running round.
    seats: v.history.at(-1)!.map((seat, i) => ({ ...seat, extra: v.bonus[i] - inTricks[i], tricks: v.tricks?.[i] ?? [] })),
  };
  t.event('round', { round: v.round });
  if (v.round >= v.rounds) t.finishByScore(`${v.rounds}라운드를 모두 마쳤어요.`);
  else t.pause('scored', showTime(Math.max(...v.won)));
}

export const skullking: TableGame<SkullView, SkullHand, Secret, typeof options> = {
  gameType: 'skullking',
  // Two players would need the ghost hand of the two-player rules.
  counts: [3, 4, 5, 6, 7, 8],
  options,
  setup(t) {
    t.state.view = {
      round: 0, rounds: Number(t.options.rounds), cards: 0, bids: [], won: [], bonus: [], counts: [], trick: [], first: t.random(t.count), lead: 0, tricks: [], history: [],
    };
    deal(t);
  },
  act(t, seat, action) {
    const v = t.view, hand = t.hands[seat];
    // Matches that were between two rounds before the results were left out.
    if (t.stage === 'roundEnd' && action.type === 'ready') {
      if (t.answered(seat)) deal(t);
      return;
    }
    if (t.stage === 'bid' && action.type === 'bid') {
      const bid = action.bid as number;
      if (!Number.isInteger(bid) || bid < 0 || bid > v.cards) throw new Error('예상 승수를 확인해 주세요.');
      hand.bid = bid;
      if (!t.answered(seat)) return;
      v.bids = t.hands.map(h => h.bid);
      t.event('bids', { bids: v.bids });
      next(t, v.lead);
      return;
    }
    if (t.stage !== 'play' || action.type !== 'play') throw new Error('지금은 할 수 없는 동작이에요.');
    const card = action.card as number;
    if (!playable(hand.cards, v.trick).includes(card)) throw new Error('낼 수 없는 카드예요.');
    const play: Play = { seat, card };
    if (CARDS[card].kind === 'tigress') {
      if (action.as !== 'pirate' && action.as !== 'escape') throw new Error('티그리스를 해적과 백기 중에서 선택해 주세요.');
      play.as = action.as;
    }
    hand.cards = hand.cards.filter(id => id !== card);
    hand.playable = [];
    v.counts[seat]--;
    v.trick.push(play);
    t.event('play', { ...play });
    if (v.trick.length < t.count) return next(t, (seat + 1) % t.count);
    const { winner, next: leader } = resolve(v.trick);
    v.taken = winner;
    v.lead = leader;
    if (winner !== null) {
      v.won[winner]++;
      const bonus = bonusCards(v.trick, winner), { card, as } = v.trick.find(one => one.seat === winner)!;
      v.bonus[winner] += bonus.reduce((sum, { points }) => sum + points, 0);
      v.tricks?.[winner].push({ card, ...(as ? { as } : {}), bonus });
      for (const other of v.trick) if (kindOf(other) === 'loot' && other.seat !== winner) t.secret.alliances.push([other.seat, winner]);
    }
    t.event('trick', { seat: winner ?? undefined });
    t.pause('taken', trickTime(winner === null ? 0 : bonusCards(v.trick, winner).length, dramaTime(v.trick)));
  },
  resume(t) {
    const v = t.view;
    if (t.stage === 'scored') return deal(t);
    v.trick = [];
    v.taken = undefined;
    if (v.counts.some(n => n > 0)) next(t, v.lead);
    else endRound(t);
  },
  auto(t, seat) {
    const { cards } = t.hands[seat];
    if (t.stage === 'roundEnd') return { type: 'ready' };
    if (t.stage === 'bid') {
      const strong = cards.filter(id => ['pirate', 'king', 'mermaid', 'tigress'].includes(CARDS[id].kind) || (CARDS[id].suit === 3 && CARDS[id].rank! > 9));
      return { type: 'bid', bid: strong.length };
    }
    const legal = playable(cards, t.view.trick);
    const card = legal.find(id => CARDS[id].kind === 'number') ?? legal[0];
    return { type: 'play', card, as: 'escape' };
  },
};
export const execute = createTableExecutor(skullking);
