// Gamepad / controller support built on the browser Gamepad API.
//
// The game never starts its own animation loop, so the SceneManager polls the
// connected controller once per frame before the active scene updates. Scenes
// read the shared snapshot for racing input or call updatePadMenu() to move a
// visible focus ring through the current screen's DOM controls.
//
// Standard mapping (Xbox / DualSense / Switch Pro style):
//   Left stick + D-pad left/right   steer
//   LT / RT (or D-pad down/up)      brake / accelerate
//   A                                boost, menu confirm
//   B                                drift, menu back
//   Y / Start                        pause (and resume while paused)
//   D-pad / left stick               menu navigation

const BUTTON = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  BACK: 8,
  START: 9,
  UP: 12,
  DOWN: 13,
  LEFT: 14,
  RIGHT: 15
};

const MENU_REPEAT_DELAY = 0.42;
const MENU_REPEAT_RATE = 0.14;
const FOCUSABLE_SELECTOR = [
  'button',
  '[role="button"]',
  'a[href]',
  'select',
  'input:not([type="hidden"])',
  'textarea',
  '[tabindex]:not([tabindex="-1"])'
].join(', ');

const snapshot = {
  connected: false,
  name: '',
  index: -1,
  steer: 0,
  throttle: 0,
  brake: 0,
  boost: false,
  drift: false,
  pausePressed: false,
  confirmPressed: false,
  backPressed: false,
  menuUp: false,
  menuDown: false,
  menuLeft: false,
  menuRight: false
};

let initialized = false;
let connected = false;
let activeIndex = -1;
let activeName = '';
let previousButtons = [];
let repeatDir = null;
let repeatTimer = 0;
let padCurrent = null;
let padVisualActive = false;
const statusListeners = new Set();

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function padList() {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return [];
  try {
    return navigator.getGamepads() || [];
  } catch {
    return [];
  }
}

function pickGamepad() {
  for (const pad of padList()) {
    if (pad && (pad.connected === true || (pad.connected === undefined && pad.buttons))) return pad;
  }
  return null;
}

function buttonValue(pad, index) {
  const button = pad && pad.buttons ? pad.buttons[index] : null;
  if (!button) return 0;
  const analog = typeof button.value === 'number' ? button.value : 0;
  return clamp(Math.max(button.pressed ? 1 : 0, analog), 0, 1);
}

function readButtons(pad) {
  const list = [];
  const count = pad && pad.buttons ? pad.buttons.length : 0;
  for (let i = 0; i < Math.max(count, 16); i++) {
    list[i] = buttonValue(pad, i) > 0.5;
  }
  return list;
}

function axisValue(pad, index) {
  if (!pad || !pad.axes || pad.axes.length <= index) return 0;
  const value = Number(pad.axes[index]);
  return Number.isFinite(value) ? value : 0;
}

function deadzone(value, threshold) {
  const magnitude = Math.abs(value);
  if (magnitude <= threshold) return 0;
  return Math.sign(value) * Math.min(1, (magnitude - threshold) / (1 - threshold));
}

function resetMenuRepeat() {
  repeatDir = null;
  repeatTimer = 0;
}

function clearPadFocus() {
  if (padCurrent) {
    try {
      padCurrent.classList.remove('cs-pad-focused');
    } catch {
      // Element may already be detached.
    }
  }
  padCurrent = null;
}

export function resetPadMenuFocus() {
  padVisualActive = false;
  clearPadFocus();
}

function emitStatus() {
  const status = getGamepadStatus();
  for (const callback of Array.from(statusListeners)) {
    try {
      callback(status);
    } catch {
      // Status listeners must never break input polling.
    }
  }
}

