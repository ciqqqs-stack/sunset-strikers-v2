// The match: the clock, the phases, possession, goals and celebrations.
//
// A match runs in three phases. Play: the clock runs down from two minutes
// and the ball is live. Goal: a 2.6-second celebration with confetti while
// the ball settles in the net, then a kickoff to the team that conceded.
// Full time: the result stands. A draw at the whistle goes to a 30-second
// golden goal — the next goal wins, and if nobody scores it ends a draw.
//
// Each step the world picks who the human controls, moves the human from
// the input and the other nine from their intents, lets tackles change
// possession, moves the ball, and then settles what the ball did: a goal
// if it crossed a line under the bar, a trap if someone reached it, a save
// if a goalkeeper stopped a fast ball heading for their goal. The step
// returns the events that happened, as a bitmask, for the sounds and the
// announcements. The human's pass, shot and click are ignored for a short
// moment after a kickoff, so the key that started the match does not also
// spend the ball.

import {
  BALL,
  CROSSBAR_HEIGHT,
  EVENTS,
  GOAL_CELEBRATION,
  GOAL_HALF,
  GOLDEN_GOAL_LENGTH,
  MATCH_LENGTH,
  PITCH,
  PITCH_CENTRE,
  PLAYER,
  RESTART_SHIELD,
  TACKLE,
  TEAMS,
} from './config.js';
import { ballSpeed, createBall, giveBall, kickBall, placeBall, updateBall } from './ball.js';
import {
  attackGoal,
  awayIntent,
  bestPassTarget,
  createPlayers,
  pickControlled,
  placePlayers,
  steerPlayer,
  teammateIntent,
  updateStamina,
} from './players.js';

export const PHASE_PLAY = 'play';
export const PHASE_GOAL = 'goal';
export const PHASE_FULLTIME = 'fulltime';

/** How long after a kickoff the human's pass, shot and click are ignored. */
const INPUT_LOCK = 0.3;
/** A goalkeeper can reach a ball this high to make a save. */
const SAVE_HEIGHT = 30;
/** Players never stand closer together than this; a light separation. */
const MIN_GAP = 14;
/** Confetti pieces thrown up for a goal. */
const CONFETTI_COUNT = 90;

