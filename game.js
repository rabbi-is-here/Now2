// Load external config objects with safe fallbacks
const VALUES = window.GAME_VALUES || {
  moveSpeed: 13, slideSpeed: 24, slideDuration: 0.55, jumpVelocity: 11.5,
  gravity: 28, grappleSpeed: 36, grappleMaxRange: 45, teleportDistance: 13,
  teleportCooldown: 4.0, lookSensitivity: 1.0, scopeSensitivity: 0.5,
  bulletColor: 0x111111,
  tracerDurationMs: 90,
  weapons: [
    { name: 'RIFLE',   dmg: 22, pellets: 1, rate: 110,  mag: 30, ammo: 30, reload: 1100, range: 120, auto: true,  spread: 0.015 },
    { name: 'SHOTGUN', dmg: 18, pellets: 6, rate: 620,  mag: 8,  ammo: 8,  reload: 1300, range: 35,  auto: false, spread: 0.085 },
    { name: 'SNIPER',  dmg: 95, pellets: 1, rate: 1050, mag: 5,  ammo: 5,  reload: 1600, range: 200, auto: false, spread: 0.002 },
    { name: 'KATANA',  dmg: 65, pellets: 1, rate: 360,  mag: 99, ammo: 99, reload: 0,    range: 6.5, auto: false, spread: 0 }
  ]
};

const SOUND_CFG = window.GAME_SOUNDS || { useCustom: true, volume: 0.5, files: {} };
const BUTTON_UI = window.BUTTON_UI_CONFIG || {};

// Apply Button UI from button-ui.js
function applyButtonUI() {
  Object.entries(BUTTON_UI).forEach(([id, cfg]) => {
    const el = document.getElementById(id);
    if (!el || !cfg) return;
    if (cfg.width) el.style.width = cfg.width;
    if (cfg.height) el.style.height = cfg.height;
    if (cfg.radius) el.style.borderRadius = cfg.radius;
    if (cfg.bg) el.style.background = cfg.bg;
    if (cfg.color) el.style.color = cfg.color;
    if (cfg.fontSize) el.style.fontSize = cfg.fontSize;
    if (cfg.label) {
      const labelSpan = el.querySelector('.btn-label');
      if (labelSpan) labelSpan.textContent = cfg.label;
      else if (id !== 'btn-teleport') el.textContent = cfg.label;
    }
  });
}
applyButtonUI();

// Sound Player (uses sounds.js first, falls back to synth)
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
let useCustomSounds = SOUND_CFG.useCustom !== false;

function playSynth(freq, type, dur, vol = 0.08) {
  if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(vol, audioCtx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
  o.connect(g);
  g.connect(audioCtx.destination);
  o.start();
  o.stop(audioCtx.currentTime + dur);
}

function playSound(key, fbFreq, fbType, fbDur, fbVol = 0.08) {
  const url = SOUND_CFG.files && SOUND_CFG.files[key];
  if (useCustomSounds && url) {
    const audio = new Audio(url);
    audio.volume = Math.max(0, Math.min(1, SOUND_CFG.volume ?? 0.5));
    audio.play().catch(() => playSynth(fbFreq, fbType, fbDur, fbVol));
    return;
  }
  playSynth(fbFreq, fbType, fbDur, fbVol);
}

// Three.js Setup & Arena
const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf4f4f0);
scene.fog = new THREE.Fog(0xf4f4f0, 45, 130);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 200);
scene.add(camera);

const matWall = new THREE.MeshBasicMaterial({ color: 0xefefef });
const matRed = new THREE.MeshBasicMaterial({ color: 0xe63946 });
const matEdge = new THREE.LineBasicMaterial({ color: 0x111111 });

const colliders = [];
const worldMeshes = [];