function refreshConnection() {
  const pad = pickGamepad();
  const nextConnected = !!pad;
  const nextIndex = pad ? pad.index : -1;
  const nextName = pad ? String(pad.id || 'Gamepad') : '';
  const changed = nextConnected !== connected || (nextConnected && nextIndex !== activeIndex);
  connected = nextConnected;
  activeIndex = nextIndex;
  activeName = nextName;
  if (!connected) {
    snapshot.connected = false;
    snapshot.name = '';
    snapshot.index = -1;
    snapshot.steer = 0;
    snapshot.throttle = 0;
    snapshot.brake = 0;
    snapshot.boost = false;
    snapshot.drift = false;
    snapshot.pausePressed = false;
    snapshot.confirmPressed = false;
    snapshot.backPressed = false;
    snapshot.menuUp = false;
    snapshot.menuDown = false;
    snapshot.menuLeft = false;
    snapshot.menuRight = false;
    previousButtons = [];
    resetMenuRepeat();
    padVisualActive = false;
    clearPadFocus();
  } else if (changed) {
    // Do not turn a button that was held while connecting into a fresh click.
    previousButtons = readButtons(pad);
    resetMenuRepeat();
    padVisualActive = false;
    clearPadFocus();
  }
  if (changed) emitStatus();
}

export function initGamepad() {
  if (initialized) return;
  initialized = true;
  if (typeof window !== 'undefined') {
    window.addEventListener('gamepadconnected', refreshConnection);
    window.addEventListener('gamepaddisconnected', refreshConnection);
    window.addEventListener('pointerdown', () => {
      padVisualActive = false;
      clearPadFocus();
    }, true);
    window.addEventListener('keydown', () => {
      padVisualActive = false;
      clearPadFocus();
    }, true);
  }
  refreshConnection();
}

function ensureInitialized() {
  if (!initialized) initGamepad();
}

/// Advances the connected-controller snapshot. Called once per frame by the
/// SceneManager before the active scene updates.
export function pollGamepad(dt = 0) {
  ensureInitialized();
  const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
  const pad = pickGamepad();

  snapshot.pausePressed = false;
  snapshot.confirmPressed = false;
  snapshot.backPressed = false;
  snapshot.menuUp = false;
  snapshot.menuDown = false;
  snapshot.menuLeft = false;
  snapshot.menuRight = false;

  if (!pad) {
    if (connected) refreshConnection();
    snapshot.connected = false;
    snapshot.name = '';
    snapshot.index = -1;
    snapshot.steer = 0;
    snapshot.throttle = 0;
    snapshot.brake = 0;
    snapshot.boost = false;
    snapshot.drift = false;
    return snapshot;
  }

  if (!connected || pad.index !== activeIndex) {
    refreshConnection();
    snapshot.connected = true;
    snapshot.name = activeName;
    snapshot.index = activeIndex;
    snapshot.steer = 0;
    snapshot.throttle = 0;
    snapshot.brake = 0;
    snapshot.boost = false;
    snapshot.drift = false;
    return snapshot;
  }

  const buttons = readButtons(pad);
  const pressed = (index) => !!buttons[index];
  const justPressed = (index) => pressed(index) && !previousButtons[index];

  const stickX = deadzone(axisValue(pad, 0), 0.18);
  const steer = stickX + (pressed(BUTTON.RIGHT) ? 1 : 0) - (pressed(BUTTON.LEFT) ? 1 : 0);
  snapshot.connected = true;
  snapshot.name = activeName;
  snapshot.index = activeIndex;
  snapshot.steer = clamp(steer, -1, 1);
  snapshot.throttle = Math.max(buttonValue(pad, BUTTON.RT), pressed(BUTTON.UP) ? 1 : 0);
  snapshot.brake = Math.max(buttonValue(pad, BUTTON.LT), pressed(BUTTON.DOWN) ? 1 : 0);
  snapshot.boost = pressed(BUTTON.A);
  snapshot.drift = pressed(BUTTON.B);
  snapshot.pausePressed = justPressed(BUTTON.Y) || justPressed(BUTTON.START);
  snapshot.confirmPressed = justPressed(BUTTON.A);
  snapshot.backPressed = justPressed(BUTTON.B);

  let dir = null;
  const up = pressed(BUTTON.UP);
  const down = pressed(BUTTON.DOWN);
  const left = pressed(BUTTON.LEFT);
  const right = pressed(BUTTON.RIGHT);
  if (left && !right) dir = 'left';
  else if (right && !left) dir = 'right';
  else if (up && !down) dir = 'up';
  else if (down && !up) dir = 'down';
  if (!dir) {
    const ax = axisValue(pad, 0);
    const ay = axisValue(pad, 1);
    if (Math.abs(ax) > 0.55 || Math.abs(ay) > 0.55) {
      if (Math.abs(ax) >= Math.abs(ay)) dir = ax > 0 ? 'right' : 'left';
      else dir = ay > 0 ? 'down' : 'up';
    }
  }

  if (dir) {
    let fire = false;
    if (repeatDir !== dir) {
      repeatDir = dir;
      repeatTimer = MENU_REPEAT_DELAY;
      fire = true;
    } else {
      repeatTimer -= step;
      if (repeatTimer <= 0) {
        repeatTimer = MENU_REPEAT_RATE;
        fire = true;
      }
    }
    if (fire) {
      if (dir === 'up') snapshot.menuUp = true;
      else if (dir === 'down') snapshot.menuDown = true;
      else if (dir === 'left') snapshot.menuLeft = true;
      else snapshot.menuRight = true;
    }
  } else {
    resetMenuRepeat();
  }

  if (snapshot.menuUp || snapshot.menuDown || snapshot.menuLeft || snapshot.menuRight
    || snapshot.confirmPressed || snapshot.backPressed) {
    padVisualActive = true;
  }

  previousButtons = buttons;
  return snapshot;
}

