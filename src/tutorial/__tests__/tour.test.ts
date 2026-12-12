import { TOUR, TOUR_KEY, markTourSeen, placeCard, resetTour, tourSeen } from '../tour';

function memStore() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
}

describe('opening tour', () => {
  it('is short, starts with the island and ends with the core idea', () => {
    expect(TOUR.length).toBeLessThanOrEqual(8);
    expect(TOUR[0].target).toBeUndefined();
    expect(TOUR[TOUR.length - 1].title).toMatch(/evolution follows/i);
    for (const s of TOUR) expect(s.text.split(' ').length).toBeLessThan(30);
  });

  it('covers skinks, genes, speed, interventions and the notebook', () => {
    const ids = TOUR.map(s => s.id);
    expect(ids).toEqual(expect.arrayContaining(['skink', 'genes', 'time', 'kit', 'notebook']));
    expect(TOUR.find(s => s.id === 'skink')!.waitForSelect).toBe(true);
    // the gene step comes right after the player has picked a skink
    expect(ids.indexOf('genes')).toBe(ids.indexOf('skink') + 1);
  });

  it('remembers completion next to the other island-evolution keys', () => {
    const s = memStore();
    expect(TOUR_KEY.startsWith('island-evolution.')).toBe(true);
    expect(tourSeen(s)).toBe(false);
    markTourSeen(s);
    expect(tourSeen(s)).toBe(true);
    resetTour(s);
    expect(tourSeen(s)).toBe(false);
  });

  it('survives blocked storage', () => {
    const bad = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } };
    expect(tourSeen(bad)).toBe(false);
    expect(() => markTourSeen(bad)).not.toThrow();
    expect(() => resetTour(bad)).not.toThrow();
    expect(tourSeen(null)).toBe(false);
  });

  it('places the card beside its target and on screen', () => {
    const view = { width: 390, height: 844 }, card = { width: 340, height: 160 };
    // toolbar near the top: card goes below it
    const top = placeCard({ left: 8, top: 66, width: 374, height: 48 }, card, view);
    expect(top.top).toBe(66 + 48 + 14);
    // field kit at the bottom: card goes above it
    const bottom = placeCard({ left: 8, top: 770, width: 374, height: 66 }, card, view);
    expect(bottom.top).toBe(770 - 160 - 14);
    // a target in the far right corner still keeps the card inside the screen
    const corner = placeCard({ left: 300, top: 8, width: 82, height: 52 }, card, view);
    expect(corner.left + card.width).toBeLessThanOrEqual(view.width - 12);
    // a tall bottom sheet leaves the card clamped at the top margin rather than off screen
    const sheet = placeCard({ left: 8, top: 100, width: 374, height: 736 }, card, view);
    expect(sheet.top).toBeGreaterThanOrEqual(12);
    expect(placeCard(null, card, view).left).toBe(25);
    // the tall desktop inspector: the card sits beside it
    const side = placeCard({ left: 16, top: 112, width: 318, height: 620 }, card, { width: 1440, height: 900 });
    expect(side).toEqual({ left: 16 + 318 + 14, top: 112 });
  });
});
