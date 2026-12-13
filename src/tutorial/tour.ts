/**
 * The opening tour: a handful of coach marks shown the first time a student
 * opens an island (sandbox or scenario). Pure data and storage, so it can be
 * tested without a DOM; the overlay lives in ui/Tutorial.tsx.
 */

export type TourStepId = 'welcome' | 'skink' | 'genes' | 'time' | 'kit' | 'notebook' | 'idea';

export interface TourStep {
  id: TourStepId;
  title: string;
  text: string;
  /** CSS selector of the element to spotlight; none = a card over the island. */
  target?: string;
  /** The step waits for the player to select a skink before moving on. */
  waitForSelect?: boolean;
  /** Close the skink inspector on entering, so the rest of the interface is visible on phones. */
  deselect?: boolean;
}

export const TOUR: readonly TourStep[] = [
  { id: 'welcome', title: 'Welcome to Calder Island',
    text: 'Every skink here carries genes for colour, size and tail length. You can’t change their genes. You can change their island.' },
  { id: 'skink', title: 'Meet a skink', waitForSelect: true,
    text: 'Tap any skink on the island to take a closer look.' },
  { id: 'genes', title: 'Its genes', target: '#inspector',
    text: 'Each gene is a pair of letters, one from each parent. A capital letter is dominant: if it’s there, it shows.' },
  { id: 'time', title: 'Time', target: '#controls', deselect: true,
    text: 'Pause, play or fast-forward. At normal speed a new generation hatches every few minutes.' },
  { id: 'kit', title: 'Your field kit', target: '#kit', deselect: true,
    text: 'Help the skinks with food, water, shelter or plants, or switch to Hinder to test which skinks cope. Actions cost points, which refill a little each day.' },
  { id: 'notebook', title: 'Research notebook', target: '#pop', deselect: true,
    text: 'Charts of the population and its genes over time, and a journal that writes up what you discover.' },
  { id: 'idea', title: 'You shape the island. Evolution follows.',
    text: 'Skinks that suit the island live longer and have more young, so their genes become more common. Watch which ones thrive.' },
];

export const TOUR_KEY = 'island-evolution.tutorial';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStore(): Store | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

/** True once the tour has been finished or skipped. Blocked storage counts as not seen. */
export function tourSeen(store: Store | null = defaultStore()): boolean {
  try { return store?.getItem(TOUR_KEY) === 'done'; } catch { return false; }
}

export function markTourSeen(store: Store | null = defaultStore()) {
  try { store?.setItem(TOUR_KEY, 'done'); } catch { /* private mode: the tour shows again next time */ }
}

/** Replay from the title screen: the tour runs again on the next island. */
export function resetTour(store: Store | null = defaultStore()) {
  try { store?.removeItem(TOUR_KEY); } catch { /* ignore */ }
}

/**
 * Where the tour card sits next to a spotlighted element, kept on screen.
 * Below the target when it is in the top half of the screen, above it otherwise.
 */
export function placeCard(
  target: { left: number; top: number; width: number; height: number } | null,
  card: { width: number; height: number },
  view: { width: number; height: number },
  gap = 14, margin = 12,
): { left: number; top: number } {
  const clampX = (x: number) => Math.min(Math.max(margin, x), Math.max(margin, view.width - card.width - margin));
  const clampY = (y: number) => Math.min(Math.max(margin, y), Math.max(margin, view.height - card.height - margin));
  if (!target) return { left: clampX((view.width - card.width) / 2), top: clampY(view.height * 0.16) };
  // a tall panel (the desktop inspector): beside it, if there is room
  if (target.height > view.height * 0.45) {
    const right = target.left + target.width + gap;
    if (right + card.width + margin <= view.width) return { left: right, top: clampY(target.top) };
    if (target.left - gap - card.width >= margin) return { left: target.left - gap - card.width, top: clampY(target.top) };
  }
  const left = clampX(target.left + target.width / 2 - card.width / 2);
  const below = target.top + target.height / 2 < view.height / 2;
  const top = below ? target.top + target.height + gap : target.top - card.height - gap;
  return { left, top: clampY(top) };
}