function addBlock(x, y, z, w, h, d, isRed = false) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(geo, isRed ? matRed : matWall);
  mesh.position.set(x, y, z);
  mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), matEdge));
  scene.add(mesh);

  const box = {
    minX: x - w / 2,
    maxX: x + w / 2,
    minY: y - h / 2,
    maxY: y + h / 2,
    minZ: z - d / 2,
    maxZ: z + d / 2
  };
  colliders.push(box);
  worldMeshes.push(mesh);
  return mesh;
}

const floor = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), new THREE.MeshBasicMaterial({ color: 0xffffff }));
floor.rotation.x = -Math.PI / 2;
scene.add(floor);
scene.add(new THREE.GridHelper(140, 28, 0x222222, 0xcccccc));

// Multi-level Arena Blocks
addBlock(0, 6, -24, 16, 12, 6);
addBlock(-28, 9, -20, 10, 18, 10);
addBlock(28, 9, -20, 10, 18, 10);
addBlock(-22, 3, 18, 12, 6, 4);
addBlock(22, 3, 18, 12, 6, 4);
addBlock(0, 2.2, 8, 8, 0.8, 1.5, true);
addBlock(0, 5, -65, 130, 10, 2);
addBlock(0, 5, 65, 130, 10, 2);
addBlock(-65, 5, 0, 2, 10, 130);
addBlock(65, 5, 0, 2, 10, 130);

// ============================================================================
// COLLISION HELPERS (3D Box / AABB Check for Player)
// ============================================================================
const PLAYER_RADIUS = 0.65;

function getPlayerFeetY(pos, eyeHeight) {
  return pos.y - eyeHeight;
}

function collidesAt(pos, eyeHeight) {
  const feetY = getPlayerFeetY(pos, eyeHeight);
  const headY = pos.y + 0.2;

  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    const overlapX = (pos.x + PLAYER_RADIUS > b.minX) && (pos.x - PLAYER_RADIUS < b.maxX);
    const overlapZ = (pos.z + PLAYER_RADIUS > b.minZ) && (pos.z - PLAYER_RADIUS < b.maxZ);
    const overlapY = (headY > b.minY) && (feetY < b.maxY);

    if (overlapX && overlapY && overlapZ) {
      return b;
    }
  }
  return null;
}

function moveWithCollision(pos, deltaVec, eyeHeight) {
  // Move X
  const prevX = pos.x;
  pos.x += deltaVec.x;
  if (collidesAt(pos, eyeHeight)) {
    pos.x = prevX;
  }

  // Move Z
  const prevZ = pos.z;
  pos.z += deltaVec.z;
  if (collidesAt(pos, eyeHeight)) {
    pos.z = prevZ;
  }

  // Move Y (Vertical with floor/top landing)
  const prevY = pos.y;
  pos.y += deltaVec.y;
  const hitY = collidesAt(pos, eyeHeight);
  if (hitY) {
    if (deltaVec.y < 0) {
      // Landing on top of a block
      pos.y = hitY.maxY + eyeHeight;
      player.vel.y = 0;
      player.grounded = true;
    } else if (deltaVec.y > 0) {
      // Hitting ceiling/underside of a block
      pos.y = prevY;
      player.vel.y = 0;
    }
  }
}

function stepTeleportWithCollision(dir, distance, eyeHeight) {
  const steps = Math.max(1, Math.ceil(distance / 0.5));
  const stepDist = distance / steps;
  for (let i = 0; i < steps; i++) {
    const nextX = player.pos.x + dir.x * stepDist;
    const nextZ = player.pos.z + dir.z * stepDist;
    const testPos = new THREE.Vector3(nextX, player.pos.y, nextZ);
    if (collidesAt(testPos, eyeHeight)) {
      break; // Stop right before solid obstacle/wall
    }
    player.pos.x = nextX;
    player.pos.z = nextZ;
  }
}

// ============================================================================
// VISIBLE BULLET TRACER SYSTEM
// ============================================================================
const activeTracers = [];
const tracerMat = new THREE.LineBasicMaterial({ color: VALUES.bulletColor || 0x111111 });
const shotgunTracerMat = new THREE.LineBasicMaterial({ color: 0xe63946 });