export function getGamepadSnapshot() {
  ensureInitialized();
  return snapshot;
}

export function getGamepadStatus() {
  return { connected, name: activeName, index: activeIndex };
}

export function isGamepadConnected() {
  return connected;
}

export function onGamepadStatusChange(callback) {
  if (typeof callback !== 'function') return () => {};
  statusListeners.add(callback);
  return () => statusListeners.delete(callback);
}

// ------------------------------------------------------------ menu navigation

function collectFocusable(scope) {
  if (!scope) return [];
  const list = [];
  for (const el of scope.querySelectorAll(FOCUSABLE_SELECTOR)) {
    if (el.disabled) continue;
    if (el.getAttribute('aria-disabled') === 'true') continue;
    if (el.hidden) continue;
    if (el.closest('[hidden]')) continue;
    if (el.closest('[inert]')) continue;
    const rects = el.getClientRects();
    if (!rects.length) continue;
    let visible = false;
    for (const rect of rects) {
      if (rect.width > 1 && rect.height > 1) {
        visible = true;
        break;
      }
    }
    if (visible) list.push(el);
  }
  return list;
}

function looksLikeBack(el) {
  if (!el) return false;
  const action = el.dataset ? el.dataset.action : '';
  if (action === 'back' || action === 'abandon') return true;
  const label = `${el.getAttribute('aria-label') || ''} ${el.className || ''}`;
  return /\bback\b/i.test(label);
}

function pickInitialFocus(candidates, preferred) {
  if (document.activeElement && candidates.includes(document.activeElement)) {
    return document.activeElement;
  }
  if (preferred) {
    if (typeof preferred === 'string') {
      const match = candidates.find((el) => {
        try { return el.matches(preferred); } catch { return false; }
      });
      if (match) return match;
    } else if (preferred instanceof Element && candidates.includes(preferred)) {
      return preferred;
    }
  }
  const preferredClasses = candidates.find((el) => {
    try {
      return el.matches('.cs-primary-btn, .cs-garage-select, .cs-setting-option.is-selected, .cs-card-slot.is-selected');
    } catch {
      return false;
    }
  });
  if (preferredClasses) return preferredClasses;
  const nonBack = candidates.find((el) => !looksLikeBack(el));
  return nonBack || candidates[0] || null;
}

