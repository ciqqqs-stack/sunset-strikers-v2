// The players: formations, movement, stamina, tackling, trapping, the
// human-controlled player, and the AI that drives teammates and opponents.
// No drawing here and no screens: this module moves bodies and decides.
import { BALL, CROSSBAR_HEIGHT, EVENTS, FORMATION, GOAL_HALF, PITCH, PITCH_CENTRE, PLAYER, TACKLE, TEAMS } from './config.js';

/** The goal a team attacks: the line and mouth at that end of the pitch. */
export function attackGoal(team) {
  const x = team.attack === 1 ? PITCH.right : PITCH.left;
  return { x, y: PITCH_CENTRE.y };
}

/** A formation spot for a team, mirrored for the side that attacks left. */
function formationSpot(team, slot) {
  const fx = team.attack === 1 ? slot.x : 1 - slot.x;
  return {
    x: PITCH.left + fx * (PITCH.right - PITCH.left),
    y: PITCH.top + slot.y * (PITCH.bottom - PITCH.top),
  };
}

function makePlayer(team, slot) {
  const spot = formationSpot(team, slot);
  return {
    team: team.key,
    role: slot.role,
    num: slot.num,
    x: spot.x,
    y: spot.y,
    vx: 0,
    vy: 0,
    faceX: team.attack,
    faceY: 0,
    stamina: PLAYER.staminaMax,
    homeX: spot.x,
    homeY: spot.y,
    tackleTimer: 0,
    tackleCooldown: 0,
    shield: 0,
    controlled: false,
    distributeTimer: 0,
  };
}

export function createPlayers() {
  const home = FORMATION.map((slot) => makePlayer(TEAMS.home, slot));
  const away = FORMATION.map((slot) => makePlayer(TEAMS.away, slot));
  return { home, away, all: [...home, ...away] };
}

