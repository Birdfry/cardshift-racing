// Small visual-effect helpers shared by the scenes: soft radial textures and a
// tiny pooled particle system (one Points draw call, preallocated buffers).

import * as THREE from 'three';

export function makeGlowTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.65)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function makeRingTexture(inner = 0.72) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(inner * 0.86, 'rgba(255,255,255,0)');
  g.addColorStop(inner, 'rgba(255,255,255,0.95)');
  g.addColorStop(inner + 0.06, 'rgba(255,255,255,0.25)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/// A white-on-transparent sprite for one card's racing trail. Particle colours
/// tint the white shape, so a single texture works in any card palette.
export function makeTrailTexture(style = 'cloud') {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.translate(size / 2, size / 2);
  ctx.fillStyle = '#ffffff';

  if (style === 'gear') {
    for (let i = 0; i < 8; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 4);
      ctx.fillRect(-4, -28, 8, 12);
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(0, 0, 21, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(0, 0, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  } else if (style === 'petal') {
    ctx.beginPath();
    ctx.moveTo(0, -25);
    ctx.bezierCurveTo(24, -12, 22, 12, 0, 26);
    ctx.bezierCurveTo(-22, 12, -24, -12, 0, -25);
    ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.ellipse(0, 1, 4, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  } else if (style === 'paper') {
    ctx.beginPath();
    ctx.moveTo(-26, 8);
    ctx.lineTo(26, -20);
    ctx.lineTo(8, 24);
    ctx.lineTo(0, 4);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.moveTo(-26, 8);
    ctx.lineTo(0, 4);
    ctx.lineTo(8, 24);
    ctx.closePath();
    ctx.fill();
  } else if (style === 'shard') {
    ctx.beginPath();
    ctx.moveTo(0, -30);
    ctx.lineTo(9, -6);
    ctx.lineTo(28, 0);
    ctx.lineTo(9, 6);
    ctx.lineTo(0, 30);
    ctx.lineTo(-9, 6);
    ctx.lineTo(-28, 0);
    ctx.lineTo(-9, -6);
    ctx.closePath();
    ctx.fill();
  } else if (style === 'bubble') {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, 21, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-8, -9, 5, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Cloud puff
    ctx.beginPath();
    ctx.arc(-15, 6, 13, 0, Math.PI * 2);
    ctx.arc(0, -6, 17, 0, Math.PI * 2);
    ctx.arc(17, 5, 14, 0, Math.PI * 2);
    ctx.arc(0, 10, 17, 0, Math.PI * 2);
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/// A fixed-capacity pool of additive sparkle particles, drawn as ONE Points
/// object. Dead particles sit far below the world with zero colour.
export class ParticlePool {
  constructor(max = 140, { size = 0.5, blending = THREE.AdditiveBlending, texture = null } = {}) {
    this.max = max;
    this.positions = new Float32Array(max * 3);
    this.colors = new Float32Array(max * 3);
    this.base = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.gravity = new Float32Array(max);
    this.cursor = 0;

    for (let i = 0; i < max; i++) {
      this.positions[i * 3 + 1] = -1000;
    }

    const geometry = new THREE.BufferGeometry();
    this.positionAttr = new THREE.BufferAttribute(this.positions, 3);
    this.positionAttr.setUsage(THREE.DynamicDrawUsage);
    this.colorAttr = new THREE.BufferAttribute(this.colors, 3);
    this.colorAttr.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.positionAttr);
    geometry.setAttribute('color', this.colorAttr);

    this.material = new THREE.PointsMaterial({
      size,
      map: texture ?? makeGlowTexture(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending,
      sizeAttenuation: true,
      toneMapped: false
    });

    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
  }

  spawn(x, y, z, vx, vy, vz, r, g, b, life = 0.6, gravity = 0) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const p = i * 3;
    this.positions[p] = x;
    this.positions[p + 1] = y;
    this.positions[p + 2] = z;
    this.vel[p] = vx;
    this.vel[p + 1] = vy;
    this.vel[p + 2] = vz;
    this.base[p] = r;
    this.base[p + 1] = g;
    this.base[p + 2] = b;
    this.colors[p] = r;
    this.colors[p + 1] = g;
    this.colors[p + 2] = b;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.gravity[i] = gravity;
  }

  update(dt) {
    let any = false;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      any = true;
      const p = i * 3;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.positions[p + 1] = -1000;
        this.colors[p] = 0;
        this.colors[p + 1] = 0;
        this.colors[p + 2] = 0;
        continue;
      }
      this.vel[p + 1] += this.gravity[i] * dt;
      const drag = Math.exp(-1.2 * dt);
      this.vel[p] *= drag;
      this.vel[p + 1] *= drag;
      this.vel[p + 2] *= drag;
      this.positions[p] += this.vel[p] * dt;
      this.positions[p + 1] += this.vel[p + 1] * dt;
      this.positions[p + 2] += this.vel[p + 2] * dt;
      const fade = this.life[i] / this.maxLife[i];
      this.colors[p] = this.base[p] * fade;
      this.colors[p + 1] = this.base[p + 1] * fade;
      this.colors[p + 2] = this.base[p + 2] * fade;
    }
    if (any) {
      this.positionAttr.needsUpdate = true;
      this.colorAttr.needsUpdate = true;
    }
  }
}

/// Converts '#rrggbb' into linear-ish 0..1 floats for particle colours.
export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