function spawnBulletTracer(startPt, endPt, isShotgun = false) {
  const geo = new THREE.BufferGeometry().setFromPoints([startPt.clone(), endPt.clone()]);
  const line = new THREE.Line(geo, isShotgun ? shotgunTracerMat : tracerMat);
  scene.add(line);
  activeTracers.push({
    line,
    geo,
    expireAt: performance.now() + (VALUES.tracerDurationMs || 95)
  });
}

function updateTracers(now) {
  for (let i = activeTracers.length - 1; i >= 0; i--) {
    const item = activeTracers[i];
    if (now >= item.expireAt) {
      scene.remove(item.line);
      item.geo.dispose();
      activeTracers.splice(i, 1);
    }
  }
}

// Player & Enemies
const player = {
  pos: new THREE.Vector3(0, 2.2, 32),
  vel: new THREE.Vector3(),
  yaw: 0, pitch: 0, hp: 100, height: 2.2, grounded: true,
  weapon: 0, lastShot: 0, reloading: false, scoped: false,
  sliding: false, slideTimer: 0, grapplePoint: null, tpCooldown: 0, combo: 1
};

const tetherGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
const tetherLine = new THREE.Line(tetherGeo, new THREE.LineBasicMaterial({ color: 0x111111 }));
tetherLine.visible = false;
scene.add(tetherLine);

const enemies = [];
function createCharacterMesh(color = 0xe63946) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.6, 0.6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  body.position.y = 1.0;
  body.add(new THREE.LineSegments(new THREE.EdgesGeometry(body.geometry), matEdge));
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.65, 0.65), new THREE.MeshBasicMaterial({ color }));
  head.position.y = 2.15;
  head.add(new THREE.LineSegments(new THREE.EdgesGeometry(head.geometry), matEdge));
  g.add(body, head);
  g.userData = { body, head };
  scene.add(g);
  return g;
}

function spawnInkSplatter(pos) {
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), matRed);
  decal.rotation.x = -Math.PI / 2;
  decal.position.set(pos.x, 0.04, pos.z);
  scene.add(decal);
  setTimeout(() => scene.remove(decal), 5000);
}

function spawnBots() {
  for (let i = 0; i < 3; i++) {
    const mesh = createCharacterMesh();
    const bot = { id: 'bot_' + i, isBot: true, mesh, pos: new THREE.Vector3((i - 1) * 18, 0, -10 - i * 8), hp: 100 };
    mesh.position.copy(bot.pos);
    enemies.push(bot);
  }
}

// Touch Controls & Sensitivity (Multi-touch safe)
let hudEditMode = false;
let joyActive = false, joyId = null, joyStart = { x: 0, y: 0 }, joyVec = { x: 0, y: 0 };
const joyZone = document.getElementById('joystick-zone');
const joyBase = document.getElementById('joystick-base');
const joyStick = document.getElementById('joystick-stick');

function findTouchById(touchList, id) {
  for (let i = 0; i < touchList.length; i++) {
    if (touchList[i].identifier === id) return touchList[i];
  }
  return null;
}

function resetJoystick() {
  joyActive = false;
  joyId = null;
  joyVec = { x: 0, y: 0 };
  joyBase.style.display = 'none';
  joyStick.style.transform = 'translate(-50%, -50%)';
}

joyZone.addEventListener('touchstart', e => {
  if (hudEditMode || joyActive) return;
  e.preventDefault();
  const t = e.changedTouches[0];
  if (!t) return;
  joyActive = true;
  joyId = t.identifier;
  joyStart = { x: t.clientX, y: t.clientY };
  joyBase.style.display = 'block';
  joyBase.style.left = t.clientX + 'px';
  joyBase.style.top = t.clientY + 'px';
  joyStick.style.transform = 'translate(-50%, -50%)';
}, { passive: false });

