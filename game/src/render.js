// Drawing only: the match state and the current screen in, pixels out. The
// 1280x720 playfield is scaled to fit the window and centred, the margin
// filled with the backdrop colour. Generated artwork is used wherever it
// loaded (pitch photo, stadium backdrop, kit sprites, ball, goal nets);
// every image has a canvas-drawn fallback, so the game never breaks if an
// asset fails to load.
import { createRandom } from './random.js';
import { BALL, FIELD, FONT, GOAL_DEPTH, GOAL_HALF, MATCH_LENGTH, PALETTE, PITCH, PITCH_CENTRE, TEAMS } from './config.js';
import { PHASE_FULLTIME, PHASE_GOAL } from './world.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

const PANEL = { width: 580, top: 150, line: 32, bottom: 76 };
const STRIPES = 11;
/** How deep the photographed goal net is drawn behind each goal line. */
const GOAL_IMG_DEPTH = 78;
/** Player sprite drawn radius (a touch bigger than the body circle, so the kit reads). */
const SPRITE_RADIUS = 15;
/** Ball photo drawn radius. */
const BALL_IMG_RADIUS = 11;

function cachedLabel(prefix) {
  let value = null;
  let text = '';
  return function label(next) {
    if (next !== value) {
      value = next;
      text = prefix + next;
    }
    return text;
  };
}

/** The crowd: dots in the stands, placed once from a fixed seed. */
function buildCrowd(random) {
  const dots = [];
  const colours = [PALETTE.crowdA, PALETTE.crowdB, PALETTE.crowdC, PALETTE.crowdD, PALETTE.crowdE, PALETTE.crowdF];
  const inNet = (x, y) => {
    const inLeft = x < PITCH.left && x > PITCH.left - GOAL_DEPTH - 8 && y > PITCH_CENTRE.y - GOAL_HALF - 8 && y < PITCH_CENTRE.y + GOAL_HALF + 8;
    const inRight = x > PITCH.right && x < PITCH.right + GOAL_DEPTH + 8 && y > PITCH_CENTRE.y - GOAL_HALF - 8 && y < PITCH_CENTRE.y + GOAL_HALF + 8;
    return inLeft || inRight;
  };
  const inScoreboard = (x, y) => x > 420 && x < 860 && y < 76;
  for (let i = 0; i < 950; i += 1) {
    const x = 6 + random() * (FIELD.width - 12);
    const y = 6 + random() * (FIELD.height - 12);
    const onPitch = x > PITCH.left - 4 && x < PITCH.right + 4 && y > PITCH.top - 4 && y < PITCH.bottom + 4;
    if (onPitch || inNet(x, y) || inScoreboard(x, y)) continue;
    dots.push({ x, y, colour: colours[Math.floor(random() * colours.length)], phase: random() * Math.PI * 2, size: 2.4 + random() * 1.8 });
  }
  return dots;
}

