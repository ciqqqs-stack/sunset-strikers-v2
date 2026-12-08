// The ball: rolling and flying physics, trapping, passing and shooting.
// It knows nothing about screens or input; the world tells it who kicked it
// and the players decide when to take it.
import { BALL, CROSSBAR_HEIGHT, GOAL_DEPTH, GOAL_HALF, PITCH, PITCH_CENTRE } from './config.js';

export const BALL_FREE = 0;
export const BALL_OWNED = 1;

/** Where a goal is: the line the ball must cross and the mouth it must be inside. */
export function goalMouth(team) {
  const x = team.attack === 1 ? PITCH.right : PITCH.left;
  return { x, top: PITCH_CENTRE.y - GOAL_HALF, bottom: PITCH_CENTRE.y + GOAL_HALF };
}

export function createBall() {
  const ball = {
    x: PITCH_CENTRE.x,
    y: PITCH_CENTRE.y,
    vx: 0,
    vy: 0,
    /** Height above the ground: a shot rises, then gravity brings it down. */
    z: 0,
    vz: 0,
    /** The player carrying it, or null while it is loose. */
    owner: null,
    /** The team that touched it last (for throw-ins, corners and goal kicks). */
    lastTouch: 'home',
    /** The intended receiver of a pass, while the pass is still travelling. */
    passTarget: null,
    passTargetTimer: 0,
    /** Previous positions, for the motion trail the renderer draws at speed. */
    trail: [],
  };

  function reset(x, y) {
    ball.x = x;
    ball.y = y;
    ball.vx = 0;
    ball.vy = 0;
    ball.z = 0;
    ball.vz = 0;
    ball.owner = null;
    ball.passTarget = null;
    ball.passTargetTimer = 0;
    ball.trail.length = 0;
  }

  function speed() {
    return Math.hypot(ball.vx, ball.vy);
  }

  /** A kick: loose ball, a velocity, and (for a pass) the teammate it is aimed at. */
  function kick(vx, vy, rise, target) {
    ball.owner = null;
    ball.vx = vx;
    ball.vy = vy;
    ball.vz = rise;
    ball.passTarget = target ?? null;
    ball.passTargetTimer = target ? BALL.passTargetTime : 0;
  }

  /** Pass to a teammate: timed to arrive, with a lead on where they are heading. */
  function passTo(from, target) {
    const tx = target.x + target.vx * BALL.passTime;
    const ty = target.y + target.vy * BALL.passTime;
    const dx = tx - from.x;
    const dy = ty - from.y;
    const dist = Math.hypot(dx, dy) || 1;
    const pace = dist / BALL.passTime;
    kick((dx / dist) * pace, (dy / dist) * pace, 0, target);
  }

  /** Shoot at a goal: fast, rising, aimed at a corner with a little error. */
  function shootAt(from, goalX, aimY, error) {
    const dx = goalX - from.x;
    const dy = aimY + error - from.y;
    const dist = Math.hypot(dx, dy) || 1;
    const pace = BALL.shotSpeed;
    kick((dx / dist) * pace, (dy / dist) * pace, BALL.shotRise, null);
  }

  /** Carry the ball at a player's feet, a touch ahead of where they face. */
  function carry(player) {
    ball.owner = player;
    ball.vx = player.vx;
    ball.vy = player.vy;
    ball.z = 0;
    ball.vz = 0;
    const fx = player.faceX;
    const fy = player.faceY;
    ball.x = player.x + fx * (BALL.controlRadius - 2);
    ball.y = player.y + fy * (BALL.controlRadius - 2);
  }

  /**
   * One step of loose-ball physics. Returns 'goal-home', 'goal-away',
   * 'touch' (over a touchline), 'line' (over a goal line, outside the mouth)
   * or '' when the ball stays in play.
   */
  function step(dt) {
    if (ball.owner !== null) return '';
    ball.trail.unshift({ x: ball.x, y: ball.y });
    if (ball.trail.length > 5) ball.trail.pop();

    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    // Rolling friction slows the ball; a ball in the air keeps its pace.
    if (ball.z <= 0) {
      const sp = speed();
      const slow = BALL.friction * dt;
      if (sp <= slow) {
        ball.vx = 0;
        ball.vy = 0;
      } else {
        ball.vx *= (sp - slow) / sp;
        ball.vy *= (sp - slow) / sp;
      }
    }
    if (ball.z > 0 || ball.vz !== 0) {
      ball.z += ball.vz * dt;
      ball.vz -= BALL.gravity * dt;
      if (ball.z <= 0) {
        ball.z = 0;
        ball.vz = 0;
      }
    }
    if (ball.passTargetTimer > 0) ball.passTargetTimer -= dt;
    if (ball.passTargetTimer <= 0) ball.passTarget = null;

    // A goal: over the line, inside the mouth, under the bar.
    if (ball.x > PITCH.right && ball.z < CROSSBAR_HEIGHT) {
      if (ball.y > PITCH_CENTRE.y - GOAL_HALF && ball.y < PITCH_CENTRE.y + GOAL_HALF) return 'goal-home';
      return 'line';
    }
    if (ball.x < PITCH.left && ball.z < CROSSBAR_HEIGHT) {
      if (ball.y > PITCH_CENTRE.y - GOAL_HALF && ball.y < PITCH_CENTRE.y + GOAL_HALF) return 'goal-away';
      return 'line';
    }
    // Over the bar: the ball sails on past the line and out.
    if (ball.x > PITCH.right + GOAL_DEPTH || ball.x < PITCH.left - GOAL_DEPTH) return 'line';
    if (ball.y < PITCH.top || ball.y > PITCH.bottom) return 'touch';
    return '';
  }

  return { ball, reset, speed, kick, passTo, shootAt, carry, step };
}
