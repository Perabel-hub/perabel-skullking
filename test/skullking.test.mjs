import assert from 'node:assert/strict';
import test from 'node:test';
import { skullking, dramaTime, roundPoints, showTime } from '../dist/skullking/skullking.js';
import { CARDS, bonusCards, deck, playable, resolve, trickBonus } from '../dist/skullking/cards.js';
import { contract, playOut, table } from './table.mjs';

contract(test, skullking, (t, seat) => {
  const { cards, playable: legal } = t.hands[seat];
  if (t.state.stage === 'bid') return { type: 'bid', bid: t.random(cards.length + 1) };
  if (t.state.stage === 'play') return { type: 'play', card: legal[t.random(legal.length)], as: t.random(2) ? 'pirate' : 'escape' };
});
const special = (kind, n = 0) => CARDS.filter(c => c.kind === kind)[n].id;
const number = (suit, rank) => suit * 14 + rank - 1;
const trick = (...cards) => cards.map((card, seat) => typeof card === 'number' ? { seat, card } : { seat, ...card });
const wins = (...cards) => resolve(trick(...cards)).winner;

test('has 70 cards, or 74 with the expansion', () => {
  assert.equal(deck(false).length, 70);
  assert.equal(deck(true).length, 74);
});
test('decides tricks between suits, trump and characters', () => {
  assert.equal(wins(number(0, 5), number(1, 14), number(0, 9)), 2);
  assert.equal(wins(number(0, 14), number(3, 1), number(0, 9)), 1);
  assert.equal(wins(special('escape'), number(2, 2), number(1, 13)), 1);
  assert.equal(wins(special('escape'), special('escape', 1)), 0);
  assert.equal(wins(number(3, 14), special('mermaid'), number(0, 1)), 1);
  assert.equal(wins(special('mermaid'), special('pirate'), special('pirate', 1)), 1);
  assert.equal(wins(special('pirate'), special('king')), 1);
  assert.equal(wins(special('king'), special('mermaid')), 1);
  assert.equal(wins(special('pirate'), special('king'), special('mermaid')), 2);
  const three = [special('pirate'), special('king'), special('mermaid')];
  for (const [a, b, c] of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) assert.equal(wins(three[a], three[b], three[c]), [a, b, c].indexOf(2));
  assert.equal(wins({ card: special('tigress'), as: 'escape' }, number(0, 1)), 1);
  assert.equal(wins({ card: special('tigress'), as: 'pirate' }, number(3, 14)), 0);
});
test('waits longer for what the last card sets off', () => {
  const pirate = special('pirate'), other = special('pirate', 1), king = special('king'), mermaid = special('mermaid'), time = (...cards) => dramaTime(trick(...cards));
  assert.equal(time(pirate, number(0, 1)), 0);
  assert.equal(time(pirate, other, king), 1240);
  assert.equal(time(pirate, king, mermaid), 1900);
  assert.equal(time(pirate, king, mermaid, number(0, 1)), 0);
  assert.equal(time(pirate, king, mermaid, special('kraken')), 0);
});
test('leaves three seconds to look at the points once they are counted', () => {
  // The screen takes 600 ms, 420 for each trick of the best player, 1500 for the bids and a moment for the points to change.
  for (const most of [0, 1, 10]) assert.ok(showTime(most) - (600 + most * 420 + 1500) >= 3000);
});
test('the kraken destroys a trick and the whale strips it to numbers', () => {
  assert.deepEqual(resolve(trick(number(0, 5), special('kraken'), number(0, 9))), { winner: null, next: 2 });
  assert.equal(wins(number(3, 5), special('whale'), number(1, 9), special('king')), 2);
  assert.deepEqual(resolve(trick(special('pirate'), special('whale'))), { winner: null, next: 1 });
  assert.equal(resolve(trick(special('whale'), number(0, 3), special('kraken'))).winner, null);
});
test('follows suit but always allows special cards', () => {
  const hand = [number(0, 3), number(1, 4), special('pirate')];
  assert.deepEqual(playable(hand, trick(number(0, 8))), [number(0, 3), special('pirate')]);
  assert.deepEqual(playable(hand, trick(number(2, 8))), hand);
  assert.deepEqual(playable(hand, trick(special('pirate', 1), number(0, 8))), hand);
  assert.deepEqual(playable(hand, trick(special('escape'), number(1, 8))), [number(1, 4), special('pirate')]);
});
test('pays bids and bonuses', () => {
  assert.equal(roundPoints(5, 3, 3, 30), 90);
  assert.equal(roundPoints(5, 3, 1, 30), -20);
  assert.equal(roundPoints(7, 0, 0, 0), 70);
  assert.equal(roundPoints(7, 0, 2, 0), -70);
  assert.equal(trickBonus(trick(special('pirate'), special('king'), number(3, 14)), 1), 50);
  assert.equal(trickBonus(trick(special('king'), special('mermaid'), number(0, 14)), 1), 50);
});
test('keeps bids hidden until everyone has chosen', () => {
  const t = table(skullking, { count: 3 }).start().send(1, { type: 'bid', bid: 1 });
  assert.deepEqual(t.view.bids, [null, null, null]);
  t.send(0, { type: 'bid', bid: 0 }).send(2, { type: 'bid', bid: 1 });
  assert.deepEqual(t.view.bids, [0, 1, 1]);
});
test('every trick of a round is accounted for', () => {
  playOut(table(skullking, { count: 8, seed: 11 }), undefined, t => {
    if (t.state.stage === 'taken' && !t.view.counts.some(Boolean)) assert.equal(t.view.won.reduce((a, b) => a + b), t.view.cards);
    assert.notEqual(t.state.stage, 'roundEnd');
    assert.ok(t.view.cards * 8 <= 70);
  });
});

