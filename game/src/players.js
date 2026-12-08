// The players: who they are, how they move, who the human controls, and
// how the other nine think.
//
// Two teams of five line up from the same formation: a goalkeeper, two
// defenders, a midfielder and a forward, each with a shirt number. Home
// (Ember FC) defends the left goal and attacks the right; away (Azure FC)
// is the mirror. A player has a position, a velocity, a facing, a stamina
// pool that sprinting drains, and tackle timers the world drives.
//
// The human controls one home player at a time. Control follows the ball:
// whoever on the home team has it is controlled, and otherwise it is the
// home player nearest the ball, with a little stickiness so control does
// not flicker between two players standing side by side. The goalkeeper is
// only in the running when the ball is near the home goal.
//
// Everyone else is driven by intents: a teammate offers a run ahead of the
// carrier or holds a goal-side shape, an opponent presses the carrier,
// chases a loose ball, or — with the ball at their feet — dribbles at the
// home goal and shoots in range. The world applies the intents; this file
// only decides them.

import { FORMATION, GOAL_HALF, PITCH, PITCH_CENTRE, PLAYER, TEAMS } from './config.js';

/** How far the controlled player may drift from the nearest before control switches. */
const CONTROL_HYSTERESIS = 60;
/** The ball must be this far into the home third before the keeper can be controlled. */
const KEEPER_CONTROL_LINE = 220;
/** An opponent this close to the carrier makes the carrier pass or shoot. */
const PRESSURE_RANGE = 36;
/** The carrier shoots inside this range of the goal, if roughly in front of it. */
const SHOOT_RANGE = 250;
const SHOOT_LANE = 200;

function makePlayer(team, spot) {
  return {
    team,
    role: spot.role,
    num: spot.num,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    faceX: team === 'home' ? 1 : -1,
    faceY: 0,
    /** The formation spot this player drifts back toward. */
    homeX: 0,
    homeY: 0,
    stamina: PLAYER.staminaMax,
    controlled: false,
    /** Seconds of contact on the ball carrier, for a tackle. */
    tackleHold: 0,
    /** Seconds before this player may tackle again. */
    tackleCooldown: 0,
  };
}

/** Both teams, fresh, in their kickoff shape for a home kickoff. */
export function createPlayers() {
  const home = FORMATION.map((spot) => makePlayer('home', spot));
  const away = FORMATION.map((spot) => makePlayer('away', spot));
  const players = { home, away, all: home.concat(away), controlled: null };
  placePlayers(players, 'home');
  return players;
}

/**
 * Line everyone up for a kickoff. Each team stands on its formation spots,
 * measured from its own goal; the team kicking off puts its forward on the
 * ball. Everyone faces the goal they attack, stamina is full, and nobody is
 * mid-tackle.
 */
export function placePlayers(players, kickoffTeam) {
  const width = PITCH.right - PITCH.left;
  const height = PITCH.bottom - PITCH.top;
  for (const team of ['home', 'away']) {
    const attack = TEAMS[team].attack;
    for (const player of players[team]) {
      const spot = FORMATION.find((entry) => entry.num === player.num);
      player.homeX = attack > 0
        ? PITCH.left + spot.x * width
        : PITCH.right - spot.x * width;
      player.homeY = PITCH.top + spot.y * height;
      player.x = player.homeX;
      player.y = player.homeY;
      player.vx = 0;
      player.vy = 0;
      player.faceX = attack;
      player.faceY = 0;
      player.stamina = PLAYER.staminaMax;
      player.controlled = false;
      player.tackleHold = 0;
      player.tackleCooldown = 0;
    }
  }
  // The kickoff forward stands on the ball, a step behind it.
  const forward = players[kickoffTeam].find((player) => player.role === 'fw');
  const attack = TEAMS[kickoffTeam].attack;
  forward.x = PITCH_CENTRE.x - attack * 26;
  forward.y = PITCH_CENTRE.y;
  forward.faceX = attack;
  forward.faceY = 0;
  players.controlled = null;
}