/** Fresh match state: kickoff to the home team, clock at two minutes. */
export function createWorld(random) {
  const rand = typeof random === 'function' ? random : Math.random;
  const players = createPlayers();
  const ball = createBall();
  const state = {
    players,
    ball,
    score: { home: 0, away: 0 },
    clock: MATCH_LENGTH,
    goldenGoal: false,
    ggClock: 0,
    phase: PHASE_PLAY,
    goalTimer: 0,
    goalScorer: null,
    banner: { timer: 0, text: '' },
    kickoffBanner: 0,
    crowdCheer: 0,
    confetti: [],
    elapsed: 0,
    winner: null,
    /** Seconds after a kickoff in which tackles cannot be won. */
    shieldTimer: 0,
    /** Seconds after a kickoff in which the human cannot pass or shoot. */
    inputLock: 0,
  };

  /**
   * Line everyone up for a kickoff and put the ball at the centre. The
   * score and the clock are untouched: a kickoff after a goal is a restart,
   * not a new match.
   */
  function kickoff(kickoffTeam) {
    placePlayers(players, kickoffTeam);
    placeBall(ball, PITCH_CENTRE.x, PITCH_CENTRE.y);
    const forward = players[kickoffTeam].find((player) => player.role === 'fw');
    giveBall(ball, forward);
    state.phase = PHASE_PLAY;
    state.goalTimer = 0;
    state.goalScorer = null;
    state.banner = { timer: 0, text: '' };
    state.kickoffBanner = 2;
    state.crowdCheer = 0;
    state.confetti = [];
    state.shieldTimer = RESTART_SHIELD;
    state.inputLock = INPUT_LOCK;
    syncControl();
  }

  /** A fresh match: the score and the clock start over, then a kickoff. */
  function reset(kickoffTeam) {
    state.score = { home: 0, away: 0 };
    state.clock = MATCH_LENGTH;
    state.goldenGoal = false;
    state.ggClock = 0;
    state.winner = null;
    kickoff(kickoffTeam);
  }

  function syncControl() {
    const controlled = pickControlled(players, ball, players.controlled);
    players.controlled = controlled;
    for (const player of players.home) player.controlled = player === controlled;
  }

  function endMatch() {
    state.phase = PHASE_FULLTIME;
    if (state.score.home === state.score.away) state.winner = null;
    else state.winner = state.score.home > state.score.away ? 'home' : 'away';
  }

  function spawnConfetti(team) {
    const gx = team === 'home' ? PITCH.right : PITCH.left;
    const colours = ['#ffd166', '#ffffff', TEAMS[team].colour, TEAMS[team].trim, '#f2f5f2'];
    for (let i = 0; i < CONFETTI_COUNT; i += 1) {
      const angle = rand() * Math.PI * 2;
      const speed = 60 + rand() * 260;
      state.confetti.push({
        x: gx + (rand() - 0.5) * 60,
        y: PITCH_CENTRE.y + (rand() - 0.5) * (GOAL_HALF * 2 + 40),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 140,
        colour: colours[Math.floor(rand() * colours.length)],
        size: 4 + rand() * 4,
        life: 1.6 + rand() * 1.2,
      });
    }
  }

  function updateConfetti(dt) {
    for (const piece of state.confetti) {
      piece.vy += 300 * dt;
      piece.vx *= 1 - 0.4 * dt;
      piece.x += piece.vx * dt;
      piece.y += piece.vy * dt;
      piece.life -= dt;
    }
    state.confetti = state.confetti.filter((piece) => piece.life > 0 && piece.y < PITCH.bottom + 40);
  }

  function onGoal(scoringTeam) {
    state.score[scoringTeam] += 1;
    state.goalScorer = scoringTeam;
    state.phase = PHASE_GOAL;
    state.goalTimer = GOAL_CELEBRATION;
    state.crowdCheer = 1;
    spawnConfetti(scoringTeam);
    return EVENTS.GOAL;
  }

  /** A pass to the best teammate, timed to arrive in a third of a second. */
  function doPass(player) {
    const mates = state.players[player.team].filter((mate) => mate !== player);
    const opponents = state.players[player.team === 'home' ? 'away' : 'home'];
    const target = bestPassTarget(player, mates, opponents, ball);
    if (!target) return 0;
    const lead = 0.12;
    const tx = target.x + target.vx * lead;
    const ty = target.y + target.vy * lead;
    kickBall(ball, (tx - ball.x) / BALL.passTime, (ty - ball.y) / BALL.passTime, 0);
    ball.passTarget = target;
    ball.passTimer = BALL.passTargetTime;
    return EVENTS.PASS;
  }

  /** A pass aimed at a spot on the pitch: the nearest teammate to the spot can trap it. */
  function doPassAt(player, point) {
    const dx = point.x - ball.x;
    const dy = point.y - ball.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 12) return 0;
    let vx = dx / BALL.passTime;
    let vy = dy / BALL.passTime;
    const speed = Math.hypot(vx, vy);
    const max = 880;
    if (speed > max) {
      vx = (vx / speed) * max;
      vy = (vy / speed) * max;
    }
    kickBall(ball, vx, vy, 0);
    let best = null;
    let bestDist = Infinity;
    for (const mate of state.players[player.team]) {
      if (mate === player) continue;
      const d = Math.hypot(mate.x - point.x, mate.y - point.y);
      if (d < bestDist) {
        bestDist = d;
        best = mate;
      }
    }
    ball.passTarget = best;
    ball.passTimer = BALL.passTargetTime;
    return EVENTS.PASS;
  }

  /** A shot at the far corner from the goalkeeper, with a little spread. */
  function doShoot(player) {
    const goal = attackGoal(TEAMS[player.team]);
    const keeper = state.players[player.team === 'home' ? 'away' : 'home']
      .find((mate) => mate.role === 'gk');
    const farSide = keeper && keeper.y > PITCH_CENTRE.y ? -1 : 1;
    const targetY = PITCH_CENTRE.y + farSide * (GOAL_HALF - 20);
    const dx = goal.x - ball.x;
    const dy = targetY - ball.y;
    const dist = Math.hypot(dx, dy) || 1;
    const spread = (rand() - 0.5) * Math.min(60, dist * 0.15);
    kickBall(ball, (dx / dist) * BALL.shotSpeed, ((dy + spread) / dist) * BALL.shotSpeed, BALL.shotRise);
    return EVENTS.SHOT;
  }

  /** Nudge overlapping players apart so nobody stands inside anyone else. */
  function separatePlayers() {
    const all = state.players.all;
    for (let i = 0; i < all.length; i += 1) {
      for (let j = i + 1; j < all.length; j += 1) {
        const a = all[i];
        const b = all[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist >= MIN_GAP || dist === 0) continue;
        const push = (MIN_GAP - dist) / 2;
        const nx = dx / dist;
        const ny = dy / dist;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
        const r = PLAYER.radius;
        for (const p of [a, b]) {
          p.x = Math.max(PITCH.left + r, Math.min(PITCH.right - r, p.x));
          p.y = Math.max(PITCH.top + r, Math.min(PITCH.bottom - r, p.y));
        }
      }
    }
  }

  /** One fixed step. Returns the events that happened, as a bitmask. */
  function step(dt, input) {
    let events = 0;
    state.elapsed += dt;
    if (state.banner.timer > 0) state.banner.timer -= dt;
    if (state.kickoffBanner > 0) state.kickoffBanner -= dt;
    if (state.crowdCheer > 0) state.crowdCheer = Math.max(0, state.crowdCheer - dt * 0.45);
    if (state.shieldTimer > 0) state.shieldTimer -= dt;
    if (state.inputLock > 0) state.inputLock -= dt;
    updateConfetti(dt);

    if (state.phase === PHASE_FULLTIME) {
      updateBall(ball, dt);
      return 0;
    }

    if (state.phase === PHASE_GOAL) {
      // The celebration: everyone stops, the ball settles in the net.
      state.goalTimer -= dt;
      for (const player of state.players.all) {
        steerPlayer(player, 0, 0, dt, false, false);
      }
      updateBall(ball, dt);
      if (state.goalTimer <= 0) {
        if (state.goldenGoal) {
          endMatch();
          events |= EVENTS.WHISTLE;
        } else {
          kickoff(state.goalScorer === 'home' ? 'away' : 'home');
        }
      }
      return events;
    }

    // The clock runs only while the ball is live.
    if (state.goldenGoal) {
      state.ggClock -= dt;
      if (state.ggClock <= 0) {
        state.ggClock = 0;
        endMatch();
        return events | EVENTS.WHISTLE;
      }
    } else {
      state.clock -= dt;
      if (state.clock <= 0) {
        state.clock = 0;
        if (state.score.home === state.score.away) {
          state.goldenGoal = true;
          state.ggClock = GOLDEN_GOAL_LENGTH;
          state.banner = { timer: 3, text: 'Golden goal — next goal wins!' };
          events |= EVENTS.WHISTLE;
        } else {
          endMatch();
          return events | EVENTS.WHISTLE;
        }
      }
    }

    // Who the human controls, then what the human does with them.
    syncControl();
    const me = state.players.controlled;
    if (input && me && state.inputLock <= 0) {
      const move = input.moveVector();
      const sprint = input.sprintHeld();
      const moving = move.x !== 0 || move.y !== 0;
      steerPlayer(me, move.x, move.y, dt, sprint, ball.owner === me);
      updateStamina(me, dt, sprint && moving, moving);
      if (ball.owner === me) {
        if (input.passPressed()) {
          events |= doPass(me);
        } else {
          const point = input.clickPoint();
          if (point) events |= doPassAt(me, point);
        }
        if (input.shootPressed()) events |= doShoot(me);
      } else {
        // Not on the ball: drain any edges pressed a moment early.
        input.passPressed();
        input.shootPressed();
        input.clickPoint();
      }
    }

    // Everyone else: teammates offer runs, opponents hunt the ball.
    for (const player of state.players.all) {
      if (player === me) continue;
      if (player.team === 'home') {
        const intent = teammateIntent(player, state);
        const moving = intent.x !== 0 || intent.y !== 0;
        steerPlayer(player, intent.x, intent.y, dt, false, ball.owner === player);
        updateStamina(player, dt, false, moving);
      } else {
        const intent = awayIntent(player, state);
        const moving = intent.x !== 0 || intent.y !== 0;
        steerPlayer(player, intent.x, intent.y, dt, intent.sprint, ball.owner === player);
        updateStamina(player, dt, intent.sprint && moving, moving);
        if (ball.owner === player) {
          if (intent.shoot) events |= doShoot(player);
          else if (intent.pass) events |= doPass(player);
        }
      }
    }
    separatePlayers();

    // Tackles: an opponent in contact with the carrier wears the ball loose.
    const carrier = ball.owner;
    if (carrier && state.shieldTimer <= 0) {
      for (const player of state.players.all) {
        if (player === carrier || player.team === carrier.team) continue;
        if (player.tackleCooldown > 0) continue;
        const d = Math.hypot(player.x - carrier.x, player.y - carrier.y);
        if (d < TACKLE.radius) {
          player.tackleHold += dt;
          if (player.tackleHold >= TACKLE.holdTime) {
            giveBall(ball, player);
            player.tackleHold = 0;
            player.tackleCooldown = TACKLE.cooldown;
            events |= EVENTS.TACKLE;
            break;
          }
        } else {
          player.tackleHold = 0;
        }
      }
    } else if (!carrier) {
      for (const player of state.players.all) player.tackleHold = 0;
    }

    updateBall(ball, dt);

    // A goal: the ball crossed a line inside the mouth and under the bar.
    if (ball.x < PITCH.left && Math.abs(ball.y - PITCH_CENTRE.y) < GOAL_HALF && ball.z < CROSSBAR_HEIGHT) {
      return events | onGoal('away');
    }
    if (ball.x > PITCH.right && Math.abs(ball.y - PITCH_CENTRE.y) < GOAL_HALF && ball.z < CROSSBAR_HEIGHT) {
      return events | onGoal('home');
    }

    // Traps and saves, once the ball has moved. A pass receiver and a slow
    // ball need the ball on the ground; a goalkeeper reaches higher to save.
    if (!ball.owner) {
      const speed = ballSpeed(ball);
      let trapper = null;
      let saved = false;
      // The intended receiver of a pass traps it even at speed.
      if (ball.z < BALL.lowHeight && ball.passTarget && ball.passTimer > 0) {
        const target = ball.passTarget;
        if (Math.hypot(target.x - ball.x, target.y - ball.y) < BALL.passTrapRadius) {
          trapper = target;
        }
      }
      // Anyone can trap a slow ball.
      if (!trapper && ball.z < BALL.lowHeight && speed < BALL.trapSpeed) {
        let best = BALL.controlRadius;
        for (const player of state.players.all) {
          const d = Math.hypot(player.x - ball.x, player.y - ball.y);
          if (d < best) {
            best = d;
            trapper = player;
          }
        }
      }
      // A goalkeeper can save a fast ball heading for the goal they defend.
      if (!trapper && speed >= BALL.trapSpeed && ball.z < SAVE_HEIGHT) {
        for (const player of state.players.all) {
          if (player.role !== 'gk') continue;
          if (Math.hypot(player.x - ball.x, player.y - ball.y) > BALL.controlRadius + 10) continue;
          const goalX = player.team === 'home' ? PITCH.left : PITCH.right;
          const heading = player.team === 'home' ? ball.vx < 0 : ball.vx > 0;
          if (!heading || Math.abs(ball.x - goalX) > 240) continue;
          trapper = player;
          saved = true;
          break;
        }
      }
      if (trapper) {
        giveBall(ball, trapper);
        if (saved) events |= EVENTS.SAVE;
      }
    }

    return events;
  }

  reset('home');
  return { state, reset, step };
}