export function createRenderer(canvas, assets) {
  const context = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  const crowd = buildCrowd(createRandom(20261207));
  const scoreLabel = cachedLabel('');
  const clockLabel = cachedLabel('');
  const A = assets || {};

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    canvas.width = width;
    canvas.height = height;
    view.scale = Math.min(width / FIELD.width, height / FIELD.height);
    view.x = (width - FIELD.width * view.scale) / 2;
    view.y = (height - FIELD.height * view.scale) / 2;
  }

  const fonts = new Map();
  function text(value, x, y, size, color, align, weight) {
    const key = `${weight || ''}${size}`;
    if (!fonts.has(key)) fonts.set(key, `${weight ? weight + ' ' : ''}${size}px ${FONT}`);
    context.font = fonts.get(key);
    context.fillStyle = color;
    context.textAlign = align;
    context.fillText(value, x, y);
  }

  function roundRectPath(x, y, w, h, r) {
    context.beginPath();
    context.moveTo(x + r, y);
    context.arcTo(x + w, y, x + w, y + h, r);
    context.arcTo(x + w, y + h, x, y + h, r);
    context.arcTo(x, y + h, x, y, r);
    context.arcTo(x, y, x + w, y, r);
    context.closePath();
  }

  /** Draw an image cover-fitting a rect (crop overflow, keep aspect). */
  function drawCover(img, x, y, w, h) {
    const s = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    const dw = img.naturalWidth * s;
    const dh = img.naturalHeight * s;
    context.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  }

  function drawStands(state) {
    if (A.stadium) {
      // The photographed stadium is the backdrop; its own crowd fills the stands.
      drawCover(A.stadium, 0, 0, FIELD.width, FIELD.height);
      context.fillStyle = 'rgba(8, 16, 11, 0.25)';
      context.fillRect(0, 0, FIELD.width, FIELD.height);
      // A running track ring around the pitch.
      context.strokeStyle = 'rgba(244, 248, 244, 0.35)';
      context.lineWidth = 2;
      context.strokeRect(PITCH.left - 14, PITCH.top - 14, PITCH.right - PITCH.left + 28, PITCH.bottom - PITCH.top + 28);
      return;
    }
    context.fillStyle = PALETTE.stand;
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    // A running track ring around the pitch.
    context.strokeStyle = PALETTE.standLine;
    context.lineWidth = 2;
    context.strokeRect(PITCH.left - 14, PITCH.top - 14, PITCH.right - PITCH.left + 28, PITCH.bottom - PITCH.top + 28);
    const cheer = state.crowdCheer;
    for (let i = 0; i < crowd.length; i += 1) {
      const dot = crowd[i];
      const jump = cheer > 0 ? Math.abs(Math.sin(state.elapsed * 9 + dot.phase)) * cheer * 7 : Math.sin(state.elapsed * 1.4 + dot.phase) * 0.8;
      context.fillStyle = dot.colour;
      context.beginPath();
      context.arc(dot.x, dot.y - jump, dot.size, 0, Math.PI * 2);
      context.fill();
    }
  }

  function drawPitch() {
    if (A.pitch) {
      // The photographed pitch carries its own lines, stripes and boxes.
      context.drawImage(A.pitch, PITCH.left, PITCH.top, PITCH.right - PITCH.left, PITCH.bottom - PITCH.top);
      return;
    }
    // Fallback: mowing stripes and painted lines.
    const stripeWidth = (PITCH.right - PITCH.left) / STRIPES;
    for (let i = 0; i < STRIPES; i += 1) {
      context.fillStyle = i % 2 === 0 ? PALETTE.grassA : PALETTE.grassB;
      context.fillRect(PITCH.left + i * stripeWidth, PITCH.top, stripeWidth + 1, PITCH.bottom - PITCH.top);
    }
    context.strokeStyle = PALETTE.line;
    context.lineWidth = 3;
    context.strokeRect(PITCH.left, PITCH.top, PITCH.right - PITCH.left, PITCH.bottom - PITCH.top);
    // Halfway line and centre circle.
    context.beginPath();
    context.moveTo(PITCH_CENTRE.x, PITCH.top);
    context.lineTo(PITCH_CENTRE.x, PITCH.bottom);
    context.stroke();
    context.beginPath();
    context.arc(PITCH_CENTRE.x, PITCH_CENTRE.y, 78, 0, Math.PI * 2);
    context.stroke();
    context.fillStyle = PALETTE.line;
    context.beginPath();
    context.arc(PITCH_CENTRE.x, PITCH_CENTRE.y, 4, 0, Math.PI * 2);
    context.fill();
    // Penalty and goal areas, both ends.
    for (const side of [1, -1]) {
      const gx = side === 1 ? PITCH.left : PITCH.right;
      const dir = side === 1 ? 1 : -1;
      context.strokeRect(Math.min(gx, gx + dir * 150), PITCH_CENTRE.y - 150, 150, 300);
      context.strokeRect(Math.min(gx, gx + dir * 68), PITCH_CENTRE.y - 92, 68, 184);
      context.beginPath();
      context.arc(gx + dir * 108, PITCH_CENTRE.y, 4, 0, Math.PI * 2);
      context.fill();
      // Penalty arc.
      context.beginPath();
      context.arc(gx + dir * 108, PITCH_CENTRE.y, 62, side === 1 ? -0.93 : Math.PI - 0.93, side === 1 ? 0.93 : Math.PI + 0.93);
      context.stroke();
    }
    // Corner arcs.
    for (const cx of [PITCH.left, PITCH.right]) {
      for (const cy of [PITCH.top, PITCH.bottom]) {
        context.beginPath();
        context.arc(cx, cy, 18, cx === PITCH.left ? (cy === PITCH.top ? 0 : -Math.PI / 2) : (cy === PITCH.top ? Math.PI / 2 : Math.PI), cx === PITCH.left ? (cy === PITCH.top ? Math.PI / 2 : 0) : (cy === PITCH.top ? Math.PI : Math.PI / 2));
        context.stroke();
      }
    }
  }

  function drawGoals() {
    for (const side of [1, -1]) {
      const gx = side === 1 ? PITCH.left : PITCH.right;
      const img = side === 1 ? A.goalLeft : A.goalRight;
      if (img) {
        // Photographed net: mouth on the goal line, net reaching into the stands.
        const w = GOAL_IMG_DEPTH;
        const h = GOAL_HALF * 2;
        const x = side === 1 ? gx - w : gx;
        context.drawImage(img, x, PITCH_CENTRE.y - GOAL_HALF, w, h);
      } else {
        // Fallback: a pale net box with a grid.
        const netX = side === 1 ? gx - GOAL_DEPTH : gx;
        context.fillStyle = 'rgba(244, 248, 244, 0.16)';
        context.fillRect(netX, PITCH_CENTRE.y - GOAL_HALF, GOAL_DEPTH, GOAL_HALF * 2);
        context.strokeStyle = 'rgba(244, 248, 244, 0.35)';
        context.lineWidth = 1;
        for (let i = 1; i < 4; i += 1) {
          context.beginPath();
          context.moveTo(netX + (GOAL_DEPTH / 4) * i, PITCH_CENTRE.y - GOAL_HALF);
          context.lineTo(netX + (GOAL_DEPTH / 4) * i, PITCH_CENTRE.y + GOAL_HALF);
          context.stroke();
        }
        for (let i = 1; i < 6; i += 1) {
          context.beginPath();
          context.moveTo(netX, PITCH_CENTRE.y - GOAL_HALF + (GOAL_HALF * 2 / 6) * i);
          context.lineTo(netX + GOAL_DEPTH, PITCH_CENTRE.y - GOAL_HALF + (GOAL_HALF * 2 / 6) * i);
          context.stroke();
        }
      }
      // Posts and crossbar (drawn over the photo so the mouth reads crisply).
      context.fillStyle = PALETTE.post;
      context.fillRect(gx - 3, PITCH_CENTRE.y - GOAL_HALF - 3, 6, 8);
      context.fillRect(gx - 3, PITCH_CENTRE.y + GOAL_HALF - 5, 6, 8);
      context.fillRect(gx - 3, PITCH_CENTRE.y - GOAL_HALF - 3, 6, GOAL_HALF * 2 + 6);
    }
  }

  function drawPlayer(player, state) {
    const team = TEAMS[player.team];
    const isGk = player.role === 'gk';
    const sprite = player.team === 'home' ? A.ember : A.azure;
    // Ring under the ball carrier and the controlled player.
    if (state.ball.owner === player) {
      context.strokeStyle = 'rgba(255, 255, 255, 0.75)';
      context.lineWidth = 2;
      context.beginPath();
      context.arc(player.x, player.y, 20, 0, Math.PI * 2);
      context.stroke();
    }
    if (player.controlled) {
      context.strokeStyle = PALETTE.gold;
      context.lineWidth = 3;
      context.beginPath();
      context.arc(player.x, player.y, 23, 0, Math.PI * 2);
      context.stroke();
      // Marker above the controlled player.
      context.fillStyle = PALETTE.gold;
      context.beginPath();
      context.moveTo(player.x, player.y - 30);
      context.lineTo(player.x - 6, player.y - 40);
      context.lineTo(player.x + 6, player.y - 40);
      context.closePath();
      context.fill();
    }
    if (sprite) {
      // The photographed kit, clipped to a circle; goalkeepers get a gold ring.
      context.save();
      context.beginPath();
      context.arc(player.x, player.y, SPRITE_RADIUS, 0, Math.PI * 2);
      context.clip();
      context.drawImage(sprite, player.x - SPRITE_RADIUS, player.y - SPRITE_RADIUS, SPRITE_RADIUS * 2, SPRITE_RADIUS * 2);
      context.restore();
      context.strokeStyle = isGk ? '#f2c94c' : team.dark;
      context.lineWidth = 2;
      context.beginPath();
      context.arc(player.x, player.y, SPRITE_RADIUS, 0, Math.PI * 2);
      context.stroke();
      // Facing tick.
      context.strokeStyle = 'rgba(255,255,255,0.9)';
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(player.x, player.y);
      context.lineTo(player.x + player.faceX * 19, player.y + player.faceY * 19);
      context.stroke();
      // Number, with a dark halo so it reads on the photo.
      context.lineWidth = 3;
      context.strokeStyle = 'rgba(0,0,0,0.65)';
      context.strokeText(String(player.num), player.x, player.y + 4);
      text(String(player.num), player.x, player.y + 4, 11, '#ffffff', 'center', '700');
    } else {
      // Fallback: a plain kit-coloured disc.
      context.fillStyle = isGk ? '#f2c94c' : team.colour;
      context.strokeStyle = isGk ? '#8a6d1f' : team.dark;
      context.lineWidth = 2;
      context.beginPath();
      context.arc(player.x, player.y, 13, 0, Math.PI * 2);
      context.fill();
      context.stroke();
      // Facing tick.
      context.strokeStyle = 'rgba(255,255,255,0.85)';
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(player.x, player.y);
      context.lineTo(player.x + player.faceX * 17, player.y + player.faceY * 17);
      context.stroke();
      // Number.
      text(String(player.num), player.x, player.y + 4, 11, '#ffffff', 'center', '700');
    }
    // Stamina bar under the controlled player.
    if (player.controlled) {
      const w = 40;
      const frac = player.stamina / 100;
      context.fillStyle = 'rgba(0,0,0,0.55)';
      context.fillRect(player.x - w / 2, player.y + 20, w, 5);
      context.fillStyle = frac > 0.5 ? '#7ed957' : frac > 0.25 ? '#ffd166' : '#e5484d';
      context.fillRect(player.x - w / 2, player.y + 20, w * frac, 5);
    }
  }

  function drawBall(state) {
    const ball = state.ball;
    // Motion trail when the ball is flying.
    if (ball.owner === null) {
      const sp = Math.hypot(ball.vx, ball.vy);
      if (sp > 320) {
        for (let i = 0; i < ball.trail.length; i += 1) {
          const t = ball.trail[i];
          context.fillStyle = `rgba(248, 250, 248, ${0.22 - i * 0.04})`;
          context.beginPath();
          context.arc(t.x, t.y, BALL.radius - i * 1.2, 0, Math.PI * 2);
          context.fill();
        }
      }
    }
    // Shadow on the ground, shrinking as the ball rises.
    const lift = ball.z * 0.55;
    const shadowScale = Math.max(0.45, 1 - ball.z / 130);
    context.fillStyle = PALETTE.shadow;
    context.beginPath();
    context.ellipse(ball.x, ball.y, BALL.radius * shadowScale, BALL.radius * 0.55 * shadowScale, 0, 0, Math.PI * 2);
    context.fill();
    // The ball itself, drawn above its shadow when it rises.
    const by = ball.y - lift;
    if (A.ball) {
      context.save();
      context.beginPath();
      context.arc(ball.x, by, BALL_IMG_RADIUS, 0, Math.PI * 2);
      context.clip();
      context.drawImage(A.ball, ball.x - BALL_IMG_RADIUS, by - BALL_IMG_RADIUS, BALL_IMG_RADIUS * 2, BALL_IMG_RADIUS * 2);
      context.restore();
      context.strokeStyle = 'rgba(32, 36, 42, 0.6)';
      context.lineWidth = 1;
      context.beginPath();
      context.arc(ball.x, by, BALL_IMG_RADIUS, 0, Math.PI * 2);
      context.stroke();
    } else {
      context.fillStyle = PALETTE.ball;
      context.strokeStyle = PALETTE.ballPatch;
      context.lineWidth = 1.5;
      context.beginPath();
      context.arc(ball.x, by, BALL.radius, 0, Math.PI * 2);
      context.fill();
      context.stroke();
      context.fillStyle = PALETTE.ballPatch;
      context.beginPath();
      context.arc(ball.x - 2, by - 1, 2.4, 0, Math.PI * 2);
      context.fill();
      context.beginPath();
      context.arc(ball.x + 3.5, by + 3, 1.8, 0, Math.PI * 2);
      context.fill();
      context.beginPath();
      context.arc(ball.x + 2, by - 4.5, 1.6, 0, Math.PI * 2);
      context.fill();
    }
  }

  function drawConfetti(state) {
    for (const c of state.confetti) {
      context.fillStyle = c.colour;
      context.fillRect(c.x - c.size / 2, c.y - c.size / 2, c.size, c.size * 0.7);
    }
  }

  function clockText(state) {
    if (state.goldenGoal) {
      const s = Math.max(0, Math.ceil(state.ggClock));
      return `GG ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }
    const s = Math.max(0, Math.ceil(state.clock));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function drawScoreboard(state) {
    const x = 430;
    const y = 12;
    const w = 420;
    const h = 62;
    context.fillStyle = PALETTE.panel;
    roundRectPath(x, y, w, h, 12);
    context.fill();
    context.strokeStyle = PALETTE.panelEdge;
    context.lineWidth = 2;
    context.stroke();
    context.textBaseline = 'alphabetic';
    text('EMBER', x + 22, y + 30, 20, TEAMS.home.colour, 'left', '800');
    text('AZURE', x + w - 22, y + 30, 20, TEAMS.away.colour, 'right', '800');
    const score = `${state.score.home} — ${state.score.away}`;
    text(scoreLabel(score), 640, y + 31, 24, PALETTE.text, 'center', '800');
    const clock = clockText(state);
    text(clockLabel(clock), 640, y + 56, 16, state.goldenGoal ? PALETTE.gold : PALETTE.muted, 'center', '700');
  }

  function drawBanner(state) {
    if (state.phase === PHASE_GOAL) {
      // A gold flash over the pitch, then the GOAL! banner.
      const flash = Math.max(0, state.goalTimer - (2.6 - 0.45)) / 0.45;
      if (flash > 0) {
        context.fillStyle = `rgba(255, 209, 102, ${flash * 0.22})`;
        context.fillRect(0, 0, FIELD.width, FIELD.height);
      }
      const team = TEAMS[state.goalScorer];
      text('GOAL!', FIELD.width / 2, 330, 92, PALETTE.gold, 'center', '900');
      text(`${team.name} scores — ${state.score.home} : ${state.score.away}`, FIELD.width / 2, 378, 26, PALETTE.text, 'center', '700');
      return;
    }
    if (state.banner.timer > 0) {
      const alpha = Math.min(1, state.banner.timer);
      context.fillStyle = `rgba(10, 18, 13, ${0.82 * alpha})`;
      const w = 460;
      roundRectPath(FIELD.width / 2 - w / 2, 84, w, 40, 10);
      context.fill();
      text(state.banner.text, FIELD.width / 2, 112, 20, PALETTE.text, 'center', '700');
    } else if (state.kickoffBanner > 0) {
      context.fillStyle = `rgba(10, 18, 13, ${0.7 * Math.min(1, state.kickoffBanner)})`;
      const w = 300;
      roundRectPath(FIELD.width / 2 - w / 2, 84, w, 40, 10);
      context.fill();
      text('KICK OFF!', FIELD.width / 2, 112, 20, PALETTE.gold, 'center', '800');
    }
  }

  function drawPanel(title, lines, prompt) {
    const height = PANEL.top + lines.length * PANEL.line + PANEL.bottom;
    const x = (FIELD.width - PANEL.width) / 2;
    const y = (FIELD.height - height) / 2;
    context.fillStyle = PALETTE.panel;
    roundRectPath(x, y, PANEL.width, height, 16);
    context.fill();
    context.strokeStyle = PALETTE.panelEdge;
    context.lineWidth = 2;
    context.stroke();
    context.textBaseline = 'alphabetic';
    text(title, FIELD.width / 2, y + 82, 52, PALETTE.text, 'center', '900');
    for (let index = 0; index < lines.length; index += 1) {
      text(lines[index], FIELD.width / 2, y + PANEL.top + index * PANEL.line, 21, PALETTE.muted, 'center');
    }
    text(prompt, FIELD.width / 2, y + height - 38, 23, PALETTE.gold, 'center', '700');
  }

  function drawHint(muted) {
    text('Move WASD / arrows · Pass Space or click · Shoot X · Sprint Shift · Pause P · Mute M', FIELD.width / 2, FIELD.height - 14, 15, muted ? PALETTE.muted : 'rgba(169,184,172,0.75)', 'center');
  }

  /** Paint one frame: stands, pitch, players, ball, scoreboard, then the screen's panel. */
  function draw(state, screen, best) {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = PALETTE.backdrop;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    drawStands(state);
    drawPitch();
    drawGoals();
    for (const player of state.players.all) drawPlayer(player, state);
    drawBall(state);
    drawConfetti(state);
    drawScoreboard(state);
    if (screen === SCREEN_TITLE) {
      const lines = [
        'Ember FC vs Azure FC — a 2-minute match, 5-a-side.',
        'Move with WASD or arrows. Pass with Space or a click.',
        'Shoot with X. Sprint with Shift — watch your stamina.',
        `Best result: ${best}`,
      ];
      drawPanel('SUNSET STRIKERS', lines, 'Press Space or click to kick off');
      drawHint(true);
      return;
    }
    drawBanner(state);
    if (screen === SCREEN_PAUSED) {
      drawPanel('Paused', ['The match will wait for you.'], 'Press P to resume');
    } else if (screen === SCREEN_OVER) {
      const winner = state.winner;
      const result = winner ? `${TEAMS[winner].name} win ${state.score.home} — ${state.score.away}!` : `A draw, ${state.score.home} — ${state.score.away}.`;
      const lines = [result, `Best result: ${best}`, ''];
      drawPanel('FULL TIME', lines, 'Press Space or click to play again');
    } else {
      drawHint(false);
    }
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw };
}