/** The mouth of the goal a team attacks: right for attack 1, left for -1. */
export function attackGoal(team) {
  const dir = team && team.attack ? team.attack : 1;
  if (dir >= 0) return { x: PITCH.right, y: PITCH_CENTRE.y };
  return { x: PITCH.left, y: PITCH_CENTRE.y };
}

/** The goal a team defends. */
function defendGoal(team) {
  const dir = team && team.attack ? team.attack : 1;
  if (dir >= 0) return { x: PITCH.left, y: PITCH_CENTRE.y };
  return { x: PITCH.right, y: PITCH_CENTRE.y };
}

/**
 * Pick the home player the human controls. The ball carrier, when home has
 * it; otherwise the home player nearest where the ball is heading, keeping
 * the current player while they are close enough that switching would only
 * flicker. The goalkeeper only counts when the ball is near the home goal.
 */
export function pickControlled(players, ball, current) {
  if (ball.owner && ball.owner.team === 'home') return ball.owner;
  const nearHomeGoal = ball.x < PITCH.left + KEEPER_CONTROL_LINE;
  const candidates = players.home.filter((player) => nearHomeGoal || player.role !== 'gk');
  if (candidates.length === 0) return players.home[0];
  // Chase where the ball is going, not only where it is.
  const bx = ball.x + ball.vx * 0.15;
  const by = ball.y + ball.vy * 0.15;
  let nearest = candidates[0];
  let nearestDist = Math.hypot(nearest.x - bx, nearest.y - by);
  for (const player of candidates) {
    const d = Math.hypot(player.x - bx, player.y - by);
    if (d < nearestDist) {
      nearest = player;
      nearestDist = d;
    }
  }
  if (current && current.team === 'home' && candidates.includes(current)) {
    const currentDist = Math.hypot(current.x - bx, current.y - by);
    if (currentDist < nearestDist + CONTROL_HYSTERESIS) return current;
  }
  return nearest;
}

/**
 * The best teammate to pass to: forward progress toward the goal attacked,
 * room around the receiver, and a pass that is not too long. Returns null
 * when nobody is in a sensible spot.
 */
export function bestPassTarget(me, mates, opponents, ball) {
  const attack = TEAMS[me.team].attack;
  let best = null;
  let bestScore = -Infinity;
  for (const mate of mates) {
    if (mate === me) continue;
    const dx = mate.x - me.x;
    const dy = mate.y - me.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 45 || dist > 460) continue;
    const forward = dx * attack;
    let openness = Infinity;
    for (const opp of opponents) {
      openness = Math.min(openness, Math.hypot(opp.x - mate.x, opp.y - mate.y));
    }
    const score = forward * 1.0 + openness * 1.1 - dist * 0.3;
    if (score > bestScore) {
      bestScore = score;
      best = mate;
    }
  }
  return best;
}

/**
 * Steer a player toward a direction for one step. Acceleration builds
 * speed up to a cap that depends on the player: goalkeepers are a touch
 * slower, sprinting is faster while stamina lasts, carrying the ball is
 * slower, and tired legs are slower still. With no direction the player
 * brakes to a stop. Position is clamped to the pitch.
 */
