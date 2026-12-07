/** Shared types for the M1 core loop. Pure data, no behaviour. */

export type Lie = 'tee' | 'fairway' | 'rough' | 'bunker' | 'green';

export type ClubId = 'driver' | 'iron' | 'wedge' | 'putter';

export type TierId = 'legendary' | 'rare' | 'uncommon' | 'common' | 'popular';

/** Hazard a wrong answer triggers in a yardage band (spec §1.1). */
export type Hazard = 'rough' | 'water' | 'bunker' | 'none';

export type QuestionStatus = 'verified' | 'draft';

export interface Answer {
  text: string;
  aliases: string[];
  /** Fake number of players who gave this answer (main questions only). */
  count?: number;
}

export interface MainQuestion {
  id: string;
  prompt: string;
  status: QuestionStatus;
  players: number;
  answers: Answer[];
}

export interface BunkerQuestion {
  id: string;
  prompt: string;
  status: QuestionStatus;
  answers: Answer[];
}

export interface QuestionFixture {
  fixture: boolean;
  _note: string;
  main: MainQuestion[];
  bunker: BunkerQuestion[];
}

/** The questions actually served: verified only, in file order. */
export interface QuestionBank {
  main: MainQuestion[];
  bunker: BunkerQuestion[];
}