function updateJoystickFromTouches(e) {
  if (hudEditMode || !joyActive || joyId === null) return;
  const activeTouch = findTouchById(e.touches, joyId) || findTouchById(e.changedTouches, joyId);
  if (!activeTouch) return;
  const maxRadius = 38;
  const dx = activeTouch.clientX - joyStart.x;
  const dy = activeTouch.clientY - joyStart.y;
  const dist = Math.min(Math.hypot(dx, dy), maxRadius);
  const angle = Math.atan2(dy, dx);
  joyVec.x = (Math.cos(angle) * dist) / maxRadius;
  joyVec.y = (Math.sin(angle) * dist) / maxRadius;
  joyStick.style.transform = `translate(calc(-50% + ${joyVec.x * 30}px), calc(-50% + ${joyVec.y * 30}px))`;
}

joyZone.addEventListener('touchmove', e => {
  if (!joyActive) return;
  e.preventDefault();
  updateJoystickFromTouches(e);
}, { passive: false });

function handleJoystickEnd(e) {
  if (!joyActive || joyId === null) return;
  if (findTouchById(e.changedTouches, joyId) && !findTouchById(e.touches, joyId)) {
    resetJoystick();
  }
}
joyZone.addEventListener('touchend', handleJoystickEnd);
joyZone.addEventListener('touchcancel', handleJoystickEnd);
window.addEventListener('touchmove', updateJoystickFromTouches, { passive: false });
window.addEventListener('touchend', handleJoystickEnd);
window.addEventListener('touchcancel', handleJoystickEnd);

let lookId = null, lastLook = { x: 0, y: 0 };
const lookZone = document.getElementById('look-zone');

lookZone.addEventListener('touchstart', e => {
  if (hudEditMode || lookId !== null) return;
  for (let i = 0; i < e.changedTouches.length; i++) {
    const t = e.changedTouches[i];
    if (t.identifier !== joyId) {
      lookId = t.identifier;
      lastLook = { x: t.clientX, y: t.clientY };
      break;
    }
  }
}, { passive: false });

lookZone.addEventListener('touchmove', e => {
  if (hudEditMode || lookId === null) return;
  const t = findTouchById(e.touches, lookId) || findTouchById(e.changedTouches, lookId);
  if (!t) return;
  e.preventDefault();
  const baseSens = player.scoped ? VALUES.scopeSensitivity : VALUES.lookSensitivity;
  const sens = 0.0052 * baseSens;
  player.yaw -= (t.clientX - lastLook.x) * sens;
  player.pitch = Math.max(-1.4, Math.min(1.4, player.pitch - (t.clientY - lastLook.y) * sens));
  lastLook = { x: t.clientX, y: t.clientY };
}, { passive: false });

function endLook(e) {
  if (lookId === null) return;
  if (findTouchById(e.changedTouches, lookId) && !findTouchById(e.touches, lookId)) {
    lookId = null;
  }
}
lookZone.addEventListener('touchend', endLook);
lookZone.addEventListener('touchcancel', endLook);

// Custom HUD Drag & Save
const HUD_STORAGE_KEY = 'fragbyte_custom_hud_v1';
function saveHudLayout() {
  const layout = {};
  document.querySelectorAll('.hud-movable').forEach(el => {
    layout[el.id] = { left: el.style.left, top: el.style.top };
  });
  localStorage.setItem(HUD_STORAGE_KEY, JSON.stringify(layout));
}
function loadHudLayout() {
  try {
    const layout = JSON.parse(localStorage.getItem(HUD_STORAGE_KEY) || '{}');
    Object.entries(layout).forEach(([id, pos]) => {
      const el = document.getElementById(id);
      if (el && pos.left && pos.top) {
        el.style.left = pos.left; el.style.top = pos.top;
        el.style.right = 'auto'; el.style.bottom = 'auto';
      }
    });
  } catch (_) {}
}
function resetHudLayout() {
  localStorage.removeItem(HUD_STORAGE_KEY);
  document.querySelectorAll('.hud-movable').forEach(el => {
    el.style.left = ''; el.style.top = ''; el.style.right = ''; el.style.bottom = '';
  });
}

