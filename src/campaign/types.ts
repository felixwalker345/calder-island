/**
 * Campaign data types. Scenarios are plain data plus small pure functions over a
 * read-only context, so they can be run headlessly in tests.
 */
import type { EnvironmentOptions, IslandEnvironment } from '../environment';
import type { Simulation } from '../simulation/simulation';
import type { Organism, SimConfig } from '../simulation/types';
import type { RunLog } from './runLog';

export type ScenarioId = 'newBeginning' | 'longDry' | 'bottleneck' | 'changingIsland';

/** Share of hatched skinks showing each dominant trait, plus diversity, measured live. */
export interface PopulationReading {
  population: number;
  /** Share showing green, large, long (0..1). */
  green: number; large: number; long: number;
  /** Mean expected heterozygosity, 0..0.5. */
  diversity: number;
  /** Genes where both alleles are still present (0..3). */
  variableGenes: number;
  /** Highest generation alive. */
  generation: number;
}

/** What scenario code may read and do. */
export interface ScenarioContext {
  readonly sim: Simulation;
  readonly env: IslandEnvironment;
  readonly log: RunLog;
  /** Whole game-days since the scenario began. */
  readonly day: number;
  readonly now: PopulationReading;
  /** Readings saved by name (e.g. 'before' a scripted event). */
  readonly marks: Readonly<Record<string, PopulationReading>>;
  /** Player discoveries and actions so far (e.g. 'inspectedHatchling'). */
  readonly flags: ReadonlySet<string>;
  /** Highest population seen since a day. */
  peakSince(day: number): number;
  /** Lowest population seen since a day. */
  lowSince(day: number): number;
}

/** What a scripted step can do to the island. */
export interface ScenarioActions extends ScenarioContext {
  mark(name: string): void;
  /** Tell the player (toast) and record the moment for the summary. */
  /** Show a notice. `pause` stops the clock so the player cannot miss something they must act on. */
  announce(title: string, text: string, opts?: { pause?: boolean }): void;
}

export interface ObjectiveStatus {
  done: boolean;
  /** 0..1 for the progress bar. */
  progress: number;
  /** Short live reading, e.g. "34 of 50". */
  detail?: string;
}

export interface ObjectiveDef {
  id: string;
  label: string;
  /** Required objectives decide success; bonus ones earn a star. */
  kind: 'required' | 'bonus';
  /** One line on why it matters, shown under the label when expanded. */
  hint?: string;
  /**
   * 'latch': stays done once met. 'hold': must still be true at the deadline
   * (and is re-checked every day until then).
   */
  mode: 'latch' | 'hold';
  check(ctx: ScenarioContext): ObjectiveStatus;
}

export interface ScriptStep {
  day: number;
  run(a: ScenarioActions): void;
}

export interface QuizQuestion {
  question: string;
  options: string[];
  answer: number;
  explain: string;
}

export interface ScenarioDef {
  id: ScenarioId;
  number: number;
  title: string;
  tagline: string;
  /** Briefing paragraphs, short. */
  intro: string[];
  /** Concepts this scenario is about, for the scenario card. */
  concepts: string[];
  setup: Partial<Pick<SimConfig, 'founders' | 'founderFreqs' | 'seed'>> & {
    points?: number;
    /** Island settings for this scenario only (a gentler first island, for example). Saved with the run. */
    env?: Pick<EnvironmentOptions, 'foodScale' | 'randomEvents' | 'stressors'>;
  };
  durationDays: number;
  objectives: ObjectiveDef[];
  script: ScriptStep[];
  /** Runs once a game-day after the script (gradual change). */
  daily?(a: ScenarioActions): void;
  quiz: QuizQuestion;
  /** Field note unlocked on success: the biology the scenario showed. */
  reward: { title: string; text: string };
}

export type CampaignStatus = 'briefing' | 'playing' | 'won' | 'failed' | 'extinct';

export interface ObjectiveView extends ObjectiveStatus { id: string; label: string; kind: 'required' | 'bonus'; hint?: string; mode: 'latch' | 'hold' }

export interface CampaignView {
  scenario: ScenarioDef;
  status: CampaignStatus;
  day: number;
  daysLeft: number;
  objectives: ObjectiveView[];
  /** Stars earned so far: completion, all bonuses, quiz. */
  stars: { survived: boolean; bonus: boolean; quiz: boolean | null };
  quizAnswer: number | null;
  /** Why the run failed, when it did. */
  failure: string | null;
}

export type { Organism };
