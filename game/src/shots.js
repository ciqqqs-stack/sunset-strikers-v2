// The screenshot scenes behind ?shot=start|play|goal|end. Each one plays the
// real rules forward from a fresh match, steered by an autopilot that plays
// the home team (dribble at goal, pass when pressed, shoot in range), so the
// frame is what a real match looks like and the same seed always gives the
// same frame.
import { EVENTS, STEP } from './config.js';
import { attackGoal, bestPassTarget, pickControlled } from './players.js';
import { PHASE_FULLTIME, PHASE_GOAL } from './world.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const PLAY_SECONDS = 28;
const GOAL_LIMIT_SECONDS = 150;
const END_LIMIT_SECONDS = 400;
/** How far into the goal celebration the goal scene is caught. */
const GOAL_CAPTURE_SECONDS = 0.7;

/** An input-like object that plays the home team by itself. */
function makeAutopilot(state) {
  const players = state.players;
  const ball = state.ball;

  function controlled() {
    return pickControlled(players, ball, players.controlled);
  }

  function moveVector() {
    const me = controlled();
    if (!me) return { x: 0, y: 0 };
    const carrier = ball.owner;
    let tx;
    let ty;
    if (carrier && carrier.team === 'home' && carrier === me) {
      // Dribble at the goal they attack, steering off the touchlines and
      // away from the nearest opponent.
      const goal = attackGoal({ attack: 1 });
      tx = goal.x;
      ty = 360 + (me.y - 360) * 0.25;
      let nearestOpp = null;
      let nearestDist = Infinity;
      for (const opp of players.away) {
        const d = Math.hypot(opp.x - me.x, opp.y - me.y);
        if (d < nearestDist) {
          nearestDist = d;
          nearestOpp = opp;
        }
      }
      if (nearestOpp && nearestDist < 70) {
        // Swerve away from the press.
        const away = me.y < nearestOpp.y ? -1 : 1;
        ty += away * 90;
      }
    } else if (carrier && carrier.team === 'home') {
      // A teammate has it: offer a run ahead of them.
      tx = carrier.x + 130;
      ty = 360 + (me.y - 360) * 0.4;
    } else {
      // Chase the ball.
      tx = ball.x + ball.vx * 0.12;
      ty = ball.y + ball.vy * 0.12;
    }
    const dx = tx - me.x;
    const dy = ty - me.y;
    const len = Math.hypot(dx, dy);
    return len > 4 ? { x: dx / len, y: dy / len } : { x: 0, y: 0 };
  }

  function sprintHeld() {
    const me = controlled();
    if (!me) return false;
    const distBall = Math.hypot(ball.x - me.x, ball.y - me.y);
    return me.stamina > 40 && distBall > 130;
  }

  function shootPressed() {
    const me = controlled();
    if (!me || ball.owner !== me) return false;
    const goal = attackGoal({ attack: 1 });
    const dist = Math.hypot(goal.x - me.x, goal.y - me.y);
    return dist < 250 && Math.abs(me.y - 360) < 200;
  }

  function passPressed() {
    const me = controlled();
    if (!me || ball.owner !== me) return false;
    const opponents = players.away;
    let nearestOpp = Infinity;
    for (const opp of opponents) nearestOpp = Math.min(nearestOpp, Math.hypot(opp.x - me.x, opp.y - me.y));
    const mates = players.home.filter((p) => p !== me);
    const target = bestPassTarget(me, mates, opponents, ball);
    if (!target) return false;
    // Pressed: get rid of it. Or a teammate is wide open ahead: use them.
    if (nearestOpp < 34) return true;
    const ahead = (target.x - me.x) > 60;
    let targetOpen = Infinity;
    for (const opp of opponents) targetOpen = Math.min(targetOpen, Math.hypot(opp.x - target.x, opp.y - target.y));
    return ahead && targetOpen > 90;
  }

  return {
    moveVector,
    sprintHeld,
    passPressed,
    shootPressed,
    clickPoint() {
      return null;
    },
    takeActions() {
      return 0;
    },
  };
}

/** Set `world` to the named scene and return the screen to draw and the best line. If `stats` is given it is filled with { shots, saves, goals }. */
export function stageShot(name, world, stats) {
  const state = world.state;
  const count = (events) => {
    if (!stats) return;
    if (events & EVENTS.SHOT) stats.shots += 1;
    if (events & EVENTS.SAVE) stats.saves += 1;
    if (events & EVENTS.GOAL) stats.goals += 1;
    if (events & EVENTS.PASS) stats.passes += 1;
    if (events & EVENTS.TACKLE) stats.tackles += 1;
  };
  if (name === 'play') {
    world.reset('home');
    const input = makeAutopilot(state);
    for (let i = 0; i < PLAY_SECONDS / STEP; i += 1) {
      count(world.step(STEP, input));
      if (state.phase === PHASE_FULLTIME) break;
    }
    return { screen: SCREEN_PLAY, best: `${state.score.home} — ${state.score.away}` };
  }
  if (name === 'goal') {
    world.reset('home');
    const input = makeAutopilot(state);
    let scored = false;
    for (let i = 0; i < GOAL_LIMIT_SECONDS / STEP; i += 1) {
      count(world.step(STEP, input));
      if (state.phase === PHASE_GOAL && state.goalScorer === 'home') {
        scored = true;
        break;
      }
      if (state.phase === PHASE_FULLTIME) break;
    }
    // Let the celebration breathe: confetti spreads, the ball settles in the net.
    if (scored) {
      for (let i = 0; i < GOAL_CAPTURE_SECONDS / STEP; i += 1) count(world.step(STEP, input));
    }
    return { screen: SCREEN_PLAY, best: `${state.score.home} — ${state.score.away}`, scored };
  }
  if (name === 'end') {
    world.reset('home');
    const input = makeAutopilot(state);
    for (let i = 0; i < END_LIMIT_SECONDS / STEP; i += 1) {
      count(world.step(STEP, input));
      if (state.phase === PHASE_FULLTIME) break;
    }
    const result = state.winner ? `${state.winner === 'home' ? 'Ember FC' : 'Azure FC'} won ${state.score.home} — ${state.score.away}` : `Drew ${state.score.home} — ${state.score.away}`;
    return { screen: SCREEN_OVER, best: result };
  }
  // Any other name is the title scene: the kickoff formation under the panel.
  world.reset('home');
  return { screen: SCREEN_TITLE, best: 'No match yet' };
}