document.querySelectorAll('.hud-movable').forEach(btn => {
  let dragId = null;
  btn.addEventListener('touchstart', e => {
    if (!hudEditMode) return;
    e.stopPropagation();
    const t = e.changedTouches[0]; dragId = t.identifier;
    const r = btn.getBoundingClientRect();
    btn.style.right = 'auto'; btn.style.bottom = 'auto';
    btn.style.left = (t.clientX - r.width / 2) + 'px';
    btn.style.top = (t.clientY - r.height / 2) + 'px';
  }, { passive: false });

  btn.addEventListener('touchmove', e => {
    if (!hudEditMode || dragId === null) return;
    e.preventDefault(); e.stopPropagation();
    const t = findTouchById(e.touches, dragId) || findTouchById(e.changedTouches, dragId);
    if (t) {
      const r = btn.getBoundingClientRect();
      btn.style.left = Math.max(8, Math.min(window.innerWidth - r.width - 8, t.clientX - r.width / 2)) + 'px';
      btn.style.top = Math.max(8, Math.min(window.innerHeight - r.height - 8, t.clientY - r.height / 2)) + 'px';
    }
  }, { passive: false });

  btn.addEventListener('touchend', e => {
    if (dragId !== null && findTouchById(e.changedTouches, dragId)) {
      dragId = null;
      saveHudLayout();
    }
  });
});

document.getElementById('btn-hud-edit').addEventListener('click', e => {
  e.stopPropagation();
  hudEditMode = !hudEditMode;
  document.body.classList.toggle('hud-editing', hudEditMode);
  document.getElementById('hud-edit-bar').classList.toggle('hidden', !hudEditMode);
});
document.getElementById('btn-hud-reset').addEventListener('click', e => { e.stopPropagation(); resetHudLayout(); });
document.getElementById('btn-hud-done').addEventListener('click', e => {
  e.stopPropagation();
  hudEditMode = false;
  document.body.classList.remove('hud-editing');
  document.getElementById('hud-edit-bar').classList.add('hidden');
  saveHudLayout();
});

// Settings Modal
const settingsModal = document.getElementById('settings-modal');
document.getElementById('btn-open-settings').addEventListener('click', e => { e.stopPropagation(); settingsModal.classList.remove('hidden'); });
document.getElementById('btn-open-settings-menu').addEventListener('click', () => settingsModal.classList.remove('hidden'));
document.getElementById('btn-close-settings').addEventListener('click', () => settingsModal.classList.add('hidden'));

const sensSlider = document.getElementById('sens-slider');
const scopeSensSlider = document.getElementById('scope-sens-slider');
sensSlider.value = VALUES.lookSensitivity;
scopeSensSlider.value = VALUES.scopeSensitivity;
document.getElementById('sens-val').textContent = Number(VALUES.lookSensitivity).toFixed(1);
document.getElementById('scope-sens-val').textContent = Number(VALUES.scopeSensitivity).toFixed(1);

sensSlider.addEventListener('input', () => {
  VALUES.lookSensitivity = parseFloat(sensSlider.value);
  document.getElementById('sens-val').textContent = VALUES.lookSensitivity.toFixed(1);
});
scopeSensSlider.addEventListener('input', () => {
  VALUES.scopeSensitivity = parseFloat(scopeSensSlider.value);
  document.getElementById('scope-sens-val').textContent = VALUES.scopeSensitivity.toFixed(1);
});
document.getElementById('custom-sound-toggle').addEventListener('change', e => {
  useCustomSounds = e.target.checked;
});

function bindActionButton(id, handler) {
  const el = document.getElementById(id);
  if (!el) return;
  let lastTrigger = 0;
  const run = e => {
    if (hudEditMode) return;
    e.stopPropagation();
    const now = performance.now();
    if (now - lastTrigger < 120) return;
    lastTrigger = now;
    handler(e);
  };
  el.addEventListener('touchstart', e => { e.preventDefault(); run(e); }, { passive: false });
  el.addEventListener('click', run);
}

