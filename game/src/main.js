// Boot and the one loop: input is read every frame, the world advances in
// fixed 1/60 s steps (several in a slow frame, none in a fast one), and the
// renderer paints what is there. The game moves between four screens: title,
// play, paused and full time.
//
// ?seed=N fixes the match. ?shot=start|play|goal|end (with &seed=N) stages
// that scene instead of running the loop, paints it twice and sets
// window.__shotReady for a screenshot. Artwork is loaded before either path
// runs, so screenshots always show the photographed pitch, kits and ball.
import { BEST_KEY, EVENTS, STEP } from './config.js';
import { createRandom } from './random.js';
import { createWorld, PHASE_FULLTIME, PHASE_GOAL } from './world.js';
import { ACTION_CONFIRM, ACTION_MUTE, ACTION_PAUSE, createInput } from './input.js';
import { createSound } from './sound.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { stageShot } from './shots.js';
import { loadAssets } from './assets.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const sound = createSound();

function readBest() {
  try {
    return window.localStorage.getItem(BEST_KEY) ?? 'No match yet';
  } catch {
    return 'No match yet';
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, value);
  } catch {
    // Storage can be off (private windows): the best lasts this visit only.
  }
}

function resultLine(state) {
  if (!state.winner) return `Drew ${state.score.home} — ${state.score.away}`;
  return `${state.winner === 'home' ? 'Ember FC' : 'Azure FC'} won ${state.score.home} — ${state.score.away}`;
}

function runShot(name, renderer) {
  const scene = stageShot(name, world);
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen, scene.best);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame(renderer) {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();

  // Screen readers (and anyone watching the page's text) hear the screen changes and the goals.
  function announce(message) {
    status.textContent = message;
  }

  function startGame() {
    sound.unlock();
    sound.click();
    sound.startMusic();
    world.reset('home');
    accumulator = 0;
    screen = SCREEN_PLAY;
    announce('Kick off. Ember FC against Azure FC.');
  }

  function endGame() {
    sound.stopMusic();
    screen = SCREEN_OVER;
    const line = resultLine(world.state);
    if (world.state.winner === 'home') {
      best = line;
      saveBest(best);
    }
    announce(`Full time. ${line}.`);
  }

  function handleEvents(events) {
    if (events & EVENTS.GOAL) {
      sound.cheer();
      announce(`Goal! ${world.state.score.home} — ${world.state.score.away}.`);
    } else if (events & EVENTS.SAVE) {
      sound.save();
      announce('Saved by the goalkeeper!');
    } else if (events & EVENTS.WHISTLE) {
      sound.whistle(world.state.phase === PHASE_FULLTIME ? 2 : 1);
    } else if (events & EVENTS.SHOT) {
      sound.shoot();
    } else if (events & EVENTS.PASS) {
      sound.pass();
    } else if (events & EVENTS.TACKLE) {
      sound.tackle();
    }
  }

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_MUTE) {
      const muted = sound.toggleMute();
      announce(muted ? 'Sound off.' : 'Sound on.');
    }
    if (actions & ACTION_CONFIRM) {
      sound.unlock();
      if (screen === SCREEN_TITLE || screen === SCREEN_OVER) startGame();
      else if (screen === SCREEN_PAUSED) {
        screen = SCREEN_PLAY;
        announce('Playing.');
      }
    }
    if (actions & ACTION_PAUSE) {
      if (screen === SCREEN_PLAY) {
        screen = SCREEN_PAUSED;
        announce('Paused.');
      } else if (screen === SCREEN_PAUSED) {
        screen = SCREEN_PLAY;
        announce('Playing.');
      }
    }
  }

  function step() {
    if (screen === SCREEN_TITLE) return;
    const events = world.step(STEP, input);
    handleEvents(events);
    if (world.state.phase === PHASE_FULLTIME && screen === SCREEN_PLAY) endGame();
    if (world.state.phase === PHASE_GOAL && screen === SCREEN_PLAY) {
      // The goal banner is drawn by the renderer; nothing else to do.
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_PLAY) {
      while (accumulator >= STEP && screen === SCREEN_PLAY) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    renderer.draw(world.state, screen, best);
  }

  // Leaving the tab pauses a running game rather than letting the clock run unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce('Sunset Strikers. Press Space or click to kick off.');
  requestAnimationFrame(frame);
}

// Artwork first (each image has a 4 s timeout, so this never hangs long),
// then either stage the screenshot scene or start the game loop.
loadAssets().then((assets) => {
  const renderer = createRenderer(canvas, assets);
  if (shot) runShot(shot, renderer);
  else runGame(renderer);
});
