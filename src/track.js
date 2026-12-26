// Race circuits for CardShift Racing.
//
// Each circuit is one closed loop sampled into an array the race can query
// cheaply for "where am I on the road, and how far off it am I?". The base
// class builds the road ribbon, curbs and start gate; each themed circuit adds
// its own road layout, sky, environment props, particles and lighting theme.
// Everything is built from geometry and canvas textures — no external assets.

import * as THREE from 'three';
import { makeGlowTexture } from './fx.js';
import { t } from './i18n.js';
import { particleScale, getSettings } from './settings.js';

const ROAD_HALF_WIDTH = 12;
const CURB_WIDTH = 1.7;
const SAMPLES = 720;

// --------------------------------------------------------------- base class

class TrackBase {
  constructor(config) {
    this.id = config.id;
    this.name = config.name;
    this.halfWidth = ROAD_HALF_WIDTH;
    this.samples = [];
    this.length = 0;
    this.group = new THREE.Group();
    this.curveAngle = [];
    this.theme = config.theme;
    this.time = 0;
    this.particlesEnabled = getSettings().particles;
    this.buildSamples();
  }

  /// Centreline point for an angle around the loop. Subclasses override.
  pointAt(angle, out = new THREE.Vector3()) {
    out.set(Math.cos(angle) * 130, 0, Math.sin(angle) * 130);
    return out;
  }

  buildSamples() {
    for (let i = 0; i < SAMPLES; i++) {
      const angle = (i / SAMPLES) * Math.PI * 2;
      const p = this.pointAt(angle);
      this.samples.push(p);
    }

    // Arc length, so lap distance is real distance rather than index count.
    let total = 0;
    for (let i = 0; i < SAMPLES; i++) {
      const a = this.samples[i];
      const b = this.samples[(i + 1) % SAMPLES];
      a.distance = total;
      total += Math.hypot(b.x - a.x, b.z - a.z);
    }
    this.length = total;
    this.spacing = total / SAMPLES;

    // Per-sample tangent and a signed curvature, kept for the AI.
    for (let i = 0; i < SAMPLES; i++) {
      const a = this.samples[i];
      const b = this.samples[(i + 1) % SAMPLES];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      a.tx = dx / len;
      a.tz = dz / len;
      a.nx = a.tz;
      a.nz = -a.tx;
      // Vertical slope along the road (change in height per horizontal unit).
      a.ty = ((b.y ?? 0) - (a.y ?? 0)) / len;
    }
    for (let i = 0; i < SAMPLES; i++) {
      const ahead = this.samples[(i + 14) % SAMPLES];
      const here = this.samples[i];
      const dot = Math.max(-1, Math.min(1, here.tx * ahead.tx + here.tz * ahead.tz));
      this.curveAngle[i] = Math.acos(dot);
    }
  }

  nearest(x, z, hint = -1) {
    let best = 0;
    let bestD = Infinity;

    if (hint >= 0) {
      for (let k = -24; k <= 24; k++) {
        const i = ((hint + k) % SAMPLES + SAMPLES) % SAMPLES;
        const s = this.samples[i];
        const d = (s.x - x) * (s.x - x) + (s.z - z) * (s.z - z);
        if (d < bestD) { bestD = d; best = i; }
      }
    } else {
      for (let i = 0; i < SAMPLES; i++) {
        const s = this.samples[i];
        const d = (s.x - x) * (s.x - x) + (s.z - z) * (s.z - z);
        if (d < bestD) { bestD = d; best = i; }
      }
    }

    const s = this.samples[best];
    const along = (x - s.x) * s.tx + (z - s.z) * s.tz;
    const lateral = (x - s.x) * s.nx + (z - s.z) * s.nz;
    return {
      index: best,
      lateral,
      distance: s.distance + along,
      tangentX: s.tx,
      tangentZ: s.tz,
      x: s.x,
      z: s.z,
      y: (s.y ?? 0) + (s.ty ?? 0) * along,
      slope: s.ty ?? 0
    };
  }

  sample(index) {
    return this.samples[((index % SAMPLES) + SAMPLES) % SAMPLES];
  }

