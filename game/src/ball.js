// The ball: position, velocity and height, and the physics that move it.
//
// The ball has two lives. Owned by a player it rides at their feet, a step
// ahead of them in the direction they face. Loose, it rolls with friction,
// bounces off the touchlines, rises and falls under gravity, and can be
// trapped by a player who reaches it. The goal lines are open inside the
// mouth while the ball is under the bar, so a shot can cross into the net;
// everywhere else the ball bounces back into play, and the back of the net
// stops it once it is in.
//
// The world owns goals, possession changes and events; this file only moves
// the ball and answers questions about it. Heights are in pixels above the
// ground: z is 0 while the ball rolls and positive while it flies.

import { BALL, CROSSBAR_HEIGHT, GOAL_DEPTH, GOAL_HALF, PITCH, PITCH_CENTRE } from './config.js';

/** How much speed the ball keeps when it bounces off a line or the net. */
const WALL_KEEP = 0.55;
const NET_KEEP = 0.4;
/** How many past positions the motion trail keeps. */
const TRAIL_LENGTH = 8;

/** A fresh ball, dead centre, still, owned by nobody. */
export function createBall() {
  return {
    x: PITCH_CENTRE.x,
    y: PITCH_CENTRE.y,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    /** The player carrying it, or null while it is loose. */
    owner: null,
    /** Recent positions, newest first, for the motion trail. */
    trail: [],
    /** The player a pass is aimed at, or null. */
    passTarget: null,
    /** Seconds left for the pass to stay aimed at its receiver. */
    passTimer: 0,
  };
}

/** The ball's speed along the ground, ignoring any rise. */
export function ballSpeed(ball) {
  return Math.hypot(ball.vx, ball.vy);
}

/** Put the ball on a spot, stopped, owned by nobody, with no pass aimed. */
export function placeBall(ball, x, y) {
  ball.x = x;
  ball.y = y;
  ball.z = 0;
  ball.vx = 0;
  ball.vy = 0;
  ball.vz = 0;
  ball.owner = null;
  ball.trail.length = 0;
  ball.passTarget = null;
  ball.passTimer = 0;
}

/** Give the ball to a player: it stops dead and rides at their feet. */
export function giveBall(ball, player) {
  ball.owner = player;
  ball.vx = 0;
  ball.vy = 0;
  ball.vz = 0;
  ball.z = 0;
  ball.trail.length = 0;
  ball.passTarget = null;
  ball.passTimer = 0;
}

/** Strike the ball loose with a ground velocity and an optional rise. */
export function kickBall(ball, vx, vy, vz) {
  ball.owner = null;
  ball.vx = vx;
  ball.vy = vy;
  ball.vz = vz || 0;
  ball.passTarget = null;
  ball.passTimer = 0;
}

/** Is the ball on the ground and slow enough to be trapped on contact? */
export function isTrappable(ball) {
  return ball.owner === null && ballSpeed(ball) < BALL.trapSpeed && ball.z < BALL.lowHeight;
}

function bounceWalls(ball) {
  const r = BALL.radius;
  const cy = PITCH_CENTRE.y;
  // The goal lines: open inside the mouth while the ball is under the bar,
  // so a shot can cross into the net; otherwise the line plays as a wall.
  const inMouth = Math.abs(ball.y - cy) < GOAL_HALF;
  const underBar = ball.z < CROSSBAR_HEIGHT;
  if (ball.x < PITCH.left + r) {
    if (inMouth && underBar) {
      // Into the net: the back of the net stops it.
      if (ball.x < PITCH.left - GOAL_DEPTH) {
        ball.x = PITCH.left - GOAL_DEPTH;
        ball.vx = Math.abs(ball.vx) * NET_KEEP;
      }
    } else {
      ball.x = PITCH.left + r;
      ball.vx = Math.abs(ball.vx) * WALL_KEEP;
    }
  } else if (ball.x > PITCH.right - r) {
    if (inMouth && underBar) {
      if (ball.x > PITCH.right + GOAL_DEPTH) {
        ball.x = PITCH.right + GOAL_DEPTH;
        ball.vx = -Math.abs(ball.vx) * NET_KEEP;
      }
    } else {
      ball.x = PITCH.right - r;
      ball.vx = -Math.abs(ball.vx) * WALL_KEEP;
    }
  }
  if (ball.y < PITCH.top + r) {
    ball.y = PITCH.top + r;
    ball.vy = Math.abs(ball.vy) * WALL_KEEP;
  } else if (ball.y > PITCH.bottom - r) {
    ball.y = PITCH.bottom - r;
    ball.vy = -Math.abs(ball.vy) * WALL_KEEP;
  }
}

/** Advance the ball one step. The owner moves first; the ball follows them. */
export function updateBall(ball, dt) {
  if (ball.passTimer > 0) ball.passTimer -= dt;
  const owner = ball.owner;
  if (owner) {
    // Ride a step ahead of the carrier, in the direction they face.
    const ahead = 13 + BALL.radius - 4;
    ball.x = owner.x + owner.faceX * ahead;
    ball.y = owner.y + owner.faceY * ahead;
    ball.z = 0;
    ball.vx = 0;
    ball.vy = 0;
    ball.vz = 0;
    ball.trail.length = 0;
    return;
  }

  // Rolling friction: a steady drag that brings the ball to a stop.
  const speed = ballSpeed(ball);
  if (speed > 0) {
    const kept = Math.max(0, speed - BALL.friction * dt);
    const scale = kept / speed;
    ball.vx *= scale;
    ball.vy *= scale;
    if (kept === 0) {
      ball.vx = 0;
      ball.vy = 0;
    }
  }

  // Height: rise, then gravity pulls it back down; it bounces once, softly.
  if (ball.z > 0 || ball.vz !== 0) {
    ball.vz -= BALL.gravity * dt;
    ball.z += ball.vz * dt;
    if (ball.z <= 0) {
      ball.z = 0;
      if (ball.vz < -70) ball.vz = -ball.vz * 0.45;
      else ball.vz = 0;
    }
  }

  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  bounceWalls(ball);

  // The trail only matters while the ball is flying; a rolling ball leaves none.
  if (ballSpeed(ball) > 60) {
    ball.trail.unshift({ x: ball.x, y: ball.y });
    if (ball.trail.length > TRAIL_LENGTH) ball.trail.length = TRAIL_LENGTH;
  } else {
    ball.trail.length = 0;
  }
}