export function resetFormation(players, teamWithKickoff) {
  for (const player of players.all) {
    player.x = player.homeX;
    player.y = player.homeY;
    player.vx = 0;
    player.vy = 0;
    player.stamina = PLAYER.staminaMax;
    player.tackleTimer = 0;
    player.tackleCooldown = 0;
    player.distributeTimer = 0;
  }
  // The kickoff taker stands on the ball at the centre spot.
  const taker = players[teamWithKickoff].find((p) => p.role === 'fw');
  taker.x = PITCH_CENTRE.x - (teamWithKickoff === 'home' ? 26 : -26);
  taker.y = PITCH_CENTRE.y;
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** The outfield player of a team nearest the ball. */
export function nearestOutfield(team, ball) {
  let best = null;
  let bestDist = Infinity;
  for (const player of team) {
    if (player.role === 'gk') continue;
    const d = distance(player, ball);
    if (d < bestDist) {
      bestDist = d;
      best = player;
    }
  }
  return best;
}

/** The player of a team nearest the ball, goalkeeper included. */
function nearestAny(team, ball) {
  let best = null;
  let bestDist = Infinity;
  for (const player of team) {
    const d = distance(player, ball);
    if (d < bestDist) {
      bestDist = d;
      best = player;
    }
  }
  return best;
}

/** The teammate to pass to: the most open one ahead of the carrier. */
export function bestPassTarget(carrier, teammates, opponents, ball) {
  let best = null;
  let bestScore = -Infinity;
  for (const mate of teammates) {
    if (mate === carrier || mate.role === 'gk') continue;
    // Ahead of the carrier, toward the goal they attack.
    const team = TEAMS[carrier.team];
    const ahead = (mate.x - carrier.x) * team.attack;
    // How open: distance to the nearest opponent.
    let nearestOpp = Infinity;
    for (const opp of opponents) nearestOpp = Math.min(nearestOpp, distance(mate, opp));
    const score = ahead * 0.9 + nearestOpp * 1.4 + (mate.role === 'fw' ? 30 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = mate;
    }
  }
  return best ?? nearestOutfield(teammates, ball);
}

/** Where to aim a shot: the far corner from the goalkeeper, with a little error. */
export function shootTarget(carrier, goal, gk, random) {
  const farCorner = gk.y < PITCH_CENTRE.y ? goal.y + GOAL_HALF - 18 : goal.y - GOAL_HALF + 18;
  const error = (random() - 0.5) * 26;
  return { x: goal.x, y: farCorner + error };
}

function clampToPitch(player) {
  player.x = Math.min(PITCH.right - 6, Math.max(PITCH.left + 6, player.x));
  player.y = Math.min(PITCH.bottom - 6, Math.max(PITCH.top + 6, player.y));
}

/** Accelerate a player toward a velocity; sprinting drains stamina. */
function drive(player, wantX, wantY, speed, sprinting, dt) {
  const rate = Math.min(1, 9 * dt);
  player.vx += (wantX * speed - player.vx) * rate;
  player.vy += (wantY * speed - player.vy) * rate;
  player.x += player.vx * dt;
  player.y += player.vy * dt;
  const moving = Math.hypot(player.vx, player.vy) > 24;
  if (moving) {
    const len = Math.hypot(player.vx, player.vy) || 1;
    player.faceX = player.vx / len;
    player.faceY = player.vy / len;
  }
  if (sprinting && moving) {
    player.stamina = Math.max(0, player.stamina - PLAYER.sprintDrain * dt);
  } else {
    const regen = moving ? PLAYER.staminaRegen : PLAYER.staminaRegenStill;
    player.stamina = Math.min(PLAYER.staminaMax, player.stamina + regen * dt);
  }
}

/** A player's top speed, with stamina and the ball taken into account. */
function topSpeed(player, hasBall, sprinting) {
  let speed = player.role === 'gk' ? PLAYER.gkSpeed : PLAYER.speed;
  if (hasBall) speed *= PLAYER.dribbleFactor;
  if (player.stamina < PLAYER.lowStamina) speed *= PLAYER.lowStaminaFactor;
  if (sprinting && player.stamina > 0) speed *= PLAYER.sprintMultiplier;
  return speed;
}

function moveToward(player, tx, ty, sprinting, dt, hasBall) {
  const dx = tx - player.x;
  const dy = ty - player.y;
  const len = Math.hypot(dx, dy);
  if (len < 4) {
    drive(player, 0, 0, topSpeed(player, hasBall, false), false, dt);
    return;
  }
  drive(player, dx / len, dy / len, topSpeed(player, hasBall, sprinting), sprinting, dt);
}

/** The goalkeeper's place on the line: between the ball and the goal's centre. */
function gkSpot(player, ball) {
  const team = TEAMS[player.team];
  const lineX = team.attack === 1 ? PITCH.left : PITCH.right;
  const offLine = team.attack === 1 ? 26 : -26;
  // Stand on the line through the ball and the goal centre.
  const t = (lineX - ball.x) / (PITCH_CENTRE.x - ball.x || 1);
  const y = ball.y + (PITCH_CENTRE.y - ball.y) * Math.max(0, Math.min(1, t));
  const clamped = Math.min(PITCH_CENTRE.y + GOAL_HALF - 8, Math.max(PITCH_CENTRE.y - GOAL_HALF + 8, y));
  const ballDist = Math.abs(ball.x - lineX);
  const comeOut = ballDist < 260 ? 34 : ballDist < 420 ? 16 : 0;
  return { x: lineX + offLine + (team.attack === 1 ? comeOut : -comeOut), y: clamped };
}

/** The AI goalkeeper: hold the line, collect a loose ball, distribute after a catch. */
function updateGoalkeeper(player, ballApi, match, dt) {
  const ball = ballApi.ball;
  const team = TEAMS[player.team];
  if (ball.owner === player) {
    player.distributeTimer += dt;
    if (player.distributeTimer > 0.8) {
      player.distributeTimer = 0;
      const mates = match.players[player.team].filter((p) => p.role !== 'gk');
      const target = bestPassTarget(player, mates, match.players[player.team === 'home' ? 'away' : 'home'], ball);
      ballApi.passTo(player, target);
      match.events |= EVENTS.PASS;
    }
    drive(player, 0, 0, 0, false, dt);
    return;
  }
  player.distributeTimer = 0;
  // A shot flying at this goal: dive for where it will cross the line.
  if (ball.owner === null && ballApi.speed() > 320 && ball.z < CROSSBAR_HEIGHT) {
    const goalX = team.attack === 1 ? PITCH.left : PITCH.right;
    const towardGoal = ball.vx * (goalX - ball.x) > 0;
    if (towardGoal && Math.abs(ball.vx) > 60) {
      const t = (goalX - ball.x) / ball.vx;
      const crossY = ball.y + ball.vy * t;
      if (crossY > PITCH_CENTRE.y - GOAL_HALF - 10 && crossY < PITCH_CENTRE.y + GOAL_HALF + 10 && t > 0 && t < 0.45) {
        // Dive: flat out toward the crossing point.
        const dx = goalX - player.x;
        const dy = crossY - player.y;
        const len = Math.hypot(dx, dy) || 1;
        drive(player, dx / len, dy / len, 240, false, dt);
        return;
      }
    }
  }
  // A slow loose ball near the box: come and collect it.
  const lineX = team.attack === 1 ? PITCH.left : PITCH.right;
  const nearBox = Math.abs(ball.x - lineX) < 190 && ballApi.speed() < 260 && ball.owner === null;
  if (nearBox) {
    moveToward(player, ball.x, ball.y, false, dt, false);
    return;
  }
  const spot = gkSpot(player, ball);
  moveToward(player, spot.x, spot.y, false, dt, false);
}

/** The AI ball carrier: dribble at goal, pass when pressed, shoot in range. */
function updateCarrier(player, ballApi, match, dt) {
  const ball = ballApi.ball;
  const team = TEAMS[player.team];
  const goal = attackGoal(team);
  const opponents = match.players[player.team === 'home' ? 'away' : 'home'];
  const gk = opponents.find((p) => p.role === 'gk');
  const distGoal = Math.hypot(goal.x - player.x, goal.y - player.y);
  const nearestOpp = opponents.reduce((best, opp) => Math.min(best, distance(player, opp)), Infinity);

  // Shoot when close and the lane is there.
  if (distGoal < 250 && Math.abs(player.y - PITCH_CENTRE.y) < 200 && nearestOpp > 26) {
    const target = shootTarget(player, goal, gk, match.random);
    ballApi.shootAt(player, target.x, target.y, 0);
    match.events |= EVENTS.SHOT;
    return;
  }
  // Pressed hard: pass to the most open teammate.
  if (nearestOpp < 34) {
    const mates = match.players[player.team].filter((p) => p !== player);
    const target = bestPassTarget(player, mates, opponents, ball);
    if (target) {
      ballApi.passTo(player, target);
      match.events |= EVENTS.PASS;
      return;
    }
  }
  // Dribble at the goal, steering away from the touchlines.
  const aimY = PITCH_CENTRE.y + (player.y - PITCH_CENTRE.y) * 0.25;
  moveToward(player, goal.x, aimY, nearestOpp > 90, dt, true);
}

/** A teammate without the ball: support the attack or drop into shape. */
function updateSupport(player, ballApi, match, dt) {
  const ball = ballApi.ball;
  const hasBall = ball.owner !== null && ball.owner.team === player.team;
  const team = TEAMS[player.team];
  if (ball.owner === null) {
    // Loose ball: the nearest outfield player chases it.
    const chaser = nearestOutfield(match.players[player.team], ball);
    if (chaser === player) {
      moveToward(player, ball.x, ball.y, true, dt, false);
      return;
    }
  }
  if (hasBall) {
    // Attacking shape: shift toward the ball, the forward making a run.
    const run = player.role === 'fw' && ball.owner !== player;
    const tx = run
      ? PITCH_CENTRE.x + team.attack * 320
      : player.homeX + (ball.x - player.homeX) * 0.38;
    const ty = run ? PITCH_CENTRE.y + (player.homeY - PITCH_CENTRE.y) * 0.4 : player.homeY + (ball.y - player.homeY) * 0.38;
    moveToward(player, tx, ty, false, dt, false);
    return;
  }
  // Defending shape: drop toward our own goal, the nearest pressing the carrier.
  const carrier = ball.owner;
  if (carrier && carrier.team !== player.team) {
    const presser = nearestOutfield(match.players[player.team], ball);
    if (presser === player) {
      moveToward(player, ball.x + ball.vx * 0.12, ball.y + ball.vy * 0.12, true, dt, false);
      return;
    }
    const second = [...match.players[player.team]]
      .filter((p) => p.role !== 'gk' && p !== presser)
      .sort((a, b) => distance(a, ball) - distance(b, ball))[0];
    if (second === player) {
      // Cut the lane: between the carrier and our goal.
      const goal = attackGoal(TEAMS[player.team === 'home' ? 'away' : 'home']);
      moveToward(player, (carrier.x + goal.x) / 2, (carrier.y + goal.y) / 2, false, dt, false);
      return;
    }
  }
  const back = team.attack === 1 ? -90 : 90;
  moveToward(player, player.homeX + back, player.homeY + (ball.y - player.homeY) * 0.2, false, dt, false);
}

/** A defender in contact with the carrier wins the ball after a short hold. */
function updateTackles(players, ballApi, match, dt) {
  const ball = ballApi.ball;
  const carrier = ball.owner;
  if (!carrier || ball.z > BALL.lowHeight || carrier.shield > 0) return;
  for (const player of players.all) {
    if (player.team === carrier.team || player.role === 'gk') continue;
    if (player.tackleCooldown > 0) player.tackleCooldown -= dt;
    const d = distance(player, carrier);
    if (d < TACKLE.radius && player.tackleCooldown <= 0) {
      player.tackleTimer += dt;
      if (player.tackleTimer >= TACKLE.holdTime) {
        player.tackleTimer = 0;
        player.tackleCooldown = TACKLE.cooldown;
        // Clean steal: the tackler takes the ball at their feet.
        ballApi.carry(player);
        ball.lastTouch = player.team;
        match.events |= EVENTS.TACKLE;
        return;
      }
    } else {
      player.tackleTimer = 0;
    }
  }
}

/** A loose ball is trapped by the nearest player who can reach it. */
function updateTraps(players, ballApi) {
  const ball = ballApi.ball;
  if (ball.owner !== null || ball.z > BALL.lowHeight) return;
  let best = null;
  let bestDist = Infinity;
  for (const player of players.all) {
    const d = distance(player, ball);
    const isTarget = ball.passTarget === player;
    const reach = isTarget ? BALL.passTrapRadius : BALL.controlRadius;
    const fastEnough = isTarget || ballApi.speed() < BALL.trapSpeed;
    if (d < reach && fastEnough && d < bestDist) {
      bestDist = d;
      best = player;
    }
  }
  if (best) {
    ballApi.carry(best);
    ball.lastTouch = best.team;
  }
}

/** The human's player: nearest to the ball, with a little stickiness. */
export function pickControlled(players, ball, current) {
  const carrier = ball.owner;
  if (carrier && carrier.team === 'home' && carrier.role !== 'gk') return carrier;
  let best = null;
  let bestDist = Infinity;
  for (const player of players.home) {
    if (player.role === 'gk') continue;
    const d = distance(player, ball);
    if (d < bestDist) {
      bestDist = d;
      best = player;
    }
  }
  if (!current || current.role === 'gk') return best;
  const currentDist = distance(current, ball);
  if (best !== current && bestDist < currentDist - 26) return best;
  return current;
}

/**
 * Move every player one step. `input` drives the controlled player; everyone
 * else runs the AI. `match` carries the ball, the teams, the random source and
 * the event flags this step raises.
 */
export function updatePlayers(players, ballApi, match, input, dt) {
  const ball = ballApi.ball;
  for (const player of players.all) clampToPitch(player);

  const controlled = pickControlled(players, ball, players.controlled);
  players.controlled = controlled;
  for (const player of players.home) player.controlled = player === controlled;

  for (const player of players.all) {
    if (player.shield > 0) player.shield -= dt;
    if (player.role === 'gk') {
      updateGoalkeeper(player, ballApi, match, dt);
      continue;
    }
    if (player.controlled) continue;
    if (ball.owner === player) updateCarrier(player, ballApi, match, dt);
    else updateSupport(player, ballApi, match, dt);
  }

  // The human's player: move, pass, shoot, sprint.
  if (controlled) {
    const move = input.moveVector();
    const sprinting = input.sprintHeld() && controlled.stamina > 0;
    const hasBall = ball.owner === controlled;
    const speed = topSpeed(controlled, hasBall, sprinting);
    drive(controlled, move.x, move.y, speed, sprinting, dt);
    if (hasBall) {
      if (input.shootPressed()) {
        const team = TEAMS.home;
        const goal = attackGoal(team);
        const gk = players.away.find((p) => p.role === 'gk');
        const target = shootTarget(controlled, goal, gk, match.random);
        ballApi.shootAt(controlled, target.x, target.y, 0);
        match.events |= EVENTS.SHOT;
      } else if (input.passPressed()) {
        const clicked = input.clickPoint();
        const mates = players.home.filter((p) => p !== controlled);
        const opponents = players.away;
        let target = null;
        if (clicked) {
          let bestDist = 170;
          for (const mate of mates) {
            const d = Math.hypot(mate.x - clicked.x, mate.y - clicked.y);
            if (d < bestDist) {
              bestDist = d;
              target = mate;
            }
          }
          if (!target) {
            // A through ball to the clicked spot: the ball goes there loose.
            const dx = clicked.x - controlled.x;
            const dy = clicked.y - controlled.y;
            const dist = Math.hypot(dx, dy) || 1;
            const pace = dist / BALL.passTime;
            ballApi.kick((dx / dist) * pace, (dy / dist) * pace, 0, null);
            match.events |= EVENTS.PASS;
          }
        } else {
          target = bestPassTarget(controlled, mates, opponents, ball);
        }
        if (target) {
          ballApi.passTo(controlled, target);
          match.events |= EVENTS.PASS;
        }
      }
    }
  }

  updateTackles(players, ballApi, match, dt);
  updateTraps(players, ballApi);
}