// Weapons & Abilities
let firing = false;
function updateHUD() {
  const w = VALUES.weapons[player.weapon];
  document.getElementById('weapon-label').textContent = w.name;
  document.getElementById('ammo-display').textContent = w.name === 'KATANA' ? '∞' : `${w.ammo} / ${w.mag}`;
  document.getElementById('hp-bar').style.width = `${Math.max(0, player.hp)}%`;
  document.getElementById('hp-text').textContent = `${Math.max(0, player.hp)} HP`;
  document.getElementById('combo-badge').textContent = `x${player.combo} COMBO`;
}

document.querySelectorAll('.w-tab').forEach(btn => {
  btn.addEventListener('click', e => {
    if (hudEditMode) return;
    e.stopPropagation();
    player.weapon = parseInt(btn.dataset.weapon);
    player.scoped = false;
    camera.fov = 75; camera.updateProjectionMatrix();
    document.getElementById('scope-overlay').style.display = 'none';
    document.querySelectorAll('.w-tab').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    updateHUD();
  });
});

function getMuzzleStartPoint() {
  const rightVec = new THREE.Vector3(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
  return camera.position.clone()
    .add(new THREE.Vector3(0, -0.22, 0))
    .addScaledVector(rightVec, 0.35);
}

function fireWeapon() {
  if (hudEditMode) return;
  const w = VALUES.weapons[player.weapon];
  const now = performance.now();
  if (player.reloading || now - player.lastShot < w.rate) return;
  if (w.name !== 'KATANA' && w.ammo <= 0) return reloadWeapon();

  player.lastShot = now;
  if (w.name !== 'KATANA') w.ammo--;

  if (w.name === 'RIFLE') playSound('fireRifle', 290, 'sawtooth', 0.08);
  else if (w.name === 'SHOTGUN') playSound('fireShotgun', 150, 'square', 0.14);
  else if (w.name === 'SNIPER') playSound('fireSniper', 110, 'sawtooth', 0.2);
  else playSound('fireKatana', 540, 'triangle', 0.09);

  updateHUD();

  const baseDir = new THREE.Vector3();
  camera.getWorldDirection(baseDir);
  const muzzlePt = getMuzzleStartPoint();
  const pellets = w.pellets || 1;
  const spread = w.spread || 0;
  const obstacleTargets = [...worldMeshes, ...enemies.map(e => e.mesh)];

  for (let p = 0; p < pellets; p++) {
    const dir = baseDir.clone();
    if (spread > 0) {
      dir.x += (Math.random() - 0.5) * spread;
      dir.y += (Math.random() - 0.5) * spread;
      dir.z += (Math.random() - 0.5) * spread;
      dir.normalize();
    }

    const ray = new THREE.Raycaster(camera.position, dir, 0.1, w.range);
    const hits = ray.intersectObjects(obstacleTargets, true);

    let endPt = camera.position.clone().addScaledVector(dir, w.range);
    if (hits.length > 0) {
      endPt = hits[0].point.clone();
      const hitObj = hits[0].object;
      const enemy = enemies.find(e => e.mesh === hitObj.parent || e.mesh === hitObj);
      if (enemy) {
        playSound('hitRespond', 760, 'sine', 0.06, 0.09);
        const isHead = hitObj === enemy.mesh.userData.head;
        const dmg = isHead && w.name === 'SNIPER' ? 100 : (isHead ? w.dmg * 1.5 : w.dmg);
        enemy.hp -= dmg;
        spawnInkSplatter(enemy.pos);
        if (enemy.hp <= 0) {
          player.combo++;
          const banner = document.getElementById('kill-banner');
          banner.classList.remove('hidden');
          setTimeout(() => banner.classList.add('hidden'), 1400);
          playSound('kill', 640, 'square', 0.16, 0.1);
          if (enemy.isBot) {
            enemy.hp = 100;
            enemy.pos.set((Math.random() - 0.5) * 60, 0, (Math.random() - 0.5) * 60);
            enemy.mesh.position.copy(enemy.pos);
          }
          updateHUD();
        }
      }
    }

    spawnBulletTracer(muzzlePt, endPt, w.name === 'SHOTGUN');
  }
}

function reloadWeapon() {
  if (hudEditMode) return;
  const w = VALUES.weapons[player.weapon];
  if (player.reloading || w.name === 'KATANA') return;
  player.reloading = true;
  playSound('reload', 380, 'triangle', 0.12);
  document.getElementById('ammo-display').textContent = 'RLD...';
  setTimeout(() => { w.ammo = w.mag; player.reloading = false; updateHUD(); }, w.reload);
}

const btnFire = document.getElementById('btn-fire');
btnFire.addEventListener('touchstart', e => { if (hudEditMode) return; e.preventDefault(); e.stopPropagation(); firing = true; fireWeapon(); }, { passive: false });
btnFire.addEventListener('touchend', e => { e.stopPropagation(); firing = false; });
btnFire.addEventListener('touchcancel', () => { firing = false; });
btnFire.addEventListener('mousedown', () => { if (!hudEditMode) { firing = true; fireWeapon(); } });
btnFire.addEventListener('mouseup', () => { firing = false; });

bindActionButton('btn-jump', () => {
  if (player.grounded) {
    player.vel.y = VALUES.jumpVelocity;
    player.grounded = false;
    playSound('jump', 210, 'sine', 0.08);
  }
});

bindActionButton('btn-reload', reloadWeapon);

bindActionButton('btn-scope', () => {
  player.scoped = !player.scoped;
  camera.fov = player.scoped ? 28 : 75;
  camera.updateProjectionMatrix();
  document.getElementById('scope-overlay').style.display = player.scoped ? 'block' : 'none';
});

bindActionButton('btn-slide', () => {
  if (!player.sliding && player.grounded) {
    player.sliding = true;
    player.slideTimer = VALUES.slideDuration;
    playSound('slide', 115, 'triangle', 0.18);
  }
});

bindActionButton('btn-grapple', () => {
  if (player.grapplePoint) {
    player.grapplePoint = null;
    tetherLine.visible = false;
    return;
  }
  const ray = new THREE.Raycaster();
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  ray.set(camera.position, dir);
  ray.far = VALUES.grappleMaxRange;
  const hits = ray.intersectObjects(worldMeshes);
  if (hits.length > 0) {
    player.grapplePoint = hits[0].point.clone();
    tetherLine.visible = true;
    playSound('grapple', 450, 'square', 0.12);
  } else {
    const fallback = player.pos.clone().addScaledVector(dir.normalize(), 20);
    fallback.y = Math.max(8, fallback.y + 7);
    player.grapplePoint = fallback;
    tetherLine.visible = true;
    playSound('grapple', 450, 'square', 0.12);
  }
});

bindActionButton('btn-teleport', () => {
  if (player.tpCooldown > 0) return;
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  dir.y = 0;
  if (dir.lengthSq() < 0.0001) dir.set(0, 0, -1);
  dir.normalize();
  stepTeleportWithCollision(dir, VALUES.teleportDistance, player.height);
  player.tpCooldown = VALUES.teleportCooldown;
  const flash = document.getElementById('teleport-flash');
  flash.style.opacity = '1';
  setTimeout(() => { flash.style.opacity = '0'; }, 120);
  playSound('teleport', 180, 'sawtooth', 0.15);
});

// PeerJS & Loop
let peer = null, conn = null, gameStarted = false, remotePeer = null;
function startGame(withBots = false) {
  gameStarted = true;
  loadHudLayout();
  applyButtonUI();
  document.getElementById('menu-screen').classList.add('hidden');
  document.getElementById('hud').classList.remove('hidden');
  if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
  if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {});
  if (withBots) spawnBots();
  updateHUD();
}

