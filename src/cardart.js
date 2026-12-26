// Card artwork access for the game.
//
// The artwork itself lives in src/cardsvg.js as layered SVG. Browsers display
// that SVG directly (card pickers, the collection gallery and the detail view),
// while WebGL needs a bitmap: preloadCardArt() rasterises each card front once
// at boot so createCardCanvas() can hand any scene a canvas synchronously.

import {
  CARD_WIDTH, CARD_HEIGHT, ART_WIDTH, ART_HEIGHT,
  cardFrontSvg, cardArtSvg, cardFrontDataURL, cardArtDataURL
} from './cardsvg.js';
import { getLang } from './i18n.js';

export { cardFrontDataURL, cardArtDataURL };

const rasterCache = new Map();

function rasterKey(card) {
  return `${getLang()}:${card.id}`;
}

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    // Never hold up the boot screen for a stuck decode.
    setTimeout(() => finish(null), 4000);
    img.src = src;
  });
}

/// Rasterises every card front once. Resolves even if a browser refuses an
/// SVG image; createCardCanvas() then falls back to a simple painted card.
export async function preloadCardArt(cards) {
  await Promise.all(cards.map(async (card) => {
    const key = rasterKey(card);
    if (rasterCache.has(key)) return;
    const img = await loadImage(cardFrontDataURL(card, CARD_WIDTH, CARD_HEIGHT));
    if (img) rasterCache.set(key, img);
  }));
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function paintFallbackFace(ctx, card, w, h) {
  const c = card.colors;
  ctx.fillStyle = c.dark;
  ctx.fillRect(0, 0, w, h);
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, c.glow);
  g.addColorStop(0.5, c.primary);
  g.addColorStop(1, c.accent);
  ctx.fillStyle = g;
  roundRect(ctx, w * 0.04, h * 0.04, w * 0.92, h * 0.92, Math.min(w, h) * 0.07);
  ctx.fill();
  ctx.fillStyle = c.dark;
  roundRect(ctx, w * 0.07, h * 0.07, w * 0.86, h * 0.86, Math.min(w, h) * 0.055);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.max(12, Math.round(w * 0.105))}px "Trebuchet MS", system-ui, sans-serif`;
  ctx.fillText(card.name.toUpperCase(), w / 2, h * 0.5);
  ctx.fillStyle = c.glow;
  ctx.font = `700 ${Math.max(9, Math.round(w * 0.045))}px "Trebuchet MS", system-ui, sans-serif`;
  ctx.fillText(card.series.toUpperCase(), w / 2, h * 0.62);
}

/// Paints a complete card front onto the supplied canvas.
export function drawCardFront(canvas, card) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const img = rasterCache.get(rasterKey(card));
  if (img) {
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  } else {
    paintFallbackFace(ctx, card, canvas.width, canvas.height);
  }
}

/// Paints the card back (used where a face-down card is needed).
export function drawCardBack(canvas, card) {
  const ctx = canvas.getContext('2d');
  const c = card.colors;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#090620';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = c.primary;
  ctx.lineWidth = Math.max(3, w * 0.02);
  roundRect(ctx, w * 0.08, h * 0.08, w * 0.84, h * 0.84, w * 0.08);
  ctx.stroke();
  ctx.strokeStyle = c.glow;
  ctx.lineWidth = Math.max(2, w * 0.01);
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, Math.min(w, h) * 0.28, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = c.primary;
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(Math.PI / 4);
  ctx.fillRect(-w * 0.12, -w * 0.12, w * 0.24, w * 0.24);
  ctx.restore();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.max(12, Math.round(w * 0.11))}px "Trebuchet MS", system-ui, sans-serif`;
  ctx.fillText('CS', w / 2, h / 2 + 1);
}

/// A fresh canvas holding the rasterised card front.
export function createCardCanvas(card, width = CARD_WIDTH, height = CARD_HEIGHT) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  drawCardFront(canvas, card);
  return canvas;
}

/// A fresh canvas holding the illustration region of the card face.
export function createArtCanvas(card, width = ART_WIDTH, height = ART_HEIGHT) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  paintFallbackFace(ctx, card, width, height);
  return canvas;
}

export { cardFrontSvg, cardArtSvg };
