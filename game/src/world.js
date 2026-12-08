// The match: the clock, the score, kickoffs, goals, restarts and full time.
// It owns the state, steps the players and the ball, and reports what happened
// as bit flags, so the caller can play sounds and announce without the world
// knowing about screens or audio.
import { createBall } from './ball.js';
import { CROSSBAR_HEIGHT, EVENTS, GOAL_CELEBRATION, GOAL_DEPTH, GOAL_HALF, GOLDEN_GOAL_LENGTH, MATCH_LENGTH, PITCH, PITCH_CENTRE, RESTART_SHIELD, TEAMS } from './config.js';
import { createPlayers, resetFormation, updatePlayers } from './players.js';

export const PHASE_PLAY = 'play';
export const PHASE_GOAL = 'goal';
export const PHASE_FULLTIME = 'fulltime';

const CONFETTI_COLOURS = ['#ffd166', '#e5484d', '#2f6fed', '#f8faf8', '#7fb069', '#f2a541'];

export function createWorld(random) {
  const players = createPlayers();
  const ballApi = createBall();
  const state = {
    phase: PHASE_PLAY,
    clock: MATCH_LENGTH,
    goldenGoal: false,
    ggClock: GOLDEN_GOAL_LENGTH,
    score: { home: 0, away: 0 },
    players,
    ballApi,
    ball: ballApi.ball,
    random,
    events: 0,
    elapsed: 0,
    goalTimer: 0,
    goalScorer: null,
    banner: { text: '', timer: 0 },
    kickoffBanner: 1.6,
    crowdCheer: 0,
    confetti: [],
    winner: null,
  };

  function reset(kickoffTeam) {
    resetFormation(players, kickoffTeam);
    const taker = players[kickoffTeam].find((p) => p.role === 'fw');
    ballApi.reset(PITCH_CENTRE.x, PITCH_CENTRE.y);
    ballApi.carry(taker);
    state.ball.lastTouch = kickoffTeam;
    state.phase = PHASE_PLAY;
    state.goalTimer = 0;
    state.goalScorer = null;
    state.kickoffBanner = 1.6;
  }

  function spawnConfetti(x, y, count) {
    for (let i = 0; i < count; i += 1) {
      state.confetti.push({
        x: x + (random() - 0.5) * 60,
        y: y + (random() - 0.5) * 40,
        vx: (random() - 0.5) * 260,
        vy: -random() * 260 - 60,
        colour: CONFETTI_COLOURS[Math.floor(random() * CONFETTI_COLOURS.length)],
        size: 4 + random() * 5,
        life: 1.6 + random() * 0.9,
      });
    }
  }

  function updateConfetti(dt) {
    for (let i = state.confetti.length - 1; i >= 0; i -= 1) {
      const c = state.confetti[i];
      c.vy += 420 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.life -= dt;
      if (c.life <= 0 || c.y > PITCH.bottom + 40) state.confetti.splice(i, 1);
    }
  }

  /** The nearest outfield player of a team to a spot (the restart taker). */
  function nearestOutfieldTo(team, x, y) {
    let best = null;
    let bestDist = Infinity;
    for (const player of players[team]) {
      if (player.role === 'gk') continue;
      const d = Math.hypot(player.x - x, player.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = player;
      }
    }
    return best;
  }

  /** Give the ball to a taker at a spot, and push the other team back. */
  function restartWith(team, x, y, label) {
    const taker = nearestOutfieldTo(team, x, y);
    taker.x = x;
    taker.y = y;
    taker.vx = 0;
    taker.vy = 0;
    taker.shield = RESTART_SHIELD;
    for (const player of players.all) {
      if (player.team === team || player === taker) continue;
      const d = Math.hypot(player.x - x, player.y - y);
      if (d < 80) {
        const push = 80 - d || 1;
        const nx = (player.x - x) / (d || 1);
        const ny = (player.y - y) / (d || 1);
        player.x = Math.min(PITCH.right - 6, Math.max(PITCH.left + 6, player.x + nx * push));
        player.y = Math.min(PITCH.bottom - 6, Math.max(PITCH.top + 6, player.y + ny * push));
      }
    }
    ballApi.reset(x, y);
    ballApi.carry(taker);
    state.ball.lastTouch = team;
    state.banner = { text: label, timer: 1.4 };
  }

  function handleOutOfBounds(status) {
    const ball = state.ball;
    if (status === 'touch') {
      // Throw-in for the team that did not touch it last, at the spot it left.
      const team = ball.lastTouch === 'home' ? 'away' : 'home';
      const y = ball.y < PITCH_CENTRE.y ? PITCH.top + 8 : PITCH.bottom - 8;
      restartWith(team, Math.min(PITCH.right - 20, Math.max(PITCH.left + 20, ball.x)), y, `Throw-in — ${TEAMS[team].short}`);
      return;
    }
    // Over a goal line outside the mouth: the end it crossed decides.
    const rightEnd = ball.x > PITCH_CENTRE.x;
    const attacking = rightEnd ? 'home' : 'away';
    const defending = rightEnd ? 'away' : 'home';
    if (ball.lastTouch === attacking) {
      // Goal kick: the defending goalkeeper takes it.
      const gk = players[defending].find((p) => p.role === 'gk');
      const gx = rightEnd ? PITCH.right - 60 : PITCH.left + 60;
      gk.x = gx;
      gk.y = PITCH_CENTRE.y;
      gk.vx = 0;
      gk.vy = 0;
      ballApi.reset(gx, PITCH_CENTRE.y);
      ballApi.carry(gk);
      state.ball.lastTouch = defending;
      state.banner = { text: `Goal kick — ${TEAMS[defending].short}`, timer: 1.4 };
    } else {
      // Corner: the attacking team takes it from the corner.
      const cx = rightEnd ? PITCH.right - 14 : PITCH.left + 14;
      const cy = ball.y < PITCH_CENTRE.y ? PITCH.top + 14 : PITCH.bottom - 14;
      restartWith(attacking, cx, cy, `Corner — ${TEAMS[attacking].short}`);
    }
  }

  function onGoal(scoringTeam) {
    state.score[scoringTeam] += 1;
    state.phase = PHASE_GOAL;
    state.goalTimer = GOAL_CELEBRATION;
    state.goalScorer = scoringTeam;
    state.crowdCheer = 1;
    const gx = scoringTeam === 'home' ? PITCH.right : PITCH.left;
    spawnConfetti(gx, PITCH_CENTRE.y, 130);
    state.events |= EVENTS.GOAL;
    // Golden goal: the next goal ends the match at once.
    if (state.goldenGoal) {
      state.winner = scoringTeam;
    }
  }

  /** A goalkeeper parrying a fast shot: the ball is turned away, slower. */
  function updateSaves() {
    const ball = state.ball;
    if (ball.owner !== null || ball.z > CROSSBAR_HEIGHT || ballApi.speed() < 240) return;
    for (const teamKey of ['home', 'away']) {
      const gk = players[teamKey].find((p) => p.role === 'gk');
      const d = Math.hypot(ball.x - gk.x, ball.y - gk.y);
      if (d > 30) continue;
      const team = TEAMS[teamKey];
      const goalX = team.attack === 1 ? PITCH.left : PITCH.right;
      const towardGoal = ball.vx * (goalX - ball.x) > 0;
      if (!towardGoal) continue;
      // Parry: away from the goal, up and out, at half pace.
      const away = team.attack === 1 ? 1 : -1;
      ball.vx = away * (160 + Math.abs(ball.vx) * 0.35);
      ball.vy = (ball.y - PITCH_CENTRE.y) * 2.2 + ball.vy * 0.3;
      ball.vz = 120;
      ball.lastTouch = teamKey;
      state.crowdCheer = Math.max(state.crowdCheer, 0.4);
      state.events |= EVENTS.SAVE;
      return;
    }
  }

  function endMatch(winner) {
    state.phase = PHASE_FULLTIME;
    state.winner = winner;
    state.events |= EVENTS.WHISTLE;
  }

  function step(dt, input) {
    state.events = 0;
    state.elapsed += dt;
    if (state.banner.timer > 0) state.banner.timer -= dt;
    if (state.kickoffBanner > 0) state.kickoffBanner -= dt;
    state.crowdCheer = Math.max(0, state.crowdCheer - dt * 0.32);
    updateConfetti(dt);

    if (state.phase === PHASE_FULLTIME) return state.events;

    if (state.phase === PHASE_GOAL) {
      state.goalTimer -= dt;
      // The ball drifts into the net and stops there.
      if (state.ball.owner === null) {
        ballApi.step(dt);
        const gx = state.goalScorer === 'home' ? PITCH.right : PITCH.left;
        if (state.goalScorer === 'home') state.ball.x = Math.min(state.ball.x, gx + GOAL_DEPTH - 4);
        else state.ball.x = Math.max(state.ball.x, gx - GOAL_DEPTH + 4);
      }
      if (state.goalTimer <= 0) {
        if (state.winner) {
          endMatch(state.winner);
        } else {
          // The team that conceded kicks off.
          reset(state.goalScorer === 'home' ? 'away' : 'home');
        }
      }
      return state.events;
    }

    // Phase: play. The clock runs; golden goal runs its own clock.
    if (state.goldenGoal) {
      state.ggClock -= dt;
      if (state.ggClock <= 0) {
        endMatch(state.score.home === state.score.away ? null : state.score.home > state.score.away ? 'home' : 'away');
        return state.events;
      }
    } else {
      state.clock -= dt;
      if (state.clock <= 0) {
        state.clock = 0;
        if (state.score.home === state.score.away) {
          state.goldenGoal = true;
          state.ggClock = GOLDEN_GOAL_LENGTH;
          state.banner = { text: 'GOLDEN GOAL — next goal wins!', timer: 2.2 };
          state.events |= EVENTS.WHISTLE;
        } else {
          endMatch(state.score.home > state.score.away ? 'home' : 'away');
          return state.events;
        }
      }
    }

    // The players move and the ball follows its carrier.
    updatePlayers(players, ballApi, state, input, dt);
    if (state.ball.owner) ballApi.carry(state.ball.owner);

    const status = ballApi.step(dt);
    if (status === 'goal-home') onGoal('home');
    else if (status === 'goal-away') onGoal('away');
    else if (status === 'touch' || status === 'line') handleOutOfBounds(status);
    else updateSaves();

    return state.events;
  }

  reset('home');
  return { state, reset, step };
}