export function steerPlayer(player, dirX, dirY, dt, sprint, carrying) {
  let top = player.role === 'gk' ? PLAYER.gkSpeed : PLAYER.speed;
  if (sprint && player.stamina > 0) top *= PLAYER.sprintMultiplier;
  if (carrying) top *= PLAYER.dribbleFactor;
  if (player.stamina < PLAYER.lowStamina) top *= PLAYER.lowStaminaFactor;

  const len = Math.hypot(dirX, dirY);
  if (len > 0.01) {
    const nx = dirX / len;
    const ny = dirY / len;
    player.vx += nx * PLAYER.acceleration * dt;
    player.vy += ny * PLAYER.acceleration * dt;
    const speed = Math.hypot(player.vx, player.vy);
    if (speed > top) {
      player.vx = (player.vx / speed) * top;
      player.vy = (player.vy / speed) * top;
    }
    // Face where the player is running, smoothing the turn.
    player.faceX = player.faceX * 0.6 + nx * 0.4;
    player.faceY = player.faceY * 0.6 + ny * 0.4;
    const faceLen = Math.hypot(player.faceX, player.faceY) || 1;
    player.faceX /= faceLen;
    player.faceY /= faceLen;
  } else {
    // Brake: shed speed at the same rate it was built.
    const speed = Math.hypot(player.vx, player.vy);
    if (speed > 0) {
      const kept = Math.max(0, speed - PLAYER.acceleration * dt);
      if (kept === 0) {
        player.vx = 0;
        player.vy = 0;
      } else {
        player.vx = (player.vx / speed) * kept;
        player.vy = (player.vy / speed) * kept;
      }
    }
  }

  player.x += player.vx * dt;
  player.y += player.vy * dt;
  const r = PLAYER.radius;
  if (player.x < PITCH.left + r) {
    player.x = PITCH.left + r;
    player.vx = Math.max(0, player.vx);
  } else if (player.x > PITCH.right - r) {
    player.x = PITCH.right - r;
    player.vx = Math.min(0, player.vx);
  }
  if (player.y < PITCH.top + r) {
    player.y = PITCH.top + r;
    player.vy = Math.max(0, player.vy);
  } else if (player.y > PITCH.bottom - r) {
    player.y = PITCH.bottom - r;
    player.vy = Math.min(0, player.vy);
  }
}

/** Drain stamina while sprinting, recover it otherwise; never over full. */
export function updateStamina(player, dt, sprinting, moving) {
  if (sprinting && moving && player.stamina > 0) {
    player.stamina -= PLAYER.sprintDrain * dt;
    if (player.stamina < 0) player.stamina = 0;
  } else {
    player.stamina += (moving ? PLAYER.staminaRegen : PLAYER.staminaRegenStill) * dt;
    if (player.stamina > PLAYER.staminaMax) player.stamina = PLAYER.staminaMax;
  }
  if (player.tackleCooldown > 0) player.tackleCooldown -= dt;
}

/**
 * Where a goalkeeper stands: on their line, tracking the ball. When a fast
 * loose ball is heading for this goal, the keeper dives for where it will
 * cross the line instead — that is the only way a shot to the corner is
 * ever stopped. Returns the spot and whether the keeper is diving for it.
 */
function keeperSpot(player, ball) {
  const goal = defendGoal(TEAMS[player.team]);
  const sign = player.team === 'home' ? 1 : -1;
  let y = Math.max(
    PITCH_CENTRE.y - GOAL_HALF + 12,
    Math.min(PITCH_CENTRE.y + GOAL_HALF - 12, ball.y),
  );
  let dive = false;
  if (!ball.owner) {
    const speed = Math.hypot(ball.vx, ball.vy);
    const heading = player.team === 'home' ? ball.vx < 0 : ball.vx > 0;
    if (speed > 400 && heading && ball.vx !== 0) {
      const timeToLine = (goal.x - ball.x) / ball.vx;
      if (timeToLine > 0 && timeToLine < 0.8) {
        const crossY = ball.y + ball.vy * timeToLine;
        y = Math.max(
          PITCH_CENTRE.y - GOAL_HALF + 6,
          Math.min(PITCH_CENTRE.y + GOAL_HALF - 6, crossY),
        );
        dive = true;
      }
    }
  }
  return { x: goal.x + sign * 24, y, dive };
}

/** A unit step toward a target, or {0,0} when already there. */
function toward(player, tx, ty) {
  const dx = tx - player.x;
  const dy = ty - player.y;
  const len = Math.hypot(dx, dy);
  if (len < 4) return { x: 0, y: 0 };
  return { x: dx / len, y: dy / len };
}

function nearestOpponent(player, opponents) {
  let nearest = null;
  let nearestDist = Infinity;
  for (const opp of opponents) {
    const d = Math.hypot(opp.x - player.x, opp.y - player.y);
    if (d < nearestDist) {
      nearestDist = d;
      nearest = opp;
    }
  }
  return { player: nearest, dist: nearestDist };
}

/**
 * What a home teammate does without the ball: offer a run ahead of the
 * carrier when home has it, and otherwise hold a goal-side shape that
 * drifts toward the ball. Goalkeepers mind their line.
 */