test('needs three players', () => assert.throws(() => table(skullking, { count: 2 }).start()));

test('the points of a round are shown for a moment, and the next one is dealt by itself', () => {
  let shown = 0;
  playOut(table(skullking, { count: 4, seed: 5 }), undefined, t => {
    const { scored, history, round } = t.view;
    if (t.state.stage !== 'scored') return;
    shown++;
    assert.equal(scored.round, round);
    assert.equal(history.length, round);
    assert.deepEqual(t.state.turnIds, []);
    scored.seats.forEach((seat, i) => {
      assert.equal(seat.tricks.length, seat.won);
      const bonus = seat.extra + seat.tricks.flatMap(trick => trick.bonus).reduce((sum, { points }) => sum + points, 0);
      assert.equal(seat.points, roundPoints(scored.cards, seat.bid, seat.won, bonus));
      assert.equal(seat.points, history.at(-1)[i].points);
    });
    assert.deepEqual(t.state.scores, t.state.scores.map((_, seat) => history.reduce((sum, seats) => sum + seats[seat].points, 0)));
    const next = structuredClone(t.room);
    t.advance();
    assert.equal(t.state.stage, 'bid');
    assert.equal(t.hands[0].cards.length, round + 1);
    t.room = next;
  });
  assert.equal(shown, 9);
});
test('says which cards of a trick bring a bonus', () => {
  assert.deepEqual(bonusCards(trick(special('pirate'), special('king'), special('pirate', 1), number(3, 14)), 1),
    [{ card: special('pirate'), points: 30 }, { card: special('pirate', 1), points: 30 }, { card: number(3, 14), points: 20 }]);
  assert.deepEqual(bonusCards(trick(number(0, 14), special('whale'), special('king')), 0), [{ card: number(0, 14), points: 10 }]);
});

test('pays the bonuses of the classic rules', () => {
  const worth = (...cards) => { const played = trick(...cards); return trickBonus(played, resolve(played).winner); };
  for (const suit of [0, 1, 2]) assert.equal(worth(number(suit, 14), number(suit, 2)), 10);
  assert.equal(worth(number(3, 14), number(0, 2)), 20);
  assert.equal(worth(special('pirate'), special('mermaid'), special('mermaid', 1)), 40);
  assert.equal(worth({ card: special('tigress'), as: 'pirate' }, special('mermaid')), 20);
  assert.equal(worth(special('king'), special('pirate'), special('pirate', 1), { card: special('tigress'), as: 'pirate' }), 90);
  assert.equal(worth(special('king'), { card: special('tigress'), as: 'escape' }), 0);
  assert.equal(worth(special('king'), special('mermaid'), special('pirate')), 40);
  // A wrong bid brings none of them.
  assert.equal(roundPoints(4, 2, 2, 50), 90);
  assert.equal(roundPoints(4, 2, 1, 50), -10);
  assert.equal(roundPoints(4, 0, 1, 50), -40);
});
/** Plays the first round with the card each seat holds and the bids of all seats. */
function oneTrick(cards, bids) {
  const t = table(skullking, { count: cards.length, options: { expansion: true } }).start();
  t.edit(state => { state.view.lead = 0; });
  t.hands.forEach((hand, seat) => { hand.cards = [cards[seat]]; });
  bids.forEach((bid, seat) => t.send(seat, { type: 'bid', bid }));
  cards.forEach((card, seat) => t.send(seat, { type: 'play', card }));
  return t;
}
test('loot makes an alliance that pays both, and only if both bids are exact', () => {
  for (const [bids, points] of [[[0, 1, 0], [30, 40, 10]], [[1, 1, 0], [-10, 20, 10]], [[0, 0, 0], [10, -10, 10]]]) {
    const t = oneTrick([special('loot'), number(0, 9), number(0, 3)], bids);
    t.advance();
    assert.deepEqual(t.view.scored.seats.map(seat => seat.points), points);
  }
});
test('a finished trick stays on the table long enough to be looked at', () => {
  const t = oneTrick([number(0, 14), number(0, 9), number(0, 3)], [1, 0, 0]);
  assert.equal(t.state.stage, 'taken');
  assert.equal(t.view.trick.length, 3);
  assert.equal(t.state.wakeAt - 1_000_000, 4160);
});

test('the seat that leads the first round is drawn by lot, and the lead then goes round the table', () => {
  const firsts = new Set();
  for (let seed = 0; seed < 40; seed++) firsts.add(table(skullking, { count: 4, seed }).start().view.lead);
  assert.deepEqual([...firsts].sort(), [0, 1, 2, 3]);
  const leads = new Map();
  playOut(table(skullking, { count: 4, seed: 6 }), undefined, t => { if (t.state.stage === 'bid') leads.set(t.view.round, t.view.lead); });
  for (const [round, lead] of leads) assert.equal(lead, (leads.get(1) + round - 1) % 4);
  assert.ok(leads.size > 1);
});

test('only the classic points are left, whatever an older room still asks for', () => {
  assert.equal('scoring' in skullking.options, false);
  const t = table(skullking, { count: 3, options: { scoring: 'rascal' } }).start();
  assert.equal('scoring' in t.state.options, false);
});