document.getElementById('btn-bots').addEventListener('click', () => startGame(true));
document.getElementById('btn-create').addEventListener('click', () => {
  const code = Math.floor(1000 + Math.random() * 9000).toString();
  document.getElementById('room-code-display').textContent = `ROOM: ${code}`;
  document.getElementById('status-text').textContent = 'Waiting for friend...';
  peer = new Peer('fragbyte-ink-' + code);
  peer.on('connection', c => { conn = c; setupConn(); startGame(false); });
});
document.getElementById('btn-join').addEventListener('click', () => {
  const code = document.getElementById('room-input').value.trim();
  if (code.length !== 4) return;
  document.getElementById('status-text').textContent = 'Connecting...';
  peer = new Peer();
  peer.on('open', () => {
    conn = peer.connect('fragbyte-ink-' + code);
    conn.on('open', () => { setupConn(); startGame(false); });
  });
});

function setupConn() {
  remotePeer = { id: 'peer', mesh: createCharacterMesh(0x111111), pos: new THREE.Vector3(), hp: 100 };
  enemies.push(remotePeer);
  conn.on('data', data => {
    if (data.type === 'pos' && remotePeer) {
      remotePeer.pos.set(data.x, data.y - 2.2, data.z);
      remotePeer.mesh.position.copy(remotePeer.pos);
    }
  });
}