  indexAtDistance(distance) {
    let d = distance % this.length;
    if (d < 0) d += this.length;
    let low = 0;
    let high = SAMPLES - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (this.samples[mid].distance <= d) low = mid;
      else high = mid - 1;
    }
    return low;
  }

  pointAtDistance(distance, lateral = 0, out = new THREE.Vector3()) {
    let d = distance % this.length;
    if (d < 0) d += this.length;
    const index = this.indexAtDistance(d);
    const s = this.samples[index];
    let extra = d - s.distance;
    if (extra < 0) extra += this.length;
    const y = (s.y ?? 0) + (s.ty ?? 0) * extra;
    out.set(s.x + s.tx * extra + s.nx * lateral, y, s.z + s.tz * extra + s.nz * lateral);
    return out;
  }

  tangentAtDistance(distance) {
    let d = distance % this.length;
    if (d < 0) d += this.length;
    return this.samples[this.indexAtDistance(d)];
  }

  indexDelta(a, b) {
    let d = a - b;
    if (d > SAMPLES / 2) d -= SAMPLES;
    if (d < -SAMPLES / 2) d += SAMPLES;
    return d;
  }

  distanceAt(index) {
    return this.samples[index].distance;
  }

  minimapPath(width, height, padding = 8) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const s of this.samples) {
      minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
      minZ = Math.min(minZ, s.z); maxZ = Math.max(maxZ, s.z);
    }
    const spanX = maxX - minX || 1;
    const spanZ = maxZ - minZ || 1;
    const scale = Math.min((width - padding * 2) / spanX, (height - padding * 2) / spanZ);
    const offsetX = (width - spanX * scale) / 2;
    const offsetZ = (height - spanZ * scale) / 2;

    const points = [];
    for (let i = 0; i < SAMPLES; i += 4) {
      const s = this.samples[i];
      points.push([
        offsetX + (s.x - minX) * scale,
        offsetZ + (s.z - minZ) * scale
      ]);
    }
    this.minimapTransform = {
      toCanvas(x, z) {
        return [
          offsetX + (x - minX) * scale,
          offsetZ + (z - minZ) * scale
        ];
      }
    };
    return points;
  }

  // --------------------------------------------------------------- builders

  buildSkyDome(stops, radius = 900) {
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    for (const [offset, color] of stops) g.addColorStop(offset, color);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 16, 256);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 24, 18),
      new THREE.MeshBasicMaterial({
        map: texture, side: THREE.BackSide, fog: false,
        depthWrite: false, toneMapped: false
      })
    );
    sky.renderOrder = -10;
    this.group.add(sky);
    return sky;
  }

  buildRoad({
    texture, roughness = 0.72, metalness = 0.15, color = 0xffffff,
    emissive = 0x000000, emissiveIntensity = 0
  }) {
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let i = 0; i <= SAMPLES; i++) {
      const s = this.samples[i % SAMPLES];
      const sy = s.y ?? 0;
      const v = this.samples[i % SAMPLES].distance / 9;
      positions.push(s.x + s.nx * ROAD_HALF_WIDTH, sy, s.z + s.nz * ROAD_HALF_WIDTH);
      positions.push(s.x - s.nx * ROAD_HALF_WIDTH, sy, s.z - s.nz * ROAD_HALF_WIDTH);
      const u = i === SAMPLES ? this.length / 9 : v;
      uvs.push(u, 0, u, 1);
    }
    for (let i = 0; i < SAMPLES; i++) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;

    const material = new THREE.MeshStandardMaterial({
      map: texture,
      roughness,
      metalness,
      color,
      emissive,
      emissiveIntensity,
      side: THREE.DoubleSide
    });

    this.road = new THREE.Mesh(geo, material);
    this.road.receiveShadow = false;
    this.group.add(this.road);
  }

  buildCurbs({
    texture, roughness = 0.6, metalness = 0.1,
    emissive = 0x331133, emissiveIntensity = 0.4
  }) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;

    const material = new THREE.MeshStandardMaterial({
      map: texture,
      roughness,
      metalness,
      emissive,
      emissiveIntensity,
      side: THREE.DoubleSide
    });

    for (const side of [1, -1]) {
      const positions = [];
      const uvs = [];
      const indices = [];
      for (let i = 0; i <= SAMPLES; i++) {
        const s = this.samples[i % SAMPLES];
        const sy = (s.y ?? 0) + 0.02;
        const inner = ROAD_HALF_WIDTH * side;
        const outer = (ROAD_HALF_WIDTH + CURB_WIDTH) * side;
        positions.push(s.x + s.nx * inner, sy, s.z + s.nz * inner);
        positions.push(s.x + s.nx * outer, sy, s.z + s.nz * outer);
        const u = i === SAMPLES ? this.length / 6 : s.distance / 6;
        uvs.push(u, 0, u, 1);
      }
      for (let i = 0; i < SAMPLES; i++) {
        const a = i * 2;
        if (side > 0) indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        else indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      this.group.add(new THREE.Mesh(geo, material));
    }
  }

  buildGround({ texture, size = 2400, repeatTile = 24, roughness = 0.95, metalness = 0.05, color = 0xffffff }) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(size / repeatTile, size / repeatTile);
    texture.colorSpace = THREE.SRGBColorSpace;

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshStandardMaterial({ map: texture, roughness, metalness, color })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.03;
    this.group.add(ground);
  }

  /// A flat ribbon between two lateral offsets on one side of the road,
  /// following the centreline's elevation. Used for the floating deck.
  buildLateralRibbon(innerOffset, outerOffset, yOffset, sideSign, uScale = 9) {
    const positions = [];
    const uvs = [];
    const indices = [];
    for (let i = 0; i <= SAMPLES; i++) {
      const s = this.samples[i % SAMPLES];
      const sy = (s.y ?? 0) + yOffset;
      const a = innerOffset * sideSign;
      const b = outerOffset * sideSign;
      positions.push(s.x + s.nx * a, sy, s.z + s.nz * a);
      positions.push(s.x + s.nx * b, sy, s.z + s.nz * b);
      const u = i === SAMPLES ? this.length / uScale : s.distance / uScale;
      uvs.push(u, 0, u, 1);
    }
    for (let i = 0; i < SAMPLES; i++) {
      const a = i * 2;
      if (sideSign > 0) indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      else indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  buildStartGate({
    name = 'RACE',
    fontSize = 54,
    bannerBg = '#120a26',
    bannerTextColor = '#ffffff',
    glowColor = '#ff4fd8',
    strokeColor = 'rgba(95, 230, 255, 0.85)',
    postColor = 0x241140,
    beamColor = 0x140a28,
    stripColor = 0xff5fd6
  } = {}) {
    const s = this.samples[0];
    const gate = new THREE.Group();
    gate.position.set(s.x, s.y ?? 0, s.z);
    gate.rotation.y = Math.atan2(s.tx, s.tz);

    const postMat = new THREE.MeshStandardMaterial({ color: postColor, roughness: 0.6, metalness: 0.3 });
    const postGeo = new THREE.BoxGeometry(0.9, 9, 0.9);
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(side * (ROAD_HALF_WIDTH + 1.2), 4.5, 0);
      gate.add(post);
    }

    const beam = new THREE.Mesh(
      new THREE.BoxGeometry((ROAD_HALF_WIDTH + 1.6) * 2, 1.6, 1.0),
      new THREE.MeshStandardMaterial({ color: beamColor, roughness: 0.5, metalness: 0.4 })
    );
    beam.position.y = 9;
    gate.add(beam);

    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 104;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = bannerBg;
    ctx.fillRect(0, 0, 1024, 104);
    const cell = 13;
    for (let row = 0; row < 2; row++) {
      for (let x = 0; x < 1024 / cell; x++) {
        if ((x + row) % 2 === 0) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(x * cell, row * cell, cell, cell);
          ctx.fillRect(x * cell, 104 - (row + 1) * cell, cell, cell);
        }
      }
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${fontSize}px "Avenir Next", "Trebuchet MS", system-ui, sans-serif`;
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = 18;
    ctx.fillStyle = bannerTextColor;
    ctx.fillText(name, 512, 53);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 3;
    ctx.strokeRect(8, 30, 1008, 44);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const banner = new THREE.Mesh(
      new THREE.PlaneGeometry((ROAD_HALF_WIDTH + 1.6) * 2, 2.8),
      new THREE.MeshBasicMaterial({ map: texture, toneMapped: false })
    );
    banner.position.set(0, 7.4, 0.6);
    gate.add(banner);
    const bannerBack = banner.clone();
    bannerBack.rotation.y = Math.PI;
    bannerBack.position.z = -0.6;
    gate.add(bannerBack);

    const strip = new THREE.Mesh(
      new THREE.BoxGeometry((ROAD_HALF_WIDTH + 1.6) * 2, 0.12, 0.12),
      new THREE.MeshBasicMaterial({ color: stripColor, toneMapped: false })
    );
    strip.position.set(0, 8.05, 0.55);
    gate.add(strip);

    this.group.add(gate);
  }

  /// Per-frame ambience hook; themed tracks override to move particles/props.
  update(dt, focusX, focusZ) {
    this.time += dt;
  }

  /// Turns the ambient particle systems on or off for the effects toggle.
  setParticlesEnabled(enabled) {
    this.particlesEnabled = !!enabled;
    for (const system of [this.petals, this.sprinkles, this.embers, this.steam, this.stardust]) {
      if (system) system.visible = this.particlesEnabled;
    }
  }
}

// ---------------------------------------------------------------- Neon City

export class NeonTrack extends TrackBase {
  constructor() {
    super({
      id: 'neon-city',
      name: 'Neon City',
      theme: {
        background: 0x07030f,
        fogColor: 0x0a0518,
        fogDensity: 0.0036,
        ambient: { color: 0x8f7dff, intensity: 0.85 },
        key: { color: 0xffd6f2, intensity: 1.7, position: [30, 60, 20] },
        rim: { color: 0x5fe6ff, intensity: 0.9, position: [-40, 30, -30] }
      }
    });
    this.buildSky();
    this.buildRoad({ texture: makeRoadTexture() });
    this.buildCurbs({ texture: makeCurbTexture(), emissive: 0x331133, emissiveIntensity: 0.4 });
    this.buildGround({ texture: makeNeonGroundTexture() });
    this.buildSkyline();
    this.buildStartGate({ name: t('N E O N   C I T Y') });
  }

  // A wobbly ellipse: smooth, closed, and never self-intersecting because the
  // radius stays well clear of zero.
  pointAt(angle, out = new THREE.Vector3()) {
    const r = 130 + 12 * Math.sin(3 * angle + 0.7) + 8 * Math.cos(2 * angle - 0.4) + 3 * Math.sin(5 * angle + 1.1);
    out.set(Math.cos(angle) * r * 1.32, 0, Math.sin(angle) * r);
    return out;
  }

  buildSky() {
    this.buildSkyDome([
      [0, '#04020d'],
      [0.38, '#110832'],
      [0.6, '#35115f'],
      [0.7, '#7d2176'],
      [0.78, '#2a0f4a'],
      [1, '#0a0518']
    ]);
  }

  buildSkyline() {
    const rand = seededTrack(90210);
    const palette = [0x2a1055, 0x3a1170, 0x180a33, 0x241456];

    const count = 190;
    const box = new THREE.BoxGeometry(1, 1, 1);
    box.translate(0, 0.5, 0);

    const material = new THREE.MeshStandardMaterial({
      roughness: 0.55,
      metalness: 0.4,
      emissive: 0x120322,
      emissiveIntensity: 1
    });

    const buildings = new THREE.InstancedMesh(box, material, count);
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const position = new THREE.Vector3();

    for (let i = 0; i < count; i++) {
      const t = rand();
      const index = Math.floor(t * SAMPLES) % SAMPLES;
      const s = this.samples[index];
      const side = i % 2 === 0 ? 1 : -1;
      const offset = 30 + rand() * 95;
      const height = 10 + rand() * 62;
      const width = 8 + rand() * 16;

      position.set(s.x + s.nx * offset * side, 0, s.z + s.nz * offset * side);
      scale.set(width, height, width * (0.7 + rand() * 0.6));
      quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI);
      matrix.compose(position, quat, scale);
      buildings.setMatrixAt(i, matrix);

      color.setHex(palette[Math.floor(rand() * palette.length)]);
      color.multiplyScalar(0.7 + rand() * 0.6);
      buildings.setColorAt(i, color);
    }
    buildings.instanceMatrix.needsUpdate = true;
    if (buildings.instanceColor) buildings.instanceColor.needsUpdate = true;
    buildings.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    this.group.add(buildings);

    // Glowing window bands: thin emissive slabs across some facades.
    const bandGeo = new THREE.BoxGeometry(1, 1, 1);
    const bandMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const bands = new THREE.InstancedMesh(bandGeo, bandMat, 260);
    const neon = [0x7df0ff, 0xff5fd6, 0x9b7bff, 0x63ffe0];
    for (let i = 0; i < 260; i++) {
      const index = Math.floor(rand() * SAMPLES) % SAMPLES;
      const s = this.samples[index];
      const side = rand() > 0.5 ? 1 : -1;
      const offset = 29 + rand() * 90;
      const y = 4 + rand() * 34;
      position.set(s.x + s.nx * offset * side, y, s.z + s.nz * offset * side);
      quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(s.tx, s.tz));
      scale.set(0.6 + rand() * 1.2, 0.4 + rand() * 1.2, 9 + rand() * 16);
      matrix.compose(position, quat, scale);
      bands.setMatrixAt(i, matrix);
      color.setHex(neon[Math.floor(rand() * neon.length)]);
      bands.setColorAt(i, color);
    }
    bands.instanceMatrix.needsUpdate = true;
    if (bands.instanceColor) bands.instanceColor.needsUpdate = true;
    bands.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    this.group.add(bands);

    // Street lamps down both sides, one instanced set of posts and one of caps.
    const lampCount = 120;
    const postGeo = new THREE.CylinderGeometry(0.18, 0.22, 6, 6);
    postGeo.translate(0, 3, 0);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x1b1430, roughness: 0.7 });
    const posts = new THREE.InstancedMesh(postGeo, postMat, lampCount);

    const capGeo = new THREE.SphereGeometry(0.42, 8, 6);
    const capMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const caps = new THREE.InstancedMesh(capGeo, capMat, lampCount);

    for (let i = 0; i < lampCount; i++) {
      const index = Math.floor((i / lampCount) * SAMPLES) % SAMPLES;
      const s = this.samples[index];
      const side = i % 2 === 0 ? 1 : -1;
      const offset = (ROAD_HALF_WIDTH + 4) * side;
      const q = new THREE.Quaternion();
      position.set(s.x + s.nx * offset, 0, s.z + s.nz * offset);
      scale.set(1, 1, 1);
      matrix.compose(position, q, scale);
      posts.setMatrixAt(i, matrix);

      position.y = 6.1;
      matrix.compose(position, q, scale);
      caps.setMatrixAt(i, matrix);
      color.setHex(i % 4 === 0 ? 0xff5fd6 : 0x7df0ff);
      caps.setColorAt(i, color);
    }
    posts.instanceMatrix.needsUpdate = true;
    caps.instanceMatrix.needsUpdate = true;
    if (caps.instanceColor) caps.instanceColor.needsUpdate = true;
    posts.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    caps.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    this.group.add(posts, caps);

    // Stars.
    const starCount = 500;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const angle = rand() * Math.PI * 2;
      const radius = 400 + rand() * 600;
      starPositions[i * 3] = Math.cos(angle) * radius;
      starPositions[i * 3 + 1] = 90 + rand() * 320;
      starPositions[i * 3 + 2] = Math.sin(angle) * radius;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    this.group.add(new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({
        color: 0xc9b6ff, size: 2.4, sizeAttenuation: true,
        transparent: true, opacity: 0.85, fog: false, toneMapped: false
      })
    ));
  }
}

// ------------------------------------------------------------ Sakura Valley

export class SakuraTrack extends TrackBase {
  constructor() {
    super({
      id: 'sakura-valley',
      name: 'Sakura Valley',
      theme: {
        background: 0xf6c5d8,
        fogColor: 0xf2c4d7,
        fogDensity: 0.0022,
        ambient: { color: 0xfff1e6, intensity: 1.3 },
        key: { color: 0xfff0d2, intensity: 2.4, position: [30, 55, 25] },
        rim: { color: 0xa9e4ff, intensity: 0.75, position: [-35, 28, -30] }
      }
    });
    this.buildSky();
    this.buildRoad({
      texture: makeSakuraRoadTexture(),
      roughness: 0.78, metalness: 0.05
    });
    this.buildCurbs({
      texture: makeSakuraCurbTexture(),
      roughness: 0.6, metalness: 0.05,
      emissive: 0x4a1a2a, emissiveIntensity: 0.15
    });
    this.buildGround({
      texture: makeSakuraGroundTexture(),
      roughness: 0.96, metalness: 0.0, repeatTile: 18
    });
    this.buildMountains();
    this.buildTrees();
    this.buildPagodas();
    this.buildTorii();
    this.buildLanterns();
    this.buildPetals();
    this.buildStartGate({
      name: t('S A K U R A   V A L L E Y'),
      fontSize: 52,
      bannerBg: '#3b1222',
      bannerTextColor: '#fff4e8',
      glowColor: '#ff7aa8',
      strokeColor: 'rgba(255, 220, 190, 0.85)',
      postColor: 0xc23b32,
      beamColor: 0x5a1622,
      stripColor: 0xff8fb8
    });
  }

  // Broad, flowing valley bends with a long sweeping rhythm.
  pointAt(angle, out = new THREE.Vector3()) {
    const r = 122 + 20 * Math.cos(2 * angle + 0.55) + 9 * Math.sin(3 * angle - 0.4) + 5 * Math.sin(4 * angle + 1.2);
    out.set(Math.cos(angle) * r * 1.24, 0, Math.sin(angle) * r * 0.96);
    return out;
  }

  buildSky() {
    this.buildSkyDome([
      [0, '#79b2e6'],
      [0.34, '#b5d8f3'],
      [0.58, '#ffe0ee'],
      [0.74, '#ffc1d7'],
      [0.88, '#ffe9d8'],
      [1, '#f6d2c8']
    ]);

    // Soft daytime sun glow high above the valley.
    const sun = new THREE.Sprite(new THREE.SpriteMaterial({
      map: makeGlowTexture(), color: 0xfff1cf, transparent: true, opacity: 0.9,
      depthWrite: false, fog: false, blending: THREE.AdditiveBlending, toneMapped: false
    }));
    sun.position.set(260, 230, -380);
    sun.scale.set(180, 180, 1);
    this.group.add(sun);
  }

  buildMountains() {
    const rand = seededTrack(5521);
    const count = 26;
    const geo = new THREE.ConeGeometry(1, 1, 5);
    geo.translate(0, 0.5, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 1, metalness: 0, flatShading: true
    });
    const mountains = new THREE.InstancedMesh(geo, mat, count);
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const position = new THREE.Vector3();
    const palette = [0x8e7ab8, 0xa68bc6, 0x7f93c8, 0xc08fb6, 0x9d80b4];

    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + rand() * 0.2;
      const radius = 290 + rand() * 170;
      const height = 58 + rand() * 78;
      const width = 70 + rand() * 65;
      position.set(Math.cos(angle) * radius, -3, Math.sin(angle) * radius);
      scale.set(width, height, width);
      quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI);
      matrix.compose(position, quat, scale);
      mountains.setMatrixAt(i, matrix);
      color.setHex(palette[Math.floor(rand() * palette.length)]);
      mountains.setColorAt(i, color);
    }
    mountains.instanceMatrix.needsUpdate = true;
    if (mountains.instanceColor) mountains.instanceColor.needsUpdate = true;
    mountains.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    this.group.add(mountains);
  }

  buildTrees() {
    const rand = seededTrack(77102);
    const treeCount = 88;
    const trunkGeo = new THREE.CylinderGeometry(0.28, 0.44, 4.4, 6);
    trunkGeo.translate(0, 2.2, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5b3b3e, roughness: 0.9 });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);

    const blobGeo = new THREE.IcosahedronGeometry(1, 1);
    const blobMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.85, metalness: 0, flatShading: true
    });
    const blobs = new THREE.InstancedMesh(blobGeo, blobMat, treeCount * 3);
    const blossomColors = [0xffb5d0, 0xffd4e3, 0xff9bc0, 0xffe9f2];

    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const position = new THREE.Vector3();
    let blobIndex = 0;

    for (let i = 0; i < treeCount; i++) {
      const goal = Math.floor((i / treeCount) * SAMPLES) % SAMPLES;
      const jitter = Math.floor((rand() - 0.5) * 10);
      const s = this.samples[((goal + jitter) % SAMPLES + SAMPLES) % SAMPLES];
      const side = i % 2 === 0 ? 1 : -1;
      const offset = (24 + rand() * 48) * side;
      const px = s.x + s.nx * offset;
      const pz = s.z + s.nz * offset;
      const heightScale = 0.88 + rand() * 0.4;

      position.set(px, 0, pz);
      quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2);
      scale.set(1, heightScale, 1);
      matrix.compose(position, quat, scale);
      trunks.setMatrixAt(i, matrix);

      const baseColor = blossomColors[Math.floor(rand() * blossomColors.length)];
      for (let b = 0; b < 3; b++) {
        const angle = rand() * Math.PI * 2;
        const spread = b === 0 ? 0 : 1.4 + rand() * 1.2;
        const bx = px + Math.cos(angle) * spread;
        const bz = pz + Math.sin(angle) * spread;
        const by = 4.3 * heightScale + (b === 0 ? 1.1 : rand() * 0.7);
        const size = (b === 0 ? 2.5 : 1.7 + rand() * 0.7);
        position.set(bx, by, bz);
        quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2);
        scale.set(size, size * (0.72 + rand() * 0.2), size);
        matrix.compose(position, quat, scale);
        blobs.setMatrixAt(blobIndex, matrix);
        color.setHex(baseColor);
        blobs.setColorAt(blobIndex, color);
        blobIndex++;
      }
    }
    trunks.instanceMatrix.needsUpdate = true;
    blobs.instanceMatrix.needsUpdate = true;
    if (blobs.instanceColor) blobs.instanceColor.needsUpdate = true;
    trunks.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    blobs.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    this.group.add(trunks, blobs);
  }

  buildPagodas() {
    const wood = new THREE.MeshStandardMaterial({ color: 0x6b3238, roughness: 0.75, metalness: 0.05 });
    const roof = new THREE.MeshStandardMaterial({ color: 0x40344f, roughness: 0.65, metalness: 0.15 });
    const trim = new THREE.MeshStandardMaterial({ color: 0xc9463a, roughness: 0.55, metalness: 0.05 });
    const bodyGeos = [
      new THREE.BoxGeometry(5.4, 3.4, 5.4),
      new THREE.BoxGeometry(4.0, 2.6, 4.0),
      new THREE.BoxGeometry(2.7, 2.0, 2.7)
    ];
    const roofGeos = [
      new THREE.ConeGeometry(4.9, 1.5, 4),
      new THREE.ConeGeometry(3.7, 1.3, 4),
      new THREE.ConeGeometry(2.6, 1.1, 4)
    ];
    const spireGeo = new THREE.CylinderGeometry(0.12, 0.16, 2.2, 6);
    const bodyY = [1.7, 5.9, 9.0];
    const roofY = [3.95, 7.4, 10.15];
    const spots = [
      { index: 158, side: 1 }, { index: 392, side: -1 }, { index: 566, side: 1 }
    ];

    for (const { index, side } of spots) {
      const s = this.samples[(index + SAMPLES) % SAMPLES];
      const group = new THREE.Group();
      const offset = 40 * side;
      group.position.set(s.x + s.nx * offset, 0, s.z + s.nz * offset);
      group.rotation.y = Math.atan2(s.tx, s.tz) + 0.3;
      for (let tier = 0; tier < 3; tier++) {
        const body = new THREE.Mesh(bodyGeos[tier], trim);
        body.position.y = bodyY[tier];
        group.add(body);
        const roofMesh = new THREE.Mesh(roofGeos[tier], wood);
        roofMesh.position.y = roofY[tier];
        roofMesh.rotation.y = Math.PI / 4;
        group.add(roofMesh);
        const eave = new THREE.Mesh(roofGeos[tier], roof);
        eave.position.y = roofY[tier] + 0.55;
        eave.rotation.y = Math.PI / 4;
        eave.scale.set(0.72, 0.55, 0.72);
        group.add(eave);
      }
      const spire = new THREE.Mesh(spireGeo, roof);
      spire.position.y = 11.65;
      group.add(spire);
      this.group.add(group);
    }
  }

  buildTorii() {
    const red = new THREE.MeshStandardMaterial({ color: 0xc93f34, roughness: 0.55, metalness: 0.05 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x3a181a, roughness: 0.65, metalness: 0.1 });
    const postGeo = new THREE.BoxGeometry(0.95, 10.2, 0.95);
    const topGeo = new THREE.BoxGeometry((ROAD_HALF_WIDTH + 5.2) * 2, 0.85, 1.35);
    const midGeo = new THREE.BoxGeometry((ROAD_HALF_WIDTH + 2.2) * 2, 0.55, 0.85);
    const capGeo = new THREE.BoxGeometry((ROAD_HALF_WIDTH + 5.6) * 2, 0.28, 1.7);
    const gates = [96, 272, 448, 612];

    for (const index of gates) {
      const s = this.samples[index % SAMPLES];
      const gate = new THREE.Group();
      gate.position.set(s.x, 0, s.z);
      gate.rotation.y = Math.atan2(s.tx, s.tz);

      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(postGeo, red);
        post.position.set(side * (ROAD_HALF_WIDTH + 3.4), 5.1, 0);
        gate.add(post);
      }
      const mid = new THREE.Mesh(midGeo, red);
      mid.position.set(0, 8.4, 0);
      gate.add(mid);
      const top = new THREE.Mesh(topGeo, red);
      top.position.set(0, 10.2, 0);
      gate.add(top);
      const cap = new THREE.Mesh(capGeo, dark);
      cap.position.set(0, 10.78, 0);
      gate.add(cap);
      this.group.add(gate);
    }
  }

  buildLanterns() {
    const count = 40;
    const baseGeo = new THREE.CylinderGeometry(0.2, 0.32, 1.5, 6);
    baseGeo.translate(0, 0.75, 0);
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x8d8494, roughness: 0.85 });
    const bases = new THREE.InstancedMesh(baseGeo, baseMat, count);

    const lightGeo = new THREE.BoxGeometry(0.62, 0.58, 0.62);
    lightGeo.translate(0, 1.82, 0);
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xffe3ac, toneMapped: false });
    const lights = new THREE.InstancedMesh(lightGeo, lightMat, count);

    const roofGeo = new THREE.ConeGeometry(0.62, 0.42, 4);
    roofGeo.translate(0, 2.32, 0);
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x635a70, roughness: 0.8 });
    const roofs = new THREE.InstancedMesh(roofGeo, roofMat, count);

    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3(1, 1, 1);
    const position = new THREE.Vector3();

    for (let i = 0; i < count; i++) {
      const index = Math.floor((i / count) * SAMPLES) % SAMPLES;
      const s = this.samples[(index + 4) % SAMPLES];
      const side = i % 2 === 0 ? 1 : -1;
      const offset = (ROAD_HALF_WIDTH + 4.2) * side;
      position.set(s.x + s.nx * offset, 0, s.z + s.nz * offset);
      quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(s.tx, s.tz));
      matrix.compose(position, quat, scale);
      bases.setMatrixAt(i, matrix);
      lights.setMatrixAt(i, matrix);
      roofs.setMatrixAt(i, matrix);
    }
    bases.instanceMatrix.needsUpdate = true;
    lights.instanceMatrix.needsUpdate = true;
    roofs.instanceMatrix.needsUpdate = true;
    bases.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    lights.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    roofs.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    this.group.add(bases, lights, roofs);
  }

  buildPetals() {
    const count = Math.max(30, Math.round(230 * particleScale()));
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const speeds = new Float32Array(count);
    const phases = new Float32Array(count);
    const rand = seededTrack(3187);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (rand() - 0.5) * 120;
      positions[i * 3 + 1] = 0.4 + rand() * 24;
      positions[i * 3 + 2] = (rand() - 0.5) * 120;
      speeds[i] = 1.4 + rand() * 1.8;
      phases[i] = rand() * Math.PI * 2;
      const tint = rand();
      if (tint < 0.55) {
        colors[i * 3] = 1.0; colors[i * 3 + 1] = 0.72; colors[i * 3 + 2] = 0.84;
      } else if (tint < 0.85) {
        colors[i * 3] = 1.0; colors[i * 3 + 1] = 0.86; colors[i * 3 + 2] = 0.92;
      } else {
        colors[i * 3] = 1.0; colors[i * 3 + 1] = 0.95; colors[i * 3 + 2] = 0.97;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 1.15, map: makePetalTexture(), vertexColors: true,
      transparent: true, opacity: 0.92, depthWrite: false,
      alphaTest: 0.02, sizeAttenuation: true, toneMapped: false
    });
    this.petals = new THREE.Points(geo, mat);
    this.petals.frustumCulled = false;
    this.petalPositions = positions;
    this.petalSpeeds = speeds;
    this.petalPhases = phases;
    this.petalCount = count;
    this.group.add(this.petals);
  }

  update(dt, focusX = 0, focusZ = 0) {
    super.update(dt, focusX, focusZ);
    if (!this.petals || !this.particlesEnabled) return;
    const positions = this.petalPositions;
    const count = this.petalCount;
    const range = 58;
    for (let i = 0; i < count; i++) {
      const p = i * 3;
      positions[p] += Math.sin(this.time * 0.7 + this.petalPhases[i]) * dt * 2.6 + dt * 1.2;
      positions[p + 1] -= this.petalSpeeds[i] * dt;
      positions[p + 2] += Math.cos(this.time * 0.5 + this.petalPhases[i]) * dt * 2.0;
      if (positions[p + 1] < 0.15) positions[p + 1] += 24;
      while (positions[p] - focusX > range) positions[p] -= range * 2;
      while (positions[p] - focusX < -range) positions[p] += range * 2;
      while (positions[p + 2] - focusZ > range) positions[p + 2] -= range * 2;
      while (positions[p + 2] - focusZ < -range) positions[p + 2] += range * 2;
    }
    this.petals.geometry.attributes.position.needsUpdate = true;
  }
}

// --------------------------------------------------------- Clockwork Factory

export class ClockworkTrack extends TrackBase {
  constructor() {
    super({
      id: 'clockwork-factory',
      name: 'Clockwork Factory',
      theme: {
        background: 0x140b07,
        fogColor: 0x22130b,
        fogDensity: 0.0042,
        ambient: { color: 0xffc08a, intensity: 0.85 },
        key: { color: 0xffb45a, intensity: 1.95, position: [26, 52, 22] },
        rim: { color: 0x58d6c4, intensity: 0.72, position: [-32, 26, -24] }
      }
    });
    this.gears = [];
    this.buildSky();
    this.buildRoad({
      texture: makeClockworkRoadTexture(),
      roughness: 0.5, metalness: 0.55,
      emissive: 0x1a0d05, emissiveIntensity: 0.25
    });
    this.buildCurbs({
      texture: makeClockworkCurbTexture(),
      roughness: 0.55, metalness: 0.3,
      emissive: 0x2a1a08, emissiveIntensity: 0.2
    });
    this.buildGround({
      texture: makeClockworkGroundTexture(),
      roughness: 0.6, metalness: 0.45, repeatTile: 20
    });
    this.buildFactory();
    this.buildPipes();
    this.buildGears();
    this.buildCauldrons();
    this.buildAmbience();
    this.buildStartGate({
      name: t('C L O C K W O R K   F A C T O R Y'),
      fontSize: 42,
      bannerBg: '#241207',
      bannerTextColor: '#ffe9b8',
      glowColor: '#ffb347',
      strokeColor: 'rgba(255, 179, 71, 0.9)',
      postColor: 0x4a2c18,
      beamColor: 0x2a160b,
      stripColor: 0xffb347
    });
  }

  // Technical works loop: three tight lobes and chicanes between long straights.
  pointAt(angle, out = new THREE.Vector3()) {
    const r = 112 + 17 * Math.cos(3 * angle + 0.35) + 10 * Math.sin(2 * angle - 0.9) + 6 * Math.cos(4 * angle + 0.8);
    out.set(Math.cos(angle) * r * 1.38, 0, Math.sin(angle) * r * 0.92);
    return out;
  }

  buildSky() {
    this.buildSkyDome([
      [0, '#120806'],
      [0.4, '#2a140c'],
      [0.62, '#5a2c12'],
      [0.72, '#b56225'],
      [0.8, '#3a1c0e'],
      [1, '#140a07']
    ]);
  }

  buildFactory() {
    const rand = seededTrack(60117);
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const position = new THREE.Vector3();

    // Iron and brick factory blocks.
    const blockCount = 120;
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    boxGeo.translate(0, 0.5, 0);
    const boxMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.8, metalness: 0.3,
      emissive: 0x160b06, emissiveIntensity: 0.5
    });
    const blocks = new THREE.InstancedMesh(boxGeo, boxMat, blockCount);
    const blockPalette = [0x2c1b13, 0x3a2418, 0x20140f, 0x4a2c1a, 0x332017];
    for (let i = 0; i < blockCount; i++) {
      const index = Math.floor(rand() * SAMPLES) % SAMPLES;
      const s = this.samples[index];
      const side = i % 2 === 0 ? 1 : -1;
      const offset = 36 + rand() * 54;
      const height = 10 + rand() * 34;
      const width = 9 + rand() * 15;
      const depth = 9 + rand() * 18;
      position.set(s.x + s.nx * offset * side, 0, s.z + s.nz * offset * side);
      quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(s.tx, s.tz) + (rand() - 0.5) * 0.4);
      scale.set(width, height, depth);
      matrix.compose(position, quat, scale);
      blocks.setMatrixAt(i, matrix);
      color.setHex(blockPalette[Math.floor(rand() * blockPalette.length)]);
      color.multiplyScalar(0.75 + rand() * 0.5);
      blocks.setColorAt(i, color);
    }
    blocks.instanceMatrix.needsUpdate = true;
    if (blocks.instanceColor) blocks.instanceColor.needsUpdate = true;
    blocks.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    this.group.add(blocks);

    // Warm furnace-lit window strips.
    const bandCount = 170;
    const bandGeo = new THREE.BoxGeometry(1, 1, 1);
    const bandMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const bands = new THREE.InstancedMesh(bandGeo, bandMat, bandCount);
    const bandColors = [0xffb347, 0xff8a3d, 0xffd27a];
    for (let i = 0; i < bandCount; i++) {
      const index = Math.floor(rand() * SAMPLES) % SAMPLES;
      const s = this.samples[index];
      const side = rand() > 0.5 ? 1 : -1;
      const offset = 31 + rand() * 55;
      const y = 4 + rand() * 28;
      position.set(s.x + s.nx * offset * side, y, s.z + s.nz * offset * side);
      quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(s.tx, s.tz));
      scale.set(0.5 + rand() * 0.9, 0.45 + rand() * 1.0, 5 + rand() * 9);
      matrix.compose(position, quat, scale);
      bands.setMatrixAt(i, matrix);
      color.setHex(bandColors[Math.floor(rand() * bandColors.length)]);
      bands.setColorAt(i, color);
    }
    bands.instanceMatrix.needsUpdate = true;
    if (bands.instanceColor) bands.instanceColor.needsUpdate = true;
    bands.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    this.group.add(bands);

    // Brick smokestacks with glowing furnace mouths.
    const stackCount = 26;
    const stackGeo = new THREE.CylinderGeometry(0.72, 1.05, 1, 8);
    stackGeo.translate(0, 0.5, 0);
    const stackMat = new THREE.MeshStandardMaterial({ color: 0x38231a, roughness: 0.85, metalness: 0.15 });
    const stacks = new THREE.InstancedMesh(stackGeo, stackMat, stackCount);
    const mouthGeo = new THREE.SphereGeometry(1, 8, 6);
    const mouthMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const mouths = new THREE.InstancedMesh(mouthGeo, mouthMat, stackCount);
    for (let i = 0; i < stackCount; i++) {
      const index = Math.floor(rand() * SAMPLES) % SAMPLES;
      const s = this.samples[index];
      const side = i % 2 === 0 ? 1 : -1;
      const offset = 26 + rand() * 42;
      const px = s.x + s.nx * offset * side;
      const pz = s.z + s.nz * offset * side;
      const height = 18 + rand() * 14;
      const radius = 1.6 + rand() * 0.8;
      position.set(px, 0, pz);
      quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI);
      scale.set(radius, height, radius);
      matrix.compose(position, quat, scale);
      stacks.setMatrixAt(i, matrix);

      position.set(px, height - 0.4, pz);
      scale.set(radius * 0.85, 0.6, radius * 0.85);
      matrix.compose(position, quat, scale);
      mouths.setMatrixAt(i, matrix);
      color.setHex(i % 3 === 0 ? 0xffd27a : 0xff9a3d);
      mouths.setColorAt(i, color);
    }
    stacks.instanceMatrix.needsUpdate = true;
    mouths.instanceMatrix.needsUpdate = true;
    if (mouths.instanceColor) mouths.instanceColor.needsUpdate = true;
    stacks.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    mouths.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    this.group.add(stacks, mouths);
  }

  buildPipes() {
    const step = 16;
    const count = Math.floor(SAMPLES / step) * 2;
    const pipeGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
    const pipeMat = new THREE.MeshStandardMaterial({
      color: 0x9a5a2e, roughness: 0.38, metalness: 0.78,
      emissive: 0x2a1106, emissiveIntensity: 0.4
    });
    const pipes = new THREE.InstancedMesh(pipeGeo, pipeMat, count);
    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const position = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const dir = new THREE.Vector3();
    let index = 0;

    for (let i = 0; i < SAMPLES; i += step) {
      const s = this.samples[i];
      dir.set(s.tx, 0, s.tz).normalize();
      quat.setFromUnitVectors(up, dir);
      const length = this.spacing * step * 0.94;
      for (const side of [1, -1]) {
        const offset = (ROAD_HALF_WIDTH + 11.4) * side;
        position.set(s.x + s.nx * offset, 2.1 + (index % 2) * 1.4, s.z + s.nz * offset);
        scale.set(1.7, length, 1.7);
        matrix.compose(position, quat, scale);
        pipes.setMatrixAt(index, matrix);
        index++;
      }
    }
    pipes.instanceMatrix.needsUpdate = true;
    pipes.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    this.group.add(pipes);
  }

  buildGears() {
    const rand = seededTrack(4409);
    const materials = [
      new THREE.MeshStandardMaterial({ color: 0xd9a04c, metalness: 0.85, roughness: 0.3, emissive: 0x4a2a0e, emissiveIntensity: 0.45 }),
      new THREE.MeshStandardMaterial({ color: 0xc9773a, metalness: 0.82, roughness: 0.34, emissive: 0x3d1d0a, emissiveIntensity: 0.4 }),
      new THREE.MeshStandardMaterial({ color: 0x4fb3a6, metalness: 0.65, roughness: 0.35, emissive: 0x103632, emissiveIntensity: 0.45 })
    ];
    const spots = [
      { index: 70, side: 1 }, { index: 190, side: -1 }, { index: 318, side: 1 },
      { index: 444, side: -1 }, { index: 560, side: 1 }, { index: 668, side: -1 }
    ];
    for (let i = 0; i < spots.length; i++) {
      const { index, side } = spots[i];
      const s = this.samples[(index + SAMPLES) % SAMPLES];
      const outer = 2.8 + rand() * 1.7;
      const teeth = 10 + Math.floor(rand() * 5);
      const depth = 0.55;
      const geo = makeGearGeometry(outer, teeth, depth);
      const holder = new THREE.Group();
      const offset = (27 + rand() * 7) * side;
      const y = 3.6 + rand() * 2.2;
      holder.position.set(s.x + s.nx * offset, y, s.z + s.nz * offset);
      holder.lookAt(s.x, y, s.z);
      const mesh = new THREE.Mesh(geo, materials[i % materials.length]);
      holder.add(mesh);
      this.group.add(holder);
      this.gears.push({
        mesh,
        speed: (i % 2 === 0 ? 1 : -1) * (0.35 + rand() * 0.45)
      });
    }
  }

  buildCauldrons() {
    const indices = [130, 350, 520, 640];
    const bodyGeo = new THREE.CylinderGeometry(1.9, 1.5, 1.7, 12);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x3a2114, roughness: 0.55, metalness: 0.65, emissive: 0x1d0d05, emissiveIntensity: 0.5
    });
    const moltenGeo = new THREE.CircleGeometry(1.55, 16);
    moltenGeo.rotateX(-Math.PI / 2);
    const moltenMat = new THREE.MeshBasicMaterial({ color: 0xffb24f, toneMapped: false });
    for (let i = 0; i < indices.length; i++) {
      const s = this.samples[(indices[i] + SAMPLES) % SAMPLES];
      const side = i % 2 === 0 ? 1 : -1;
      const offset = (24 + (i % 2) * 3) * side;
      const px = s.x + s.nx * offset;
      const pz = s.z + s.nz * offset;
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      body.position.set(px, 0.85, pz);
      this.group.add(body);
      const molten = new THREE.Mesh(moltenGeo, moltenMat);
      molten.position.set(px, 1.72, pz);
      this.group.add(molten);
    }
  }

  buildAmbience() {
    const glowTex = makeGlowTexture();

    // Rising embers and sparks.
    const emberCount = Math.max(16, Math.round(80 * particleScale()));
    const emberPositions = new Float32Array(emberCount * 3);
    const emberColors = new Float32Array(emberCount * 3);
    const emberSpeeds = new Float32Array(emberCount);
    const rand = seededTrack(9931);
    for (let i = 0; i < emberCount; i++) {
      emberPositions[i * 3] = (rand() - 0.5) * 100;
      emberPositions[i * 3 + 1] = rand() * 14;
      emberPositions[i * 3 + 2] = (rand() - 0.5) * 100;
      emberSpeeds[i] = 1.1 + rand() * 2.2;
      const warm = rand();
      emberColors[i * 3] = 1.0;
      emberColors[i * 3 + 1] = warm < 0.4 ? 0.55 : warm < 0.8 ? 0.72 : 0.88;
      emberColors[i * 3 + 2] = warm < 0.7 ? 0.2 : 0.45;
    }
    const emberGeo = new THREE.BufferGeometry();
    emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPositions, 3));
    emberGeo.setAttribute('color', new THREE.BufferAttribute(emberColors, 3));
    this.embers = new THREE.Points(emberGeo, new THREE.PointsMaterial({
      size: 0.42, map: glowTex, vertexColors: true, transparent: true, opacity: 0.95,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false
    }));
    this.embers.frustumCulled = false;
    this.emberPositions = emberPositions;
    this.emberSpeeds = emberSpeeds;
    this.emberCount = emberCount;
    this.group.add(this.embers);

    // Slow drifting steam puffs.
    const steamCount = Math.max(12, Math.round(56 * particleScale()));
    const steamPositions = new Float32Array(steamCount * 3);
    const steamSpeeds = new Float32Array(steamCount);
    for (let i = 0; i < steamCount; i++) {
      steamPositions[i * 3] = (rand() - 0.5) * 90;
      steamPositions[i * 3 + 1] = rand() * 13;
      steamPositions[i * 3 + 2] = (rand() - 0.5) * 90;
      steamSpeeds[i] = 0.5 + rand() * 0.9;
    }
    const steamGeo = new THREE.BufferGeometry();
    steamGeo.setAttribute('position', new THREE.BufferAttribute(steamPositions, 3));
    this.steam = new THREE.Points(steamGeo, new THREE.PointsMaterial({
      size: 3.6, map: glowTex, color: 0xd6b9a0, transparent: true, opacity: 0.11,
      depthWrite: false, blending: THREE.NormalBlending, sizeAttenuation: true, toneMapped: false
    }));
    this.steam.frustumCulled = false;
    this.steamPositions = steamPositions;
    this.steamSpeeds = steamSpeeds;
    this.steamCount = steamCount;
    this.group.add(this.steam);
  }

  update(dt, focusX = 0, focusZ = 0) {
    super.update(dt, focusX, focusZ);

    for (const gear of this.gears) {
      gear.mesh.rotation.z += gear.speed * dt;
    }

    if (this.embers && this.particlesEnabled) {
      const positions = this.emberPositions;
      const range = 50;
      for (let i = 0; i < this.emberCount; i++) {
        const p = i * 3;
        positions[p] += Math.sin(this.time * 1.2 + i) * dt * 0.9;
        positions[p + 1] += this.emberSpeeds[i] * dt;
        positions[p + 2] += Math.cos(this.time * 0.9 + i * 0.7) * dt * 0.6;
        if (positions[p + 1] > 16) positions[p + 1] = 0.2;
        while (positions[p] - focusX > range) positions[p] -= range * 2;
        while (positions[p] - focusX < -range) positions[p] += range * 2;
        while (positions[p + 2] - focusZ > range) positions[p + 2] -= range * 2;
        while (positions[p + 2] - focusZ < -range) positions[p + 2] += range * 2;
      }
      this.embers.geometry.attributes.position.needsUpdate = true;
    }

    if (this.steam && this.particlesEnabled) {
      const positions = this.steamPositions;
      const range = 45;
      for (let i = 0; i < this.steamCount; i++) {
        const p = i * 3;
        positions[p] += Math.sin(this.time * 0.5 + i * 1.1) * dt * 1.1 + dt * 0.4;
        positions[p + 1] += this.steamSpeeds[i] * dt;
        positions[p + 2] += dt * 0.3;
        if (positions[p + 1] > 15) positions[p + 1] = 0.4;
        while (positions[p] - focusX > range) positions[p] -= range * 2;
        while (positions[p] - focusX < -range) positions[p] += range * 2;
        while (positions[p + 2] - focusZ > range) positions[p + 2] -= range * 2;
        while (positions[p + 2] - focusZ < -range) positions[p + 2] += range * 2;
      }
      this.steam.geometry.attributes.position.needsUpdate = true;
    }
  }
}

// ---------------------------------------------------------- Candy Wonderland

export class CandyWonderlandTrack extends TrackBase {
  constructor() {
    super({
      id: 'candy-wonderland',
      name: 'Candy Wonderland',
      theme: {
        background: 0xffd7ea,
        fogColor: 0xffd9ec,
        fogDensity: 0.0022,
        ambient: { color: 0xfff2f2, intensity: 1.25 },
        key: { color: 0xfff3df, intensity: 2.35, position: [28, 55, 24] },
        rim: { color: 0xb8e8ff, intensity: 0.75, position: [-32, 26, -28] }
      }
    });
    this.buildSky();
    this.buildRoad({
      texture: makeCandyRoadTexture(),
      roughness: 0.72, metalness: 0.08,
      emissive: 0x2a0f1a, emissiveIntensity: 0.12
    });
    this.buildCurbs({
      texture: makeCandyCurbTexture(),
      roughness: 0.55, metalness: 0.05,
      emissive: 0x4a1a2a, emissiveIntensity: 0.18
    });
    this.buildGround({
      texture: makeCandyGroundTexture(),
      roughness: 0.9, metalness: 0.0, repeatTile: 16
    });
    this.buildGumdrops();
    this.buildClouds();
    this.buildCandyCanes();
    this.buildLollipops();
    this.buildCakeTowers();
    this.buildSprinkles();
    this.buildStartGate({
      name: t('C A N D Y   W O N D E R L A N D'),
      fontSize: 42,
      bannerBg: '#4a1740',
      bannerTextColor: '#fff4fb',
      glowColor: '#ff9bd2',
      strokeColor: 'rgba(255, 238, 170, 0.9)',
      postColor: 0xff86bd,
      beamColor: 0xfff0c6,
      stripColor: 0xffd166
    });
  }

  // A playful looping ribbon through the frosting hills.
  pointAt(angle, out = new THREE.Vector3()) {
    const r = 116 + 20 * Math.sin(2 * angle - 0.5) + 10 * Math.cos(3 * angle + 0.8) + 4 * Math.sin(4 * angle);
    out.set(Math.cos(angle) * r * 1.28, 0, Math.sin(angle) * r * 0.98);
    return out;
  }

  buildSky() {
    this.buildSkyDome([
      [0, '#7ec8ff'],
      [0.32, '#b6e4ff'],
      [0.55, '#ffe2f3'],
      [0.72, '#ffd0e6'],
      [0.88, '#fff0d4'],
      [1, '#ffe4ef']
    ]);
    const sun = new THREE.Sprite(new THREE.SpriteMaterial({
      map: makeGlowTexture(), color: 0xfff3c4, transparent: true, opacity: 0.88,
      depthWrite: false, fog: false, blending: THREE.AdditiveBlending, toneMapped: false
    }));
    sun.position.set(-260, 220, -360);
    sun.scale.set(170, 170, 1);
    this.group.add(sun);
  }

  buildGumdrops() {
    const rand = seededTrack(31021);
    const count = 30;
    const geo = new THREE.SphereGeometry(1, 14, 9, 0, Math.PI * 2, 0, Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.02 });
    const drops = new THREE.InstancedMesh(geo, mat, count);
    const palette = [0xff9ecb, 0x9fe6d0, 0xc6b3ff, 0xffe38f, 0x9fd4ff, 0xffb59e];
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const position = new THREE.Vector3();

    for (let i = 0; i < count; i++) {
      const index = Math.floor(((i + rand() * 0.6) / count) * SAMPLES) % SAMPLES;
      const s = this.samples[index];
      const side = i % 2 === 0 ? 1 : -1;
      const offset = (28 + rand() * 46) * side;
      const size = 2.6 + rand() * 4.2;
      position.set(s.x + s.nx * offset, 0, s.z + s.nz * offset);
      quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2);
      scale.set(size, size * (0.8 + rand() * 0.3), size);
      matrix.compose(position, quat, scale);
      drops.setMatrixAt(i, matrix);
      color.setHex(palette[Math.floor(rand() * palette.length)]);
      drops.setColorAt(i, color);
    }
    drops.instanceMatrix.needsUpdate = true;
    if (drops.instanceColor) drops.instanceColor.needsUpdate = true;
    drops.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    this.group.add(drops);
  }

  buildClouds() {
    const rand = seededTrack(8841);
    const clusterCount = 14;
    const perCluster = 3;
    const geo = new THREE.SphereGeometry(1, 10, 8);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
    const clouds = new THREE.InstancedMesh(geo, mat, clusterCount * perCluster);
    const palette = [0xffffff, 0xffe6f4, 0xfff3fb, 0xe8f4ff];
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const position = new THREE.Vector3();
    let idx = 0;

    for (let c = 0; c < clusterCount; c++) {
      const angle = rand() * Math.PI * 2;
      const radius = 120 + rand() * 300;
      const bx = Math.cos(angle) * radius;
      const bz = Math.sin(angle) * radius;
      const by = 30 + rand() * 40;
      const baseColor = palette[Math.floor(rand() * palette.length)];
      for (let b = 0; b < perCluster; b++) {
        const size = 7 + rand() * 8;
        position.set(bx + (rand() - 0.5) * 15, by + (rand() - 0.5) * 4, bz + (rand() - 0.5) * 15);
        quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2);
        scale.set(size, size * 0.55, size);
        matrix.compose(position, quat, scale);
        clouds.setMatrixAt(idx, matrix);
        color.setHex(baseColor);
        clouds.setColorAt(idx, color);
        idx++;
      }
    }
    clouds.instanceMatrix.needsUpdate = true;
    if (clouds.instanceColor) clouds.instanceColor.needsUpdate = true;
    clouds.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    this.group.add(clouds);
  }

  buildCandyCanes() {
    const rand = seededTrack(50517);
    const count = 46;
    const geo = new THREE.CylinderGeometry(0.32, 0.36, 7.4, 8);
    geo.translate(0, 3.7, 0);
    const texture = makeCandyCaneTexture();
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(1, 4);
    const mat = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.42, metalness: 0.04 });
    const canes = new THREE.InstancedMesh(geo, mat, count);
    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const position = new THREE.Vector3();

    for (let i = 0; i < count; i++) {
      const index = Math.floor((i / count) * SAMPLES) % SAMPLES;
      const s = this.samples[(index + 3) % SAMPLES];
      const side = i % 2 === 0 ? 1 : -1;
      const offset = (ROAD_HALF_WIDTH + 4.8 + (i % 3) * 0.9) * side;
      position.set(s.x + s.nx * offset, 0, s.z + s.nz * offset);
      quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2);
      scale.set(1, 0.85 + rand() * 0.3, 1);
      matrix.compose(position, quat, scale);
      canes.setMatrixAt(i, matrix);
    }
    canes.instanceMatrix.needsUpdate = true;
    canes.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    this.group.add(canes);
  }

  buildLollipops() {
    const rand = seededTrack(6803);
    const spots = [46, 168, 292, 414, 532, 654];
    const stickGeo = new THREE.CylinderGeometry(0.17, 0.22, 5.4, 6);
    stickGeo.translate(0, 2.7, 0);
    const stickMat = new THREE.MeshStandardMaterial({ color: 0xfff8ec, roughness: 0.65 });
    const discGeo = new THREE.CircleGeometry(2.3, 28);
    const discMat = new THREE.MeshBasicMaterial({
      map: makeLollipopTexture(), side: THREE.DoubleSide, toneMapped: false
    });

    for (let i = 0; i < spots.length; i++) {
      const s = this.samples[(spots[i] + SAMPLES) % SAMPLES];
      const side = i % 2 === 0 ? 1 : -1;
      const offset = (ROAD_HALF_WIDTH + 11 + rand() * 10) * side;
      const group = new THREE.Group();
      group.position.set(s.x + s.nx * offset, 0, s.z + s.nz * offset);
      group.rotation.y = Math.atan2(-s.tx, -s.tz) + (rand() - 0.5) * 0.4;
      const stick = new THREE.Mesh(stickGeo, stickMat);
      group.add(stick);
      const disc = new THREE.Mesh(discGeo, discMat);
      disc.position.y = 5.9;
      disc.scale.setScalar(0.95 + rand() * 0.35);
      group.add(disc);
      this.group.add(group);
    }
  }

  buildCakeTowers() {
    const tiers = [
      new THREE.MeshStandardMaterial({ color: 0xff8fc4, roughness: 0.55 }),
      new THREE.MeshStandardMaterial({ color: 0xfff0d8, roughness: 0.55 }),
      new THREE.MeshStandardMaterial({ color: 0xc9abff, roughness: 0.55 })
    ];
    const cherryMat = new THREE.MeshStandardMaterial({ color: 0xff5d8a, roughness: 0.35, metalness: 0.05 });
    const candleMat = new THREE.MeshStandardMaterial({ color: 0xfffbff, roughness: 0.5 });
    const geos = [
      new THREE.CylinderGeometry(4.1, 4.4, 2.2, 20),
      new THREE.CylinderGeometry(3.1, 3.3, 1.9, 18),
      new THREE.CylinderGeometry(2.1, 2.25, 1.6, 16)
    ];
    const cherryGeo = new THREE.SphereGeometry(0.55, 10, 8);
    const candleGeo = new THREE.CylinderGeometry(0.12, 0.12, 1.3, 6);
    const spots = [
      { index: 110, side: 1, tint: 0 },
      { index: 408, side: -1, tint: 1 },
      { index: 604, side: 1, tint: 2 }
    ];

    for (const { index, side, tint } of spots) {
      const s = this.samples[(index + SAMPLES) % SAMPLES];
      const group = new THREE.Group();
      const offset = 40 * side;
      group.position.set(s.x + s.nx * offset, 0, s.z + s.nz * offset);
      group.rotation.y = Math.atan2(s.tx, s.tz);
      const yLevels = [1.1, 3.05, 4.75];
      for (let t = 0; t < 3; t++) {
        const tier = new THREE.Mesh(geos[t], tiers[(tint + t) % 3]);
        tier.position.y = yLevels[t];
        group.add(tier);
      }
      const cherry = new THREE.Mesh(cherryGeo, cherryMat);
      cherry.position.y = 5.85;
      group.add(cherry);
      const candle = new THREE.Mesh(candleGeo, candleMat);
      candle.position.y = 6.8;
      group.add(candle);
      this.group.add(group);
    }
  }

  buildSprinkles() {
    const count = Math.max(30, Math.round(210 * particleScale()));
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const speeds = new Float32Array(count);
    const phases = new Float32Array(count);
    const palette = [
      [1.0, 0.62, 0.82],
      [1.0, 0.89, 0.54],
      [0.62, 0.9, 0.82],
      [0.75, 0.83, 1.0],
      [0.82, 0.72, 1.0],
      [1.0, 0.97, 0.98]
    ];
    const rand = seededTrack(7127);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (rand() - 0.5) * 120;
      positions[i * 3 + 1] = 0.4 + rand() * 24;
      positions[i * 3 + 2] = (rand() - 0.5) * 120;
      speeds[i] = 1.2 + rand() * 2.0;
      phases[i] = rand() * Math.PI * 2;
      const col = palette[Math.floor(rand() * palette.length)];
      colors[i * 3] = col[0];
      colors[i * 3 + 1] = col[1];
      colors[i * 3 + 2] = col[2];
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.9, map: makeSprinkleTexture(), vertexColors: true,
      transparent: true, opacity: 0.95, depthWrite: false,
      alphaTest: 0.02, sizeAttenuation: true, toneMapped: false
    });
    this.sprinkles = new THREE.Points(geo, mat);
    this.sprinkles.frustumCulled = false;
    this.sprinklePositions = positions;
    this.sprinkleSpeeds = speeds;
    this.sprinklePhases = phases;
    this.sprinkleCount = count;
    this.group.add(this.sprinkles);
  }

  update(dt, focusX = 0, focusZ = 0) {
    super.update(dt, focusX, focusZ);
    if (!this.sprinkles || !this.particlesEnabled) return;
    const positions = this.sprinklePositions;
    const range = 58;
    for (let i = 0; i < this.sprinkleCount; i++) {
      const p = i * 3;
      positions[p] += Math.sin(this.time * 0.8 + this.sprinklePhases[i]) * dt * 2.8 + dt * 0.9;
      positions[p + 1] -= this.sprinkleSpeeds[i] * dt;
      positions[p + 2] += Math.cos(this.time * 0.6 + this.sprinklePhases[i]) * dt * 2.2;
      if (positions[p + 1] < 0.15) positions[p + 1] += 24;
      while (positions[p] - focusX > range) positions[p] -= range * 2;
      while (positions[p] - focusX < -range) positions[p] += range * 2;
      while (positions[p + 2] - focusZ > range) positions[p + 2] -= range * 2;
      while (positions[p + 2] - focusZ < -range) positions[p + 2] += range * 2;
    }
    this.sprinkles.geometry.attributes.position.needsUpdate = true;
  }
}

// ----------------------------------------------------------- Cosmic Highway

export class CosmicHighwayTrack extends TrackBase {
  constructor() {
    super({
      id: 'cosmic-highway',
      name: 'Cosmic Highway',
      theme: {
        background: 0x050218,
        fogColor: 0x0a0626,
        fogDensity: 0.0016,
        ambient: { color: 0x8b98ff, intensity: 0.9 },
        key: { color: 0xbfe4ff, intensity: 1.85, position: [30, 60, 20] },
        rim: { color: 0xff6fd8, intensity: 1.05, position: [-35, 25, -30] }
      }
    });
    this.planets = [];
    this.buildSky();
    this.buildRoad({
      texture: makeCosmicRoadTexture(),
      roughness: 0.42, metalness: 0.55,
      emissive: 0x33307a, emissiveIntensity: 0.5
    });
    this.buildCurbs({
      texture: makeCosmicCurbTexture(),
      roughness: 0.4, metalness: 0.5,
      emissive: 0x1a4a7a, emissiveIntensity: 0.65
    });
    this.buildDeck();
    this.buildRails();
    this.buildSupports();
    this.buildStars();
    this.buildNebula();
    this.buildPlanets();
    this.buildAsteroids();
    this.buildStardust();
    this.buildStartGate({
      name: t('C O S M I C   H I G H W A Y'),
      fontSize: 44,
      bannerBg: '#0d0a2e',
      bannerTextColor: '#e8f6ff',
      glowColor: '#5fe6ff',
      strokeColor: 'rgba(255, 111, 216, 0.9)',
      postColor: 0x2a2460,
      beamColor: 0x14103a,
      stripColor: 0x5fe6ff
    });
  }

  // Orbital highway with sweeping hills that climb into the starfield.
  pointAt(angle, out = new THREE.Vector3()) {
    const r = 118 + 16 * Math.sin(2 * angle + 0.2) + 12 * Math.cos(3 * angle - 0.9) + 5 * Math.sin(4 * angle + 0.5);
    const y = 26 + 6 * Math.sin(2 * angle + 0.7) + 3 * Math.sin(3 * angle - 0.3) + 1.5 * Math.sin(4 * angle + 1.2);
    out.set(Math.cos(angle) * r * 1.32, y, Math.sin(angle) * r * 1.02);
    return out;
  }

  buildSky() {
    this.buildSkyDome([
      [0, '#03010f'],
      [0.4, '#0b0830'],
      [0.68, '#22135c'],
      [0.84, '#4a2280'],
      [1, '#120a30']
    ]);
  }

  buildDeck() {
    const inner = ROAD_HALF_WIDTH + CURB_WIDTH;
    const outer = ROAD_HALF_WIDTH + 10.6;
    const texture = makeCosmicDeckTexture();
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    const mat = new THREE.MeshStandardMaterial({
      map: texture, roughness: 0.55, metalness: 0.55,
      emissive: 0x161a52, emissiveIntensity: 0.45, side: THREE.DoubleSide
    });
    for (const side of [1, -1]) {
      const geo = this.buildLateralRibbon(inner, outer, -0.015, side, 9);
      this.group.add(new THREE.Mesh(geo, mat));
    }
  }

  buildRails() {
    const outer = ROAD_HALF_WIDTH + 10.6;
    const edgeCyan = new THREE.MeshBasicMaterial({ color: 0x7de8ff, side: THREE.DoubleSide, toneMapped: false });
    const edgePink = new THREE.MeshBasicMaterial({ color: 0xff6fd8, side: THREE.DoubleSide, toneMapped: false });
    const wallCyan = new THREE.MeshBasicMaterial({
      color: 0x5fe6ff, transparent: true, opacity: 0.3, side: THREE.DoubleSide,
      depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
    });
    const wallPink = new THREE.MeshBasicMaterial({
      color: 0xff6fd8, transparent: true, opacity: 0.28, side: THREE.DoubleSide,
      depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
    });

    for (const side of [1, -1]) {
      const strip = new THREE.Mesh(
        this.buildLateralRibbon(outer - 0.42, outer, 0.03, side, 5),
        side > 0 ? edgeCyan : edgePink
      );
      this.group.add(strip);
      this.group.add(this.buildBarrier(outer, 1.5, side, side > 0 ? wallCyan : wallPink));
    }
  }

  buildBarrier(offset, height, sideSign, material) {
    const positions = [];
    const uvs = [];
    const indices = [];
    for (let i = 0; i <= SAMPLES; i++) {
      const s = this.samples[i % SAMPLES];
      const base = (s.y ?? 0) + 0.04;
      const lat = offset * sideSign;
      const px = s.x + s.nx * lat;
      const pz = s.z + s.nz * lat;
      positions.push(px, base, pz);
      positions.push(px, base + height, pz);
      const u = i === SAMPLES ? this.length / 8 : s.distance / 8;
      uvs.push(u, 0, u, 1);
    }
    for (let i = 0; i < SAMPLES; i++) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, material);
  }

  buildSupports() {
    const step = 12;
    const count = Math.floor(SAMPLES / step);
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x1b2352, roughness: 0.35, metalness: 0.7,
      emissive: 0x0b1236, emissiveIntensity: 0.5
    });
    const beams = new THREE.InstancedMesh(geo, mat, count);
    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3(47, 0.5, 1.2);
    const position = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const s = this.samples[(i * step) % SAMPLES];
      position.set(s.x, (s.y ?? 0) - 0.95, s.z);
      quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(s.tx, s.tz));
      matrix.compose(position, quat, scale);
      beams.setMatrixAt(i, matrix);
    }
    beams.instanceMatrix.needsUpdate = true;
    beams.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    this.group.add(beams);
  }

  buildStars() {
    const rand = seededTrack(9917);
    const count = Math.max(180, Math.round(900 * particleScale()));
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const palette = [
      [1.0, 1.0, 1.0],
      [0.68, 0.86, 1.0],
      [1.0, 0.74, 0.9],
      [0.82, 0.78, 1.0],
      [1.0, 0.93, 0.78]
    ];
    for (let i = 0; i < count; i++) {
      const angle = rand() * Math.PI * 2;
      const radius = 380 + rand() * 480;
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = -120 + rand() * 520;
      positions[i * 3 + 2] = Math.sin(angle) * radius;
      const col = palette[Math.floor(rand() * palette.length)];
      const bright = 0.65 + rand() * 0.35;
      colors[i * 3] = col[0] * bright;
      colors[i * 3 + 1] = col[1] * bright;
      colors[i * 3 + 2] = col[2] * bright;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.stars = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 2.4, vertexColors: true, transparent: true, opacity: 0.95,
      depthWrite: false, sizeAttenuation: true, fog: false, toneMapped: false
    }));
    this.group.add(this.stars);
  }

  buildNebula() {
    const tex = makeGlowTexture();
    const specs = [
      [0x7a5cff, 420, 220, -520, 420, 0.22],
      [0xff5fc8, -460, 180, -380, 360, 0.18],
      [0x4fd8ff, 380, 120, 520, 400, 0.2],
      [0x9d6cff, -420, 260, 460, 380, 0.17],
      [0x5f8cff, 0, -60, -620, 500, 0.16],
      [0xff8fd0, 120, 40, 640, 340, 0.14]
    ];
    for (const [color, x, y, z, size, opacity] of specs) {
      const mat = new THREE.SpriteMaterial({
        map: tex, color, transparent: true, opacity, depthWrite: false,
        blending: THREE.AdditiveBlending, fog: false, toneMapped: false
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(x, y, z);
      sprite.scale.set(size, size, 1);
      this.group.add(sprite);
    }
  }

  buildPlanets() {
    const specs = [
      { pos: [310, 175, -430], radius: 38, color: 0x7c6cff, emissive: 0x23165c, ring: true, spin: 0.018 },
      { pos: [-365, 125, 330], radius: 18, color: 0xff8fd0, emissive: 0x5a1c44, ring: false, spin: -0.03 },
      { pos: [120, 270, 520], radius: 26, color: 0x62e0ff, emissive: 0x144a5e, ring: false, spin: 0.025 }
    ];
    for (const spec of specs) {
      const group = new THREE.Group();
      group.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
      group.userData.spin = spec.spin;
      const mat = new THREE.MeshStandardMaterial({
        color: spec.color, roughness: 0.85, metalness: 0.1,
        emissive: spec.emissive, emissiveIntensity: 0.65, fog: false
      });
      const sphere = new THREE.Mesh(new THREE.SphereGeometry(spec.radius, 24, 18), mat);
      group.add(sphere);
      if (spec.ring) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(spec.radius * 1.75, spec.radius * 0.09, 8, 64),
          new THREE.MeshBasicMaterial({ color: 0xa8f4ff, transparent: true, opacity: 0.55, fog: false, toneMapped: false })
        );
        ring.rotation.x = Math.PI / 2 + 0.35;
        ring.rotation.y = 0.3;
        group.add(ring);
      }
      this.group.add(group);
      this.planets.push(group);
    }
  }

  buildAsteroids() {
    const rand = seededTrack(4417);
    const count = 80;
    const geo = new THREE.IcosahedronGeometry(1, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.95, metalness: 0.1, flatShading: true
    });
    const rocks = new THREE.InstancedMesh(geo, mat, count);
    const palette = [0x6a6488, 0x55506e, 0x8a6f86, 0x4a587c, 0x7a6480];
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const position = new THREE.Vector3();

    for (let i = 0; i < count; i++) {
      const angle = rand() * Math.PI * 2;
      const radius = 260 + rand() * 230;
      position.set(Math.cos(angle) * radius, 6 + rand() * 84, Math.sin(angle) * radius);
      quat.setFromEuler(new THREE.Euler(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI));
      const size = 1.4 + rand() * 3.6;
      scale.set(size * (0.7 + rand() * 0.6), size * (0.7 + rand() * 0.6), size * (0.7 + rand() * 0.6));
      matrix.compose(position, quat, scale);
      rocks.setMatrixAt(i, matrix);
      color.setHex(palette[Math.floor(rand() * palette.length)]);
      rocks.setColorAt(i, color);
    }
    rocks.instanceMatrix.needsUpdate = true;
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    rocks.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    this.group.add(rocks);
  }

  buildStardust() {
    const count = Math.max(30, Math.round(230 * particleScale()));
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const palette = [
      [0.62, 0.96, 1.0],
      [1.0, 0.62, 0.88],
      [0.78, 0.72, 1.0],
      [1.0, 0.96, 1.0]
    ];
    const rand = seededTrack(3361);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (rand() - 0.5) * 110;
      positions[i * 3 + 1] = (rand() - 0.5) * 40;
      positions[i * 3 + 2] = (rand() - 0.5) * 110;
      phases[i] = rand() * Math.PI * 2;
      const col = palette[Math.floor(rand() * palette.length)];
      colors[i * 3] = col[0];
      colors[i * 3 + 1] = col[1];
      colors[i * 3 + 2] = col[2];
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.85, map: makeGlowTexture(), vertexColors: true,
      transparent: true, opacity: 0.85, depthWrite: false,
      blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false
    });
    this.stardust = new THREE.Points(geo, mat);
    this.stardust.frustumCulled = false;
    this.stardustPositions = positions;
    this.stardustPhases = phases;
    this.stardustCount = count;
    this.group.add(this.stardust);
  }

  update(dt, focusX = 0, focusZ = 0, focusY = 0) {
    super.update(dt, focusX, focusZ);
    if (this.stars) this.stars.rotation.y += dt * 0.004;
    for (const planet of this.planets) {
      planet.rotation.y += (planet.userData.spin ?? 0) * dt;
    }
    if (!this.stardust || !this.particlesEnabled) return;
    const positions = this.stardustPositions;
    const rangeXZ = 55;
    const rangeY = 20;
    for (let i = 0; i < this.stardustCount; i++) {
      const p = i * 3;
      positions[p] += Math.sin(this.time * 0.8 + this.stardustPhases[i]) * dt * 1.6;
      positions[p + 1] += Math.cos(this.time * 0.6 + this.stardustPhases[i] * 1.3) * dt * 1.1;
      positions[p + 2] += Math.cos(this.time * 0.7 + this.stardustPhases[i] * 0.7) * dt * 1.4;
      while (positions[p] - focusX > rangeXZ) positions[p] -= rangeXZ * 2;
      while (positions[p] - focusX < -rangeXZ) positions[p] += rangeXZ * 2;
      while (positions[p + 1] - focusY > rangeY) positions[p + 1] -= rangeY * 2;
      while (positions[p + 1] - focusY < -rangeY) positions[p + 1] += rangeY * 2;
      while (positions[p + 2] - focusZ > rangeXZ) positions[p + 2] -= rangeXZ * 2;
      while (positions[p + 2] - focusZ < -rangeXZ) positions[p + 2] += rangeXZ * 2;
    }
    this.stardust.geometry.attributes.position.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ factory

export function createTrack(id) {
  if (id === 'sakura-valley') return new SakuraTrack();
  if (id === 'clockwork-factory') return new ClockworkTrack();
  if (id === 'candy-wonderland') return new CandyWonderlandTrack();
  if (id === 'cosmic-highway') return new CosmicHighwayTrack();
  return new NeonTrack();
}

// ---------------------------------------------------------------- utilities

function seededTrack(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeRoadTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // asphalt
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#1d1730');
  grad.addColorStop(0.5, '#221a38');
  grad.addColorStop(1, '#1d1730');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);

  // grain
  const rand = seededTrack(1337);
  for (let i = 0; i < 2600; i++) {
    const g = 30 + Math.floor(rand() * 40);
    ctx.fillStyle = `rgba(${g},${g - 6},${g + 24},${0.25 + rand() * 0.35})`;
    ctx.fillRect(rand() * 128, rand() * 256, 1.6, 1.6);
  }

  // edge lines
  ctx.fillStyle = 'rgba(230, 235, 255, 0.9)';
  ctx.fillRect(0, 8, 128, 5);
  ctx.fillRect(0, 243, 128, 5);

  // dashed centre line, running along the road (canvas x maps to distance)
  ctx.fillStyle = 'rgba(255, 95, 214, 0.55)';
  for (let x = 0; x < 128; x += 64) {
    ctx.fillRect(x, 124, 32, 6);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function makeCurbTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f4f0ff';
  ctx.fillRect(0, 0, 128, 32);
  ctx.fillStyle = '#ff2f6e';
  ctx.fillRect(0, 0, 64, 32);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeNeonGroundTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0b0618';
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = 'rgba(120, 70, 200, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 62, 62);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeSakuraRoadTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#3a2d40');
  grad.addColorStop(0.5, '#453548');
  grad.addColorStop(1, '#3a2d40');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);

  const rand = seededTrack(2281);
  for (let i = 0; i < 2200; i++) {
    const g = 46 + Math.floor(rand() * 46);
    ctx.fillStyle = `rgba(${g + 18},${g},${g + 22},${0.22 + rand() * 0.3})`;
    ctx.fillRect(rand() * 128, rand() * 256, 1.6, 1.6);
  }
  // Fallen petals scattered along the stone road.
  for (let i = 0; i < 26; i++) {
    const px = rand() * 128;
    const py = rand() * 256;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rand() * Math.PI);
    ctx.fillStyle = rand() < 0.5 ? 'rgba(255, 190, 214, 0.55)' : 'rgba(255, 228, 238, 0.5)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 5.5, 2.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = 'rgba(255, 237, 242, 0.92)';
  ctx.fillRect(0, 8, 128, 5);
  ctx.fillRect(0, 243, 128, 5);
  ctx.fillStyle = 'rgba(255, 158, 196, 0.6)';
  for (let x = 0; x < 128; x += 64) {
    ctx.fillRect(x, 124, 32, 6);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function makeSakuraCurbTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff2e8';
  ctx.fillRect(0, 0, 128, 32);
  ctx.fillStyle = '#e8557d';
  ctx.fillRect(0, 0, 64, 32);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeSakuraGroundTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#4c6644';
  ctx.fillRect(0, 0, 64, 64);
  const rand = seededTrack(8823);
  for (let i = 0; i < 160; i++) {
    const shade = 62 + Math.floor(rand() * 42);
    ctx.fillStyle = `rgba(${shade - 24},${shade + 42},${shade - 32},${0.28 + rand() * 0.3})`;
    ctx.fillRect(rand() * 64, rand() * 64, 2, 2);
  }
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = rand() < 0.5 ? 'rgba(255, 190, 214, 0.55)' : 'rgba(255, 226, 236, 0.45)';
    ctx.beginPath();
    ctx.ellipse(rand() * 64, rand() * 64, 3, 1.6, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makePetalTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.translate(32, 32);
  const grad = ctx.createLinearGradient(0, -24, 0, 24);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(1, 'rgba(255, 232, 242, 0.95)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, -24);
  ctx.bezierCurveTo(22, -12, 20, 12, 0, 25);
  ctx.bezierCurveTo(-20, 12, -22, -12, 0, -24);
  ctx.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeClockworkRoadTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#2b1e15');
  grad.addColorStop(0.5, '#38261a');
  grad.addColorStop(1, '#2b1e15');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);

  // Iron plate seams and rivets.
  ctx.strokeStyle = 'rgba(12, 7, 4, 0.65)';
  ctx.lineWidth = 2;
  for (let y = 0; y <= 256; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(128, y);
    ctx.stroke();
  }
  for (let y = 0; y < 256; y += 64) {
    const offset = ((y / 64) % 2) * 64;
    for (let x = offset; x <= 128; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 64);
      ctx.stroke();
    }
  }
  ctx.fillStyle = 'rgba(255, 199, 120, 0.35)';
  for (let y = 10; y < 256; y += 32) {
    for (let x = 10; x < 128; x += 32) {
      ctx.beginPath();
      ctx.arc(x, y, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = 'rgba(255, 217, 160, 0.85)';
  ctx.fillRect(0, 8, 128, 5);
  ctx.fillRect(0, 243, 128, 5);
  ctx.fillStyle = 'rgba(255, 179, 71, 0.6)';
  for (let x = 0; x < 128; x += 64) {
    ctx.fillRect(x, 124, 32, 6);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function makeClockworkCurbTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffb23e';
  ctx.fillRect(0, 0, 128, 32);
  ctx.fillStyle = '#1c140e';
  for (let x = 0; x < 128; x += 32) {
    ctx.fillRect(x, 0, 16, 32);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeClockworkGroundTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1d1410';
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = 'rgba(92, 58, 34, 0.6)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 62, 62);
  ctx.strokeStyle = 'rgba(60, 38, 22, 0.55)';
  ctx.beginPath();
  ctx.moveTo(32, 0);
  ctx.lineTo(32, 64);
  ctx.stroke();
  const rand = seededTrack(5063);
  for (let i = 0; i < 36; i++) {
    ctx.fillStyle = `rgba(120, 78, 44, ${0.18 + rand() * 0.22})`;
    ctx.fillRect(rand() * 64, rand() * 64, 2, 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeGearGeometry(outer, teeth, depth) {
  const shape = new THREE.Shape();
  const inner = outer * 0.78;
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const pts = [
      [Math.cos(a0) * inner, Math.sin(a0) * inner],
      [Math.cos(a0 + step * 0.22) * outer, Math.sin(a0 + step * 0.22) * outer],
      [Math.cos(a0 + step * 0.5) * outer, Math.sin(a0 + step * 0.5) * outer],
      [Math.cos(a0 + step * 0.72) * inner, Math.sin(a0 + step * 0.72) * inner]
    ];
    for (let j = 0; j < pts.length; j++) {
      if (i === 0 && j === 0) shape.moveTo(pts[j][0], pts[j][1]);
      else shape.lineTo(pts[j][0], pts[j][1]);
    }
  }
  shape.closePath();

  const hubHole = new THREE.Path();
  hubHole.absarc(0, 0, outer * 0.2, 0, Math.PI * 2, true);
  shape.holes.push(hubHole);

  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const hole = new THREE.Path();
    hole.absarc(Math.cos(a) * outer * 0.48, Math.sin(a) * outer * 0.48, outer * 0.16, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 6 });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

// --------------------------------------------------- candy textures

function makeCandyRoadTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#4a2b38');
  grad.addColorStop(0.5, '#5a3344');
  grad.addColorStop(1, '#4a2b38');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);

  const rand = seededTrack(7741);
  for (let i = 0; i < 1700; i++) {
    const g = 60 + Math.floor(rand() * 46);
    ctx.fillStyle = `rgba(${g + 28},${g},${g + 18},${0.2 + rand() * 0.28})`;
    ctx.fillRect(rand() * 128, rand() * 256, 1.8, 1.8);
  }
  const sprinkleColors = ['#ff9ecf', '#ffe38a', '#9fe6d0', '#bfd4ff', '#ffffff'];
  for (let i = 0; i < 64; i++) {
    ctx.save();
    ctx.translate(rand() * 128, rand() * 256);
    ctx.rotate(rand() * Math.PI);
    ctx.fillStyle = sprinkleColors[Math.floor(rand() * sprinkleColors.length)];
    ctx.fillRect(-4, -1.4, 8, 2.8);
    ctx.restore();
  }
  ctx.fillStyle = 'rgba(255, 244, 250, 0.95)';
  ctx.fillRect(0, 8, 128, 5);
  ctx.fillRect(0, 243, 128, 5);
  ctx.fillStyle = 'rgba(255, 192, 224, 0.85)';
  for (let x = 0; x < 128; x += 64) {
    ctx.fillRect(x, 124, 32, 6);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function makeCandyCurbTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff6fa';
  ctx.fillRect(0, 0, 128, 32);
  ctx.fillStyle = '#ff6fa5';
  ctx.fillRect(0, 0, 64, 32);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeCandyGroundTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#9fd8b4';
  ctx.fillRect(0, 0, 64, 64);
  const rand = seededTrack(6119);
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = rand() < 0.5 ? 'rgba(190, 238, 208, 0.4)' : 'rgba(255, 226, 240, 0.35)';
    ctx.beginPath();
    ctx.ellipse(rand() * 64, rand() * 64, 10 + rand() * 14, 6 + rand() * 9, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  const sprinkleColors = ['#ff9ecf', '#ffe38a', '#9fe6d0', '#bfd4ff', '#ffffff', '#c6b3ff'];
  for (let i = 0; i < 26; i++) {
    ctx.save();
    ctx.translate(rand() * 64, rand() * 64);
    ctx.rotate(rand() * Math.PI);
    ctx.fillStyle = sprinkleColors[Math.floor(rand() * sprinkleColors.length)];
    ctx.fillRect(-3, -1.2, 6, 2.4);
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeCandyCaneTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff7fb';
  ctx.fillRect(0, 0, 64, 64);
  ctx.save();
  ctx.translate(32, 32);
  ctx.rotate(-Math.PI / 4);
  ctx.fillStyle = '#ff4f7d';
  for (let x = -96; x < 96; x += 24) {
    ctx.fillRect(x, -96, 12, 192);
  }
  ctx.restore();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeLollipopTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.translate(64, 64);
  const wedges = 12;
  for (let i = 0; i < wedges; i++) {
    const style = i % 4;
    ctx.fillStyle = style === 0 || style === 2 ? '#ff7eb6' : style === 1 ? '#fff4fb' : '#8fe0d0';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 62, (i / wedges) * Math.PI * 2, ((i + 1) / wedges) * Math.PI * 2);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#fff4fb';
  ctx.beginPath();
  ctx.arc(0, 0, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ff9ecf';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, 0, 61, 0, Math.PI * 2);
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeSprinkleTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.translate(32, 32);
  ctx.rotate(-0.5);
  const grad = ctx.createLinearGradient(0, -9, 0, 9);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(1, 'rgba(245, 232, 240, 0.95)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(-15, -8);
  ctx.lineTo(15, -8);
  ctx.arc(15, 0, 8, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(-15, 8);
  ctx.arc(-15, 0, 8, Math.PI / 2, Math.PI * 1.5);
  ctx.closePath();
  ctx.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// --------------------------------------------------- cosmic textures

function makeCosmicRoadTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#11102e');
  grad.addColorStop(0.5, '#1b1850');
  grad.addColorStop(1, '#11102e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);

  const rand = seededTrack(5241);
  for (let i = 0; i < 70; i++) {
    const alpha = 0.25 + rand() * 0.5;
    ctx.fillStyle = `rgba(${180 + Math.floor(rand() * 70)},${200 + Math.floor(rand() * 55)},255,${alpha})`;
    ctx.fillRect(rand() * 128, rand() * 256, 1.4, 1.4);
  }
  ctx.strokeStyle = 'rgba(105, 130, 235, 0.18)';
  ctx.lineWidth = 2;
  for (let y = 0; y <= 256; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(128, y);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(200, 246, 255, 0.95)';
  ctx.fillRect(0, 8, 128, 5);
  ctx.fillRect(0, 243, 128, 5);
  ctx.fillStyle = 'rgba(255, 111, 216, 0.85)';
  for (let x = 0; x < 128; x += 64) {
    ctx.fillRect(x, 124, 32, 6);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function makeCosmicCurbTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#e8fcff';
  ctx.fillRect(0, 0, 128, 32);
  ctx.fillStyle = '#ff4fd8';
  ctx.fillRect(0, 0, 64, 32);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeCosmicDeckTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#141a3a';
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = 'rgba(64, 92, 190, 0.55)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 62, 62);
  const rand = seededTrack(8831);
  for (let i = 0; i < 10; i++) {
    ctx.fillStyle = `rgba(${150 + Math.floor(rand() * 90)},190,255,${0.25 + rand() * 0.35})`;
    ctx.fillRect(rand() * 64, rand() * 64, 1.3, 1.3);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