export function teammateIntent(player, state) {
  const ball = state.ball;
  if (player.role === 'gk') {
    const spot = keeperSpot(player, ball);
    const loose = !ball.owner && Math.hypot(ball.x - player.x, ball.y - player.y) < 80;
    if (loose) return { ...toward(player, ball.x, ball.y), sprint: false };
    return { ...toward(player, spot.x, spot.y), sprint: spot.dive };
  }
  const carrier = ball.owner;
  if (carrier && carrier.team === 'home') {
    // A teammate has it: run ahead of them, spread across the pitch.
    const tx = carrier.x + TEAMS.home.attack * 130;
    const ty = PITCH_CENTRE.y + (player.homeY - PITCH_CENTRE.y) * 0.5;
    return { ...toward(player, tx, ty), sprint: false };
  }
  // Defending or chasing a loose ball: stay goal-side of the play.
  const tx = player.homeX + (ball.x - player.homeX) * 0.3;
  const ty = player.homeY + (ball.y - player.homeY) * 0.3;
  return { ...toward(player, tx, ty), sprint: false };
}

/**
 * What an away player does. With the ball they dribble at the home goal,
 * shooting in range and passing when pressed; without it the nearest
 * outfielder presses the carrier or chases a loose ball while the rest hold
 * a goal-side shape. Goalkeepers mind their line and come for loose balls
 * close to them.
 */
export function awayIntent(player, state) {
  const ball = state.ball;
  const players = state.players;
  if (player.role === 'gk') {
    const spot = keeperSpot(player, ball);
    const loose = !ball.owner && Math.hypot(ball.x - player.x, ball.y - player.y) < 80;
    if (loose) return { ...toward(player, ball.x, ball.y), sprint: false, pass: false, shoot: false };
    return { ...toward(player, spot.x, spot.y), sprint: spot.dive, pass: false, shoot: false };
  }

  const goal = attackGoal(TEAMS.away);
  if (ball.owner === player) {
    // Carrying: at the goal, steering off the touchlines and away from a press.
    let ty = PITCH_CENTRE.y + (player.y - PITCH_CENTRE.y) * 0.25;
    const press = nearestOpponent(player, players.home);
    if (press.player && press.dist < 70) {
      ty += (player.y < press.player.y ? -1 : 1) * 90;
    }
    const distGoal = Math.hypot(goal.x - player.x, goal.y - player.y);
    const inLane = Math.abs(player.y - PITCH_CENTRE.y) < SHOOT_LANE;
    const move = toward(player, goal.x, ty);
    return {
      ...move,
      sprint: player.stamina > 40 && distGoal > 130,
      pass: press.dist < PRESSURE_RANGE,
      shoot: distGoal < SHOOT_RANGE && inLane,
    };
  }

  if (ball.owner && ball.owner.team === 'away') {
    // A teammate has it: run ahead of them, toward the home goal.
    const tx = ball.owner.x - 130;
    const ty = PITCH_CENTRE.y + (player.homeY - PITCH_CENTRE.y) * 0.4;
    return { ...toward(player, tx, ty), sprint: false, pass: false, shoot: false };
  }

  // No away player has it: the nearest outfielder hunts the ball, the
  // rest hold a goal-side shape.
  const mates = players.away.filter((mate) => mate.role !== 'gk');
  let nearest = mates[0];
  let nearestDist = Infinity;
  const bx = ball.x + ball.vx * 0.12;
  const by = ball.y + ball.vy * 0.12;
  for (const mate of mates) {
    const d = Math.hypot(mate.x - bx, mate.y - by);
    if (d < nearestDist) {
      nearestDist = d;
      nearest = mate;
    }
  }
  if (nearest === player) {
    const dist = Math.hypot(bx - player.x, by - player.y);
    return { ...toward(player, bx, by), sprint: dist > 130, pass: false, shoot: false };
  }
  const tx = player.homeX + (ball.x - player.homeX) * 0.3;
  const ty = player.homeY + (ball.y - player.homeY) * 0.3;
  return { ...toward(player, tx, ty), sprint: false, pass: false, shoot: false };
}