let lastTime = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  updateTracers(now);

  if (!gameStarted) { renderer.render(scene, camera); return; }

  const forward = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  const right = new THREE.Vector3(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
  let speed = VALUES.moveSpeed;

  if (player.sliding) {
    player.slideTimer -= dt;
    speed = VALUES.slideSpeed;
    player.height = 1.05;
    if (player.slideTimer <= 0) player.sliding = false;
  } else {
    player.height += (2.2 - player.height) * 10 * dt;
  }

  if (player.grapplePoint) {
    const toPoint = new THREE.Vector3().subVectors(player.grapplePoint, player.pos);
    const dist = toPoint.length();
    if (dist < 3.5) {
      player.grapplePoint = null;
      tetherLine.visible = false;
      player.vel.y = 8;
      player.grounded = false;
    } else {
      toPoint.normalize();
      const stepVec = toPoint.multiplyScalar(VALUES.grappleSpeed * dt);
      moveWithCollision(player.pos, stepVec, player.height);
      tetherLine.geometry.setFromPoints([player.pos.clone().add(new THREE.Vector3(0, -0.5, 0)), player.grapplePoint]);
    }
  } else {
    const moveFwd = -joyVec.y;
    const moveRight = joyVec.x;
    player.vel.y -= VALUES.gravity * dt;

    const deltaVec = new THREE.Vector3();
    deltaVec.addScaledVector(forward, moveFwd * speed * dt);
    deltaVec.addScaledVector(right, moveRight * speed * dt);
    deltaVec.y = player.vel.y * dt;

    moveWithCollision(player.pos, deltaVec, player.height);

    if (player.pos.y <= player.height) {
      player.pos.y = player.height;
      player.vel.y = 0;
      player.grounded = true;
    }
  }

  if (player.tpCooldown > 0) {
    player.tpCooldown = Math.max(0, player.tpCooldown - dt);
    document.getElementById('tp-cd').textContent = player.tpCooldown > 0 ? Math.ceil(player.tpCooldown) : '';
  }
  if (firing && VALUES.weapons[player.weapon].auto) fireWeapon();

  camera.position.copy(player.pos);
  camera.rotation.order = 'YXZ';
  camera.rotation.y = player.yaw;
  camera.rotation.x = player.pitch;
  camera.rotation.z = player.sliding ? -0.08 : 0;

  if (conn && conn.open) {
    conn.send({ type: 'pos', x: player.pos.x, y: player.pos.y, z: player.pos.z });
  }

  renderer.render(scene, camera);
}
requestAnimationFrame(loop);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
