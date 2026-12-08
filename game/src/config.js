// All tuning numbers, colours and pitch geometry in one place.
// The playfield is a fixed 1280x720 logical area; the renderer scales it to
// the window, so no rule below depends on the screen size.

export const FIELD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** The pitch: a border of stands runs around it. Goals sit on the left and right lines. */
export const PITCH = { left: 92, top: 104, right: 1188, bottom: 620 };
export const PITCH_CENTRE = { x: (PITCH.left + PITCH.right) / 2, y: (PITCH.top + PITCH.bottom) / 2 };
/** Half the height of a goal mouth, in pixels. */
export const GOAL_HALF = 72;
/** How deep the net box is drawn behind each goal line. */
export const GOAL_DEPTH = 26;
/** A shot counts only under the bar: this is the ball's height limit for a goal. */
export const CROSSBAR_HEIGHT = 42;

export const MATCH_LENGTH = 120;
export const GOLDEN_GOAL_LENGTH = 30;
export const GOAL_CELEBRATION = 2.6;
export const RESTART_SHIELD = 1.0;

export const PLAYER = {
  radius: 13,
  speed: 212,
  sprintMultiplier: 1.45,
  gkSpeed: 196,
  acceleration: 2400,
  dribbleFactor: 0.93,
  staminaMax: 100,
  sprintDrain: 26,
  staminaRegen: 14,
  staminaRegenStill: 22,
  lowStamina: 25,
  lowStaminaFactor: 0.78,
};

export const BALL = {
  radius: 9,
  /** Pixels per second squared of rolling friction. */
  friction: 300,
  /** A ball slower than this can be trapped by any player who reaches it. */
  trapSpeed: 300,
  /** How far from a player a loose ball can be trapped. */
  controlRadius: 21,
  /** How far a pass target may be from the ball and still trap it at speed. */
  passTrapRadius: 27,
  /** A pass is timed to arrive in this many seconds. */
  passTime: 0.32,
  shotSpeed: 820,
  shotRise: 170,
  /** Gravity on a ball in the air, pixels per second squared. */
  gravity: 640,
  /** A ball lower than this can be controlled or saved. */
  lowHeight: 14,
  /** How long a pass stays "aimed" at its receiver. */
  passTargetTime: 0.7,
};

export const TACKLE = {
  radius: 17,
  /** Seconds of contact before the ball is won. */
  holdTime: 0.28,
  /** Seconds after a tackle before the same player can tackle again. */
  cooldown: 0.9,
};

export const EVENTS = { PASS: 1, SHOT: 2, TACKLE: 4, GOAL: 8, SAVE: 16, WHISTLE: 32 };

export const TEAMS = {
  home: {
    key: 'home',
    name: 'Ember FC',
    short: 'EMBER',
    colour: '#e5484d',
    dark: '#a92c30',
    trim: '#ffd166',
    attack: 1,
  },
  away: {
    key: 'away',
    name: 'Azure FC',
    short: 'AZURE',
    colour: '#2f6fed',
    dark: '#1d4cb0',
    trim: '#ffffff',
    attack: -1,
  },
};

/** Kickoff formation spots, as fractions of the pitch from each team's own goal. */
export const FORMATION = [
  { role: 'gk', x: 0.03, y: 0.5, num: 1 },
  { role: 'df', x: 0.22, y: 0.22, num: 2 },
  { role: 'df', x: 0.22, y: 0.78, num: 3 },
  { role: 'mf', x: 0.45, y: 0.5, num: 8 },
  { role: 'fw', x: 0.68, y: 0.5, num: 9 },
];

export const PALETTE = {
  backdrop: '#0d1a12',
  stand: '#1c2b21',
  standLine: '#243829',
  grassA: '#3f9e4d',
  grassB: '#379147',
  line: '#f4f8f4',
  lineSoft: 'rgba(244, 248, 244, 0.85)',
  net: 'rgba(255, 255, 255, 0.9)',
  post: '#f8faf8',
  ball: '#f8faf8',
  ballPatch: '#20242a',
  text: '#f2f5f2',
  muted: '#a9b8ac',
  panel: 'rgba(10, 18, 13, 0.80)',
  panelEdge: '#2c4632',
  gold: '#ffd166',
  shadow: 'rgba(0, 0, 0, 0.35)',
  crowdA: '#e8b48c',
  crowdB: '#f2d5a0',
  crowdC: '#c96f4a',
  crowdD: '#7fb069',
  crowdE: '#e5484d',
  crowdF: '#2f6fed',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best result is kept between visits (this browser only). */
export const BEST_KEY = 'sunset-strikers.best';