function focusElement(el) {
  if (!el) return;
  if (padCurrent && padCurrent !== el) padCurrent.classList.remove('cs-pad-focused');
  padCurrent = el;
  if (padVisualActive) el.classList.add('cs-pad-focused');
  else el.classList.remove('cs-pad-focused');
  if (document.activeElement !== el) {
    try {
      el.focus({ preventScroll: true });
    } catch {
      // Focusing is an enhancement; navigation still works without it.
    }
  }
  try {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  } catch {
    // Scrolling into view is best-effort.
  }
}

function findSpatialTarget(fromEl, candidates, dx, dy) {
  const from = fromEl.getBoundingClientRect();
  const fx = from.left + from.width / 2;
  const fy = from.top + from.height / 2;
  let best = null;
  let bestScore = Infinity;
  for (const el of candidates) {
    if (el === fromEl) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) continue;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const ddx = cx - fx;
    const ddy = cy - fy;
    if (dx > 0 && ddx <= 4) continue;
    if (dx < 0 && ddx >= -4) continue;
    if (dy > 0 && ddy <= 4) continue;
    if (dy < 0 && ddy >= -4) continue;
    const primary = dx !== 0 ? Math.abs(ddx) : Math.abs(ddy);
    const secondary = dx !== 0 ? Math.abs(ddy) : Math.abs(ddx);
    const score = primary + secondary * 3 + (secondary > primary * 2 ? primary : 0);
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

function cycleSelect(select, direction) {
  const options = Array.from(select.options || []);
  if (options.length <= 1) return;
  const index = select.selectedIndex;
  const next = (index + direction + options.length) % options.length;
  if (next === index) return;
  select.selectedIndex = next;
  select.dispatchEvent(new Event('input', { bubbles: true }));
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

/// Drives focus navigation inside the current menu scope using the latest
/// controller snapshot. Scenes call this every frame while a menu is active.
/// `options.preferred` chooses the initial focus selector/element;
/// `options.onConfirm(el)` can override A (return true to consume);
/// `options.onBack()` handles B.
export function updatePadMenu(scope, options = {}) {
  ensureInitialized();
  if (!snapshot.connected || !scope) {
    if (!snapshot.connected && padCurrent) clearPadFocus();
    return;
  }
  const candidates = collectFocusable(scope);
  if (candidates.length === 0) {
    if (padCurrent) clearPadFocus();
    return;
  }

  if (!padCurrent || !candidates.includes(padCurrent)) {
    const initial = pickInitialFocus(candidates, options.preferred);
    focusElement(initial);
  }
  const current = padCurrent;
  if (!current) return;
  if (padVisualActive && !current.classList.contains('cs-pad-focused')) {
    current.classList.add('cs-pad-focused');
  }

  if (snapshot.menuLeft || snapshot.menuRight) {
    if (current.tagName === 'SELECT') {
      cycleSelect(current, snapshot.menuRight ? 1 : -1);
    } else {
      const next = findSpatialTarget(current, candidates, snapshot.menuRight ? 1 : -1, 0);
      if (next) focusElement(next);
    }
  } else if (snapshot.menuUp || snapshot.menuDown) {
    const next = findSpatialTarget(current, candidates, 0, snapshot.menuDown ? 1 : -1);
    if (next) focusElement(next);
  }

  if (snapshot.confirmPressed) {
    const active = padCurrent;
    let handled = false;
    if (typeof options.onConfirm === 'function') {
      handled = options.onConfirm(active) === true;
    }
    if (!handled) {
      if (active.tagName === 'SELECT') {
        cycleSelect(active, 1);
      } else if (typeof active.click === 'function') {
        active.click();
      }
    }
  }

  if (snapshot.backPressed && typeof options.onBack === 'function') {
    options.onBack();
  }
}
