// Layered SVG artwork for the six launch cards.
//
// Every illustration is a standalone SVG assembled from named layers
// (background, far scenery, midground, hero subject and foreground effects)
// with its own gradients, patterns and gentle CSS motion. The same artwork is
// used in two forms:
//   * cardArtSvg()  - the framed illustration alone, for the Collection detail
//   * cardFrontSvg() - the complete card face (frame, artwork window, name
//                      plate and a material finish overlay), used everywhere a
//     whole card is shown.
// Nothing here touches the DOM at build time, so both forms can be rendered
// into <img> elements or rasterised onto canvases for WebGL textures.

export const ART_WIDTH = 568;
export const ART_HEIGHT = 660;
export const CARD_WIDTH = 640;
export const CARD_HEIGHT = 896;

import { getLang } from './i18n.js';

const FONT = 'Avenir Next, Trebuchet MS, system-ui, sans-serif';

function esc(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function sparkle(x, y, r, fill, opacity = 1, rotate = 0) {
  const pts = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const rad = i % 2 === 0 ? r : r * 0.28;
    pts.push(`${(Math.cos(a) * rad).toFixed(1)},${(Math.sin(a) * rad).toFixed(1)}`);
  }
  return `<polygon points="${pts.join(' ')}" fill="${fill}" opacity="${opacity}" transform="translate(${x} ${y}) rotate(${rotate})"/>`;
}

function cloud(cx, cy, s, fill, opacity = 1, cls = '') {
  return `<g transform="translate(${cx} ${cy}) scale(${s})" opacity="${opacity}"><g class="${cls}">` +
    `<circle cx="-58" cy="10" r="34" fill="${fill}"/><circle cx="-20" cy="-14" r="44" fill="${fill}"/>` +
    `<circle cx="28" cy="-6" r="38" fill="${fill}"/><circle cx="64" cy="14" r="28" fill="${fill}"/>` +
    `<circle cx="0" cy="20" r="46" fill="${fill}"/></g></g>`;
}

function blossom(x, y, s, petal, center, rot = 0, cls = '') {
  let petals = '';
  for (let i = 0; i < 5; i++) {
    petals += `<path d="M0 0 C -11 -10 -13 -30 0 -38 C 13 -30 11 -10 0 0 Z" fill="${petal}" transform="rotate(${i * 72})"/>`;
  }
  let veins = '';
  for (let i = 0; i < 5; i++) {
    veins += `<line x1="0" y1="0" x2="0" y2="-10" transform="rotate(${i * 72 + 36})"/>`;
  }
  return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"><g class="${cls}">${petals}` +
    `<circle r="7" fill="${center}"/><g stroke="${center}" stroke-width="1.7" opacity="0.8">${veins}</g></g></g>`;
}

function singlePetal(x, y, s, fill, rot = 0, cls = '') {
  return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"><g class="${cls}">` +
    `<path d="M0 0 C 6 -9 18 -9 26 0 C 18 9 6 9 0 0 Z" fill="${fill}"/></g></g>`;
}

function note(x, y, s, fill, rot = 0, cls = '') {
  return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"><g class="${cls}">` +
    `<ellipse cx="-8" cy="20" rx="14" ry="10" transform="rotate(-20 -8 20)" fill="${fill}"/>` +
    `<path d="M4 18 L4 -26 Q26 -22 28 -2" fill="none" stroke="${fill}" stroke-width="7" stroke-linecap="round"/>` +
    `<ellipse cx="-34" cy="32" rx="11" ry="8" transform="rotate(-20 -34 32)" fill="${fill}"/>` +
    `<path d="M-24 30 L-24 -10 L4 -18" fill="none" stroke="${fill}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/></g></g>`;
}

function gear(cx, cy, r, teeth, fill, stroke, hub, rot = 0, cls = '') {
  let teethMarkup = '';
  for (let i = 0; i < teeth; i++) {
    const a = ((360 / teeth) * i).toFixed(2);
    teethMarkup += `<rect x="${(-r * 0.12).toFixed(1)}" y="${(-r * 1.16).toFixed(1)}" width="${(r * 0.24).toFixed(1)}" height="${(r * 0.34).toFixed(1)}" rx="${(r * 0.05).toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="${Math.max(1.5, r * 0.035).toFixed(1)}" transform="rotate(${a})"/>`;
  }
  const sw = Math.max(2, r * 0.06).toFixed(1);
  return `<g transform="translate(${cx} ${cy}) rotate(${rot})" data-layer="gear"><g class="${cls}">${teethMarkup}` +
    `<circle r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>` +
    `<circle r="${(r * 0.74).toFixed(1)}" fill="none" stroke="${stroke}" stroke-width="${(r * 0.05).toFixed(1)}" opacity="0.5"/>` +
    `<circle r="${(r * 0.5).toFixed(1)}" fill="none" stroke="${fill}" stroke-width="${(r * 0.2).toFixed(1)}" opacity="0.9"/>` +
    `<circle r="${(r * 0.25).toFixed(1)}" fill="${hub}" stroke="${stroke}" stroke-width="${(r * 0.05).toFixed(1)}"/>` +
    `<circle r="${(r * 0.08).toFixed(1)}" fill="${stroke}" opacity="0.7"/></g></g>`;
}

function waveBand(y, amp, fill, bottom = 680) {
  let d = `M0 ${y}`;
  for (let x = 0; x < 568; x += 40) {
    d += ` C ${x + 10} ${y - amp} ${x + 30} ${y + amp} ${x + 40} ${y}`;
  }
  d += ` L 608 ${bottom} L 0 ${bottom} Z`;
  return `<path d="${d}" fill="${fill}"/>`;
}

// --------------------------------------------------------------- Strawberry

function strawberryArt(p) {
  const defs = `
    <linearGradient id="${p}-sky" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="660">
      <stop offset="0" stop-color="#ffeaf3"/><stop offset="0.45" stop-color="#ffb0d0"/><stop offset="1" stop-color="#ff5c93"/>
    </linearGradient>
    <radialGradient id="${p}-sun" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.9"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="${p}-berry" cx="0.38" cy="0.32" r="0.78">
      <stop offset="0" stop-color="#ffa4c1"/><stop offset="0.45" stop-color="#ff3e72"/><stop offset="1" stop-color="#b60f4a"/>
    </radialGradient>
    <linearGradient id="${p}-leaf" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#48cd7c"/><stop offset="1" stop-color="#1c8648"/>
    </linearGradient>`;
  const css = `
    .${p}-bob{animation:${p}-bob 4.2s ease-in-out infinite alternate}
    @keyframes ${p}-bob{from{transform:translateY(-6px)}to{transform:translateY(6px)}}
    .${p}-drift-a{animation:${p}-drift 7s ease-in-out infinite alternate}
    .${p}-drift-b{animation:${p}-drift 9s ease-in-out infinite alternate-reverse}
    @keyframes ${p}-drift{from{transform:translateX(-8px)}to{transform:translateX(8px)}}
    .${p}-ray{animation:${p}-ray 6s ease-in-out infinite alternate}
    @keyframes ${p}-ray{from{opacity:0.18}to{opacity:0.32}}`;

  let rays = '';
  for (let i = 0; i < 12; i++) {
    rays += `<path d="M0 0 L440 -32 L440 32 Z" transform="rotate(${i * 30})"/>`;
  }

  let seeds = '';
  const seedPos = [[-62, 78], [-18, 96], [34, 88], [74, 66], [-84, 36], [-48, 42], [0, 54], [48, 36], [86, 22], [-66, -4], [68, -12]];
  for (const [sx, sy] of seedPos) {
    seeds += `<ellipse cx="${sx}" cy="${sy}" rx="6" ry="9" transform="rotate(12 ${sx} ${sy})" fill="#ffe6a8"/>`;
  }

  let leaves = '';
  for (let i = 0; i < 5; i++) {
    leaves += `<path d="M0 -70 Q 20 -104 0 -142 Q -20 -104 0 -70 Z" fill="url(#${p}-leaf)" transform="rotate(${-66 + i * 33})"/>`;
  }

  const miniBerry = (x, y, s, rot) =>
    `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"><g class="${p}-bob">` +
    `<path d="M0 70 C -45 55 -62 10 -50 -22 C -38 -50 -10 -50 0 -36 C 10 -50 38 -50 50 -22 C 62 10 45 55 0 70 Z" fill="#ff4d7f"/>` +
    `<path d="M-38 -20 Q -46 10 -28 34" fill="none" stroke="#ffffff" stroke-width="6" stroke-linecap="round" opacity="0.45"/>` +
    `<path d="M0 -34 Q -24 -52 -44 -40 Q -22 -32 0 -34 Z M0 -34 Q 24 -52 44 -40 Q 22 -32 0 -34 Z M0 -34 L 0 -58" fill="#2fae63" stroke="#2fae63" stroke-width="7" stroke-linecap="round"/></g></g>`;

  const body =
    `<rect width="568" height="660" fill="url(#${p}-sky)"/>` +
    `<g data-layer="rays" transform="translate(284 225)" fill="#ffffff" class="${p}-ray">${rays}</g>` +
    `<circle data-layer="rays" cx="284" cy="225" r="118" fill="url(#${p}-sun)"/>` +
    `<g data-layer="far-clouds">` +
      cloud(122, 150, 0.95, '#ffffff', 0.72, `${p}-drift-a`) +
      cloud(462, 118, 0.72, '#ffffff', 0.55, `${p}-drift-b`) +
      cloud(432, 248, 0.58, '#ffe4f0', 0.82, `${p}-drift-a`) +
    `</g>` +
    `<g data-layer="cloud-bank">` +
      cloud(68, 606, 1.55, '#ffe0ee') + cloud(280, 594, 1.9, '#fff2f8') + cloud(492, 606, 1.5, '#ffd3e7') +
    `</g>` +
    `<g data-layer="floating-berries">` +
      miniBerry(98, 236, 0.42, -18) + miniBerry(462, 456, 0.46, 20) + miniBerry(72, 410, 0.28, 12) +
    `</g>` +
    `<g data-layer="hero" transform="translate(284 372) scale(1.42)"><g class="${p}-bob">` +
      `<path d="M0 132 C -88 112 -128 28 -103 -42 C -84 -94 -26 -101 0 -76 C 26 -101 84 -94 103 -42 C 128 28 88 112 0 132 Z" fill="url(#${p}-berry)"/>` +
      `<path d="M-78 -36 Q -94 18 -62 62" fill="none" stroke="#ffffff" stroke-width="10" stroke-linecap="round" opacity="0.38"/>` +
      seeds + leaves +
      `<ellipse cx="0" cy="-76" rx="16" ry="10" fill="#1e8a4c"/>` +
      `<path d="M0 -82 Q 10 -104 26 -112" fill="none" stroke="#1e8a4c" stroke-width="11" stroke-linecap="round"/>` +
      `<ellipse cx="-34" cy="8" rx="11" ry="15" fill="#43102a"/><ellipse cx="34" cy="8" rx="11" ry="15" fill="#43102a"/>` +
      `<circle cx="-37" cy="2" r="4.2" fill="#ffffff"/><circle cx="31" cy="2" r="4.2" fill="#ffffff"/>` +
      `<path d="M-16 36 Q 0 52 16 36" fill="none" stroke="#43102a" stroke-width="5" stroke-linecap="round"/>` +
      `<ellipse cx="-58" cy="28" rx="15" ry="9" fill="#ffe1eb" opacity="0.55"/><ellipse cx="58" cy="28" rx="15" ry="9" fill="#ffe1eb" opacity="0.55"/>` +
    `</g></g>` +
    `<g data-layer="sparkles">` +
      sparkle(108, 106, 16, '#ffffff', 0.95) + sparkle(472, 320, 12, '#fff0f6', 0.9) + sparkle(74, 330, 10, '#ffffff', 0.85) +
      sparkle(492, 534, 14, '#ffffff', 0.9) + sparkle(176, 540, 9, '#fff5fa', 0.85) + sparkle(330, 126, 9, '#ffffff', 0.8) +
    `</g>`;

  return { defs, css, body };
}

// --------------------------------------------------------------- Midnight Cat

function midnightArt(p) {
  const defs = `
    <linearGradient id="${p}-sky" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="660">
      <stop offset="0" stop-color="#080318"/><stop offset="0.48" stop-color="#241050"/><stop offset="1" stop-color="#3d1b86"/>
    </linearGradient>
    <linearGradient id="${p}-moon" gradientUnits="userSpaceOnUse" x1="390" y1="94" x2="506" y2="210">
      <stop offset="0" stop-color="#fff6c8"/><stop offset="1" stop-color="#ffc857"/>
    </linearGradient>
    <radialGradient id="${p}-halo" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#a066ff" stop-opacity="0.58"/><stop offset="1" stop-color="#a066ff" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="${p}-horizon" gradientUnits="userSpaceOnUse" x1="0" y1="330" x2="0" y2="490">
      <stop offset="0" stop-color="#ff4fd8" stop-opacity="0"/><stop offset="1" stop-color="#ff4fd8" stop-opacity="0.4"/>
    </linearGradient>
    <mask id="${p}-moonmask">
      <circle cx="452" cy="148" r="54" fill="#ffffff"/><circle cx="475" cy="141" r="47" fill="#000000"/>
    </mask>`;
  const css = `
    .${p}-sway{animation:${p}-sway 5s ease-in-out infinite alternate;transform-origin:0 0}
    @keyframes ${p}-sway{from{transform:rotate(-2deg)}to{transform:rotate(2deg)}}
    .${p}-eye{animation:${p}-eye 4s ease-in-out infinite}
    @keyframes ${p}-eye{0%,40%,100%{opacity:1}47%{opacity:0.2}54%{opacity:1}}
    .${p}-pulse{animation:${p}-pulse 3s ease-in-out infinite alternate}
    @keyframes ${p}-pulse{from{opacity:0.35}to{opacity:0.95}}
    .${p}-twinkle{animation:${p}-twinkle 2.8s ease-in-out infinite alternate}
    @keyframes ${p}-twinkle{from{opacity:0.35}to{opacity:1}}`;

  const r = rng(77123);
  let stars = '';
  for (let i = 0; i < 64; i++) {
    const sx = (10 + r() * 548).toFixed(1);
    const sy = (10 + r() * 440).toFixed(1);
    const sr = (1 + r() * 2.2).toFixed(2);
    stars += `<circle cx="${sx}" cy="${sy}" r="${sr}" fill="#dcd2ff" opacity="${(0.35 + r() * 0.55).toFixed(2)}"/>`;
  }

  const buildings = [[18, 108, 46], [72, 160, 42], [120, 86, 50], [176, 126, 38], [220, 64, 54], [280, 106, 40], [324, 78, 52], [380, 136, 42], [426, 92, 54], [486, 122, 46]];
  const rw = rng(9137);
  let skyline = '';
  for (const [lx, lh, lw] of buildings) {
    let wins = '';
    for (let wy = 486 - lh + 14; wy < 472; wy += 20) {
      for (let wx = lx + 8; wx < lx + lw - 8; wx += 13) {
        if (rw() > 0.42) {
          wins += `<rect x="${wx}" y="${wy}" width="5" height="8" fill="${rw() > 0.5 ? '#7de8ff' : '#ff7ad9'}" opacity="${(0.45 + rw() * 0.45).toFixed(2)}"/>`;
        }
      }
    }
    skyline += `<rect x="${lx}" y="${486 - lh}" width="${lw}" height="${lh}" fill="#12082e"/>${wins}`;
  }

  let grid = '';
  for (let i = 0; i < 7; i++) {
    const gy = 500 + i * 24;
    grid += `<line x1="0" y1="${gy}" x2="568" y2="${gy}" stroke="#ff4fd8" stroke-width="1.6" opacity="0.5"/>`;
  }
  for (let i = -6; i <= 6; i++) {
    grid += `<line x1="${284 + i * 36}" y1="492" x2="${284 + i * 124}" y2="660" stroke="#ff4fd8" stroke-width="1.6" opacity="0.42"/>`;
  }

  const catTail =
    `<path d="M62 20 C 140 30 138 -70 96 -86" fill="none" stroke="#0d0622" stroke-width="26" stroke-linecap="round"/>` +
    `<path d="M66 8 C 132 18 132 -62 98 -80" fill="none" stroke="#b475ff" stroke-width="4" stroke-linecap="round"/>`;
  const catBody =
    `<path d="M-62 40 C -88 88 -64 118 0 118 C 64 118 88 88 62 40 Z" fill="#0c0520" stroke="#a66bff" stroke-width="5"/>` +
    `<path d="M-78 -16 L -70 -92 L -24 -54 L 24 -54 L 70 -92 L 78 -16 C 78 34 40 52 0 52 C -40 52 -78 34 -78 -16 Z" fill="#0d0622" stroke="#b57dff" stroke-width="5"/>` +
    `<polygon points="-64,-72 -58,-38 -38,-48" fill="#ff5fd6"/><polygon points="64,-72 58,-38 38,-48" fill="#ff5fd6"/>` +
    `<path d="M-10 -34 A 12 12 0 1 0 9 -27 A 9 9 0 1 1 -10 -34 Z" fill="#ffd166"/>`;
  let catEyes = '';
  for (const side of [-1, 1]) {
    catEyes += `<g class="${p}-eye" transform="translate(${side * 31} -10)">` +
      `<ellipse rx="19" ry="14" transform="rotate(${side * -10})" fill="#ffcb52"/>` +
      `<ellipse rx="4.5" ry="12" fill="#180a30"/>` +
      `<circle cx="-5" cy="-5" r="3" fill="#ffffff"/></g>`;
  }
  const catFace =
    catEyes +
    `<polygon points="-6,8 6,8 0,15" fill="#ff7ad9"/>` +
    `<g stroke="#a0f0ff" stroke-width="2.5" opacity="0.85">` +
      `<line x1="-22" y1="14" x2="-62" y2="8"/><line x1="-22" y1="19" x2="-60" y2="26"/>` +
      `<line x1="22" y1="14" x2="62" y2="8"/><line x1="22" y1="19" x2="60" y2="26"/>` +
    `</g>` +
    `<path d="M0 52 Q -12 76 0 98 Q 12 76 0 52 Z" fill="none" stroke="#7de8ff" stroke-width="3" opacity="0.65"/>`;

  const body =
    `<rect width="568" height="660" fill="url(#${p}-sky)"/>` +
    `<g data-layer="stars">${stars}` +
      sparkle(104, 128, 13, '#ffe9a8', 0.95) + sparkle(492, 300, 12, '#d6c4ff', 0.9) + sparkle(58, 286, 9, '#ffd3f1', 0.85) +
      sparkle(524, 86, 9, '#ffe9a8', 0.8) +
    `</g>` +
    `<circle data-layer="moon" cx="452" cy="148" r="54" fill="url(#${p}-moon)" mask="url(#${p}-moonmask)"/>` +
    `<rect data-layer="horizon" y="330" width="568" height="160" fill="url(#${p}-horizon)"/>` +
    `<g data-layer="skyline">${skyline}</g>` +
    `<rect data-layer="ground" y="486" width="568" height="174" fill="#0c0524"/>` +
    `<g data-layer="ground">${grid}</g>` +
    `<circle data-layer="halo" cx="284" cy="386" r="212" fill="url(#${p}-halo)"/>` +
    `<g data-layer="hero" transform="translate(284 396) scale(1.48)"><g class="${p}-sway">${catTail}${catBody}${catFace}</g></g>` +
    `<g data-layer="neon-rings" fill="none" stroke-width="3.5">` +
      `<ellipse class="${p}-pulse" cx="92" cy="330" rx="44" ry="12" transform="rotate(-16 92 330)" stroke="#ff5fd6"/>` +
      `<ellipse class="${p}-pulse" cx="482" cy="356" rx="38" ry="10" transform="rotate(18 482 356)" stroke="#7de8ff"/>` +
    `</g>` +
    `<g data-layer="sparkles">` +
      sparkle(178, 300, 7, '#d6c4ff', 0.75) + sparkle(390, 260, 8, '#ffd3f1', 0.7) + sparkle(120, 440, 6, '#9ff4ff', 0.65) +
    `</g>`;

  return { defs, css, body };
}

// --------------------------------------------------------------- Ocean Melody

function oceanArt(p) {
  const defs = `
    <linearGradient id="${p}-sky" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="660">
      <stop offset="0" stop-color="#05234a"/><stop offset="0.42" stop-color="#0a6da0"/><stop offset="1" stop-color="#2bc9d1"/>
    </linearGradient>
    <linearGradient id="${p}-shaft" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="660">
      <stop offset="0" stop-color="#befaff" stop-opacity="0.24"/><stop offset="1" stop-color="#befaff" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="${p}-wave" gradientUnits="userSpaceOnUse" x1="60" y1="300" x2="520" y2="660">
      <stop offset="0" stop-color="#d6fdff"/><stop offset="0.3" stop-color="#4fe3ef"/><stop offset="0.7" stop-color="#128cbf"/><stop offset="1" stop-color="#083b87"/>
    </linearGradient>`;
  const css = `
    .${p}-bob{animation:${p}-bob 4.6s ease-in-out infinite alternate}
    @keyframes ${p}-bob{from{transform:translateY(-5px)}to{transform:translateY(5px)}}
    .${p}-note{animation:${p}-note 6s ease-in-out infinite alternate}
    @keyframes ${p}-note{from{transform:translateY(-7px) rotate(-4deg)}to{transform:translateY(7px) rotate(4deg)}}
    .${p}-foam{animation:${p}-foam 3.4s ease-in-out infinite alternate}
    @keyframes ${p}-foam{from{opacity:0.78}to{opacity:1}}`;

  let shafts = '';
  for (let i = 0; i < 4; i++) {
    shafts += `<polygon points="${150 + i * 92},0 ${248 + i * 92},0 ${112 + i * 128},660 ${-12 + i * 128},660" fill="url(#${p}-shaft)"/>`;
  }

  const rb = rng(4242);
  let bubbles = '';
  for (let i = 0; i < 22; i++) {
    const bx = (30 + rb() * 508).toFixed(1);
    const by = (30 + rb() * 480).toFixed(1);
    const br = (4 + rb() * 12).toFixed(1);
    bubbles += `<g transform="translate(${bx} ${by})"><g class="${p}-bob">` +
      `<circle r="${br}" fill="none" stroke="#dcfcff" stroke-width="2" opacity="${(0.3 + rb() * 0.4).toFixed(2)}"/>` +
      `<circle cx="${(-Number(br) * 0.3).toFixed(1)}" cy="${(-Number(br) * 0.34).toFixed(1)}" r="${Math.max(1.2, Number(br) * 0.16).toFixed(1)}" fill="#ffffff" opacity="0.65"/></g></g>`;
  }

  let foam = '';
  const foamPos = [[352, 266, 24], [390, 250, 20], [428, 264, 22], [452, 294, 18], [440, 326, 14], [300, 304, 16], [270, 344, 12], [246, 388, 9]];
  for (const [fx, fy, fr] of foamPos) {
    foam += `<circle cx="${fx}" cy="${fy}" r="${fr}" fill="#ffffff" opacity="0.92"/>`;
  }

  const heroWave = `M20 620 C 120 560 190 360 338 330 C 430 312 486 372 442 424 C 412 458 356 438 370 392 C 318 448 330 540 548 626 L 558 660 L 20 660 Z`;

  const body =
    `<rect width="568" height="660" fill="url(#${p}-sky)"/>` +
    `<g data-layer="light-rays">${shafts}</g>` +
    `<g data-layer="bubbles">${bubbles}</g>` +
    `<g data-layer="back-waves">` +
      waveBand(300, 12, 'rgba(43,190,220,0.5)') +
      waveBand(346, 14, 'rgba(14,126,178,0.7)') +
    `</g>` +
    `<g data-layer="notes">` +
      note(98, 196, 1.2, '#ffffff', -10, `${p}-note`) +
      note(468, 372, 1.0, '#ffe38a', 12, `${p}-note`) +
      note(166, 92, 0.82, '#9ff4ff', 8, `${p}-bob`) +
    `</g>` +
    `<g data-layer="hero-wave">` +
      `<path d="${heroWave}" fill="url(#${p}-wave)"/>` +
      `<path d="M346 342 C 408 330 446 366 432 404" fill="none" stroke="#ffffff" stroke-width="7" stroke-linecap="round" opacity="0.5"/>` +
      `<g class="${p}-foam">${foam}</g>` +
      `<path d="M340 470 C 360 540 430 584 512 606" fill="none" stroke="#ffffff" stroke-width="4" stroke-linecap="round" opacity="0.72"/>` +
      `<path d="M250 468 C 286 512 350 546 430 566" fill="none" stroke="#b8fbff" stroke-width="3" stroke-linecap="round" opacity="0.45"/>` +
    `</g>` +
    `<g data-layer="front-water">` +
      waveBand(588, 13, 'rgba(7,74,142,0.88)') + waveBand(622, 10, 'rgba(5,48,112,0.95)') +
    `</g>` +
    `<g data-layer="sparkles">` +
      sparkle(490, 74, 12, '#ffffff', 0.9) + sparkle(72, 494, 9, '#d8fbff', 0.85) + sparkle(504, 510, 8, '#ffffff', 0.75) +
    `</g>`;

  return { defs, css, body };
}

// ----------------------------------------------------------------- Sakura Dream

function sakuraArt(p) {
  const defs = `
    <linearGradient id="${p}-sky" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="660">
      <stop offset="0" stop-color="#1f1238"/><stop offset="0.34" stop-color="#59296b"/><stop offset="0.6" stop-color="#cc5d89"/>
      <stop offset="0.82" stop-color="#ffb18f"/><stop offset="1" stop-color="#ffe0c2"/>
    </linearGradient>
    <radialGradient id="${p}-moon" cx="0.42" cy="0.4" r="0.62">
      <stop offset="0" stop-color="#fff8ef"/><stop offset="0.55" stop-color="#ffd6e2"/><stop offset="0.88" stop-color="#ff9fbd"/><stop offset="1" stop-color="#ff86ad"/>
    </radialGradient>
    <radialGradient id="${p}-moonglow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#ffd6e4" stop-opacity="0.6"/><stop offset="0.55" stop-color="#ff9fbd" stop-opacity="0.22"/><stop offset="1" stop-color="#ff9fbd" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="${p}-hill" gradientUnits="userSpaceOnUse" x1="0" y1="540" x2="0" y2="660">
      <stop offset="0" stop-color="#431d4a"/><stop offset="1" stop-color="#190b24"/>
    </linearGradient>
    <radialGradient id="${p}-lamp" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#ffe6a8" stop-opacity="0.8"/><stop offset="1" stop-color="#ffd166" stop-opacity="0"/>
    </radialGradient>`;
  const css = `
    .${p}-petal-a{animation:${p}-fall 6s ease-in-out infinite alternate}
    .${p}-petal-b{animation:${p}-fall 7.6s ease-in-out infinite alternate-reverse}
    @keyframes ${p}-fall{from{transform:translate(-7px,-9px) rotate(-8deg)}to{transform:translate(8px,10px) rotate(10deg)}}
    .${p}-fox{animation:${p}-fox 4.6s ease-in-out infinite alternate}
    @keyframes ${p}-fox{from{transform:translateY(-3px)}to{transform:translateY(3px)}}
    .${p}-cloud-a{animation:${p}-cloud 10s ease-in-out infinite alternate}
    .${p}-cloud-b{animation:${p}-cloud 12s ease-in-out infinite alternate-reverse}
    @keyframes ${p}-cloud{from{transform:translateX(-10px)}to{transform:translateX(10px)}}
    .${p}-lantern{animation:${p}-lantern 2.8s ease-in-out infinite alternate}
    @keyframes ${p}-lantern{from{opacity:0.65}to{opacity:1}}
    .${p}-blossom{animation:${p}-blossom 5.5s ease-in-out infinite alternate}
    @keyframes ${p}-blossom{from{transform:rotate(-3deg)}to{transform:rotate(3deg)}}`;

  const cloudPuff = (cx, cy, s, opacity, cls) =>
    `<g transform="translate(${cx} ${cy}) scale(${s})" opacity="${opacity}"><g class="${cls}">` +
    `<ellipse cx="-46" cy="6" rx="52" ry="15" fill="#ffd6df"/><ellipse cx="10" cy="0" rx="64" ry="18" fill="#ffe3e8"/>` +
    `<ellipse cx="64" cy="8" rx="44" ry="13" fill="#ffc5d4"/></g></g>`;

  const pagoda = `<g data-layer="pagoda" transform="translate(116 488) scale(0.95)">` +
    `<ellipse cx="0" cy="6" rx="64" ry="10" fill="#24102f"/>` +
    `<rect x="-34" y="-38" width="68" height="40" fill="#3a1b4d"/>` +
    `<rect x="-20" y="-28" width="10" height="14" fill="#ffd27a"/><rect x="10" y="-28" width="10" height="14" fill="#ffd27a"/>` +
    `<path d="M-58 -38 Q 0 -56 58 -38 L 47 -26 Q 0 -40 -47 -26 Z" fill="#241130" stroke="#ff9fc4" stroke-width="1.2" opacity="0.95"/>` +
    `<rect x="-26" y="-78" width="52" height="40" fill="#3f1d52"/>` +
    `<rect x="-7" y="-68" width="14" height="16" fill="#ffd27a"/>` +
    `<path d="M-47 -78 Q 0 -94 47 -78 L 38 -67 Q 0 -80 -38 -67 Z" fill="#241130" stroke="#ff9fc4" stroke-width="1.2" opacity="0.95"/>` +
    `<rect x="-18" y="-114" width="36" height="36" fill="#3a1b4d"/>` +
    `<rect x="-6" y="-104" width="12" height="14" fill="#ffd27a"/>` +
    `<path d="M-38 -114 Q 0 -130 38 -114 L 31 -104 Q 0 -116 -31 -104 Z" fill="#241130" stroke="#ff9fc4" stroke-width="1.2" opacity="0.95"/>` +
    `<line x1="0" y1="-130" x2="0" y2="-158" stroke="#241130" stroke-width="4" stroke-linecap="round"/>` +
    `<circle cx="0" cy="-134" r="4.5" fill="#ffd27a"/>` +
    `<g class="${p}-lantern"><circle cx="-50" cy="-22" r="12" fill="url(#${p}-lamp)"/><circle cx="-50" cy="-22" r="4.5" fill="#ffe0a1"/>` +
    `<circle cx="50" cy="-22" r="12" fill="url(#${p}-lamp)"/><circle cx="50" cy="-22" r="4.5" fill="#ffe0a1"/></g>` +
  `</g>`;

  const blossoms = [
    [26, 66, 0.82, 0], [66, 82, 0.7, 1], [102, 100, 0.95, 2], [140, 94, 0.68, 0], [158, 128, 0.88, 1],
    [196, 124, 0.78, 2], [214, 96, 0.64, 0], [236, 150, 0.92, 1], [268, 146, 0.68, 2], [290, 166, 0.58, 0],
    [186, 168, 0.64, 1], [114, 158, 0.58, 2], [48, 118, 0.56, 0],
    [540, 124, 0.78, 1], [506, 140, 0.88, 2], [474, 156, 0.7, 0], [444, 182, 0.84, 1], [412, 200, 0.68, 2],
    [390, 224, 0.6, 0], [498, 184, 0.6, 1], [462, 128, 0.56, 2]
  ];
  const flowerColors = [['#ffd1e0', '#ff7aa8'], ['#ffb3cf', '#ff6f9e'], ['#fff0f5', '#ffb3cf']];
  let flowerMarkup = '';
  for (let i = 0; i < blossoms.length; i++) {
    const [x, y, s, ci] = blossoms[i];
    const [petal, center] = flowerColors[ci];
    flowerMarkup += blossom(x, y, s, petal, center, (i * 37) % 360, i % 3 === 0 ? `${p}-blossom` : '');
  }

  const petals = [
    [92, 210, 1.0, '#ffc4dc', 20, 'a'], [206, 230, 0.8, '#ffe2ec', -30, 'b'], [322, 190, 0.9, '#ffb3cf', 40, 'a'],
    [446, 260, 1.05, '#ffd1e0', -20, 'b'], [514, 322, 0.8, '#ffe2ec', 15, 'a'], [72, 344, 0.9, '#ffb3cf', -40, 'b'],
    [264, 300, 0.72, '#ffd1e0', 28, 'a'], [352, 360, 0.8, '#ffc4dc', -12, 'b'], [150, 380, 0.68, '#ffe2ec', 32, 'a'],
    [492, 422, 0.76, '#ffb3cf', -22, 'b'], [226, 432, 0.72, '#ffd1e0', 18, 'a'], [300, 88, 0.66, '#ffe2ec', -25, 'b'],
    [534, 210, 0.7, '#ffc4dc', 30, 'a'], [36, 286, 0.66, '#ffb3cf', -18, 'b']
  ];
  let petalMarkup = '';
  for (const [x, y, s, fill, rot, variant] of petals) {
    petalMarkup += singlePetal(x, y, s, fill, rot, `${p}-petal-${variant}`);
  }

  const fox = `<g data-layer="hero" transform="translate(380 488) scale(0.98)"><g class="${p}-fox">` +
    `<g fill="none" stroke-linecap="round">` +
      `<path d="M34 24 C 88 34 132 4 138 -58" stroke="#fff4f9" stroke-width="25"/>` +
      `<path d="M30 40 C 96 76 156 62 176 6" stroke="#fff4f9" stroke-width="23"/>` +
      `<path d="M26 14 C 66 -6 88 -48 76 -92" stroke="#fff4f9" stroke-width="21"/>` +
      `<path d="M34 24 C 84 32 122 8 132 -44" stroke="#ffd6e4" stroke-width="8"/>` +
      `<path d="M32 40 C 92 70 144 58 166 12" stroke="#ffd6e4" stroke-width="7"/>` +
      `<path d="M26 14 C 60 -4 80 -42 74 -80" stroke="#ffd6e4" stroke-width="7"/>` +
    `</g>` +
    `<circle cx="138" cy="-58" r="13" fill="#ffb3cf"/><circle cx="176" cy="6" r="12" fill="#ffb3cf"/><circle cx="76" cy="-92" r="11" fill="#ffb3cf"/>` +
    `<ellipse cx="20" cy="46" rx="46" ry="52" fill="#fff6fa"/>` +
    `<path d="M-14 72 Q -22 96 -18 114 L -2 114 Q 0 96 6 76 Z" fill="#fff6fa"/>` +
    `<path d="M26 72 Q 22 98 28 114 L 44 114 Q 46 94 44 74 Z" fill="#fff6fa"/>` +
    `<circle cx="-8" cy="-8" r="34" fill="#fff6fa"/>` +
    `<polygon points="-34,-26 -30,-72 -6,-42" fill="#fff6fa"/><polygon points="14,-42 36,-72 38,-26" fill="#fff6fa"/>` +
    `<polygon points="-28,-34 -25,-60 -12,-42" fill="#ffb3cf"/><polygon points="20,-42 32,-60 32,-34" fill="#ffb3cf"/>` +
    `<path d="M-24 -14 Q -16 -6 -8 -14 M 6 -14 Q 14 -6 22 -14" fill="none" stroke="#5a2848" stroke-width="3.5" stroke-linecap="round"/>` +
    `<polygon points="-4,0 4,0 0,6" fill="#ff7aa8"/>` +
    `<ellipse cx="-22" cy="4" rx="8" ry="4.5" fill="#ffb3cf" opacity="0.55"/><ellipse cx="22" cy="4" rx="8" ry="4.5" fill="#ffb3cf" opacity="0.55"/>` +
    `<path d="M-24 -30 L 0 -24 L 24 -30 L 20 -18 Q 0 -8 -20 -18 Z" fill="none" stroke="#ff5f9e" stroke-width="5" stroke-linejoin="round"/>` +
    `<circle cx="0" cy="18" r="7" fill="#ffd166"/><line x1="0" y1="15" x2="0" y2="22" stroke="#5a3714" stroke-width="2"/>` +
    `<polygon points="0,-30 -5,-24 0,-19 5,-24" fill="#ff6fa5"/>` +
  `</g></g>`;

  const body =
    `<rect width="568" height="660" fill="url(#${p}-sky)"/>` +
    `<g data-layer="clouds">` +
      cloudPuff(116, 186, 1.0, 0.4, `${p}-cloud-a`) + cloudPuff(462, 130, 0.8, 0.3, `${p}-cloud-b`) +
      cloudPuff(332, 72, 0.66, 0.28, `${p}-cloud-a`) +
    `</g>` +
    `<circle data-layer="moon" cx="366" cy="196" r="128" fill="url(#${p}-moonglow)"/>` +
    `<circle cx="366" cy="196" r="70" fill="url(#${p}-moon)"/>` +
    `<circle cx="366" cy="196" r="79" fill="none" stroke="#fff3f8" stroke-width="1.6" opacity="0.4"/>` +
    `<circle cx="340" cy="176" r="10" fill="#ffc1d6" opacity="0.5"/><circle cx="388" cy="220" r="7" fill="#ffc1d6" opacity="0.45"/><circle cx="382" cy="164" r="4.5" fill="#ffc1d6" opacity="0.45"/>` +
    `<g data-layer="birds" fill="none" stroke="#2a143c" stroke-width="3" stroke-linecap="round" opacity="0.65">` +
      `<path d="M236 152 Q 244 144 252 152 Q 260 144 268 152"/><path d="M286 128 Q 292 122 298 128 Q 304 122 310 128"/>` +
      `<path d="M196 132 Q 201 127 206 132 Q 211 127 216 132"/>` +
    `</g>` +
    `<g data-layer="far-mountains">` +
      `<path d="M0 520 L86 348 L166 468 L238 354 L310 466 L392 318 L474 448 L522 392 L568 458 L568 600 L0 600 Z" fill="#53265f" opacity="0.86"/>` +
      `<path d="M0 544 L110 408 L208 522 L330 426 L422 524 L502 436 L568 504 L568 660 L0 660 Z" fill="#34184e"/>` +
    `</g>` +
    pagoda +
    `<g data-layer="sakura-branches" fill="none" stroke="#2a132f" stroke-linecap="round">` +
      `<path d="M-10 62 C 70 78 120 100 190 128 C 226 142 252 150 288 150" stroke-width="15"/>` +
      `<path d="M62 82 C 86 66 104 48 124 34" stroke-width="7"/>` +
      `<path d="M128 104 C 146 122 162 146 184 168" stroke-width="6"/>` +
      `<path d="M206 134 C 224 112 232 100 244 92" stroke-width="6"/>` +
      `<path d="M250 146 C 262 160 272 170 286 180" stroke-width="5"/>` +
      `<path d="M578 116 C 522 128 480 150 432 180 C 410 194 392 208 376 228" stroke-width="12"/>` +
      `<path d="M500 140 C 492 122 484 108 470 98" stroke-width="6"/>` +
      `<path d="M446 174 C 452 194 460 210 474 224" stroke-width="5"/>` +
    `</g>` +
    `<g data-layer="blossoms">${flowerMarkup}</g>` +
    `<g data-layer="hill">` +
      `<path d="M0 594 C 120 556 262 578 362 562 C 458 548 520 562 568 548 L 568 660 L 0 660 Z" fill="url(#${p}-hill)"/>` +
    `</g>` +
    fox +
    `<g data-layer="petals">${petalMarkup}</g>` +
    `<g data-layer="sparkles">` +
      sparkle(158, 72, 10, '#ffe9c8', 0.85) + sparkle(506, 248, 9, '#ffe9c8', 0.75) + sparkle(92, 456, 8, '#ffd6e4', 0.7) +
    `</g>`;

  return { defs, css, body };
}

// ------------------------------------------------------------------- Clockwork

function clockworkArt(p) {
  const defs = `
    <radialGradient id="${p}-bg" gradientUnits="userSpaceOnUse" cx="284" cy="320" r="390">
      <stop offset="0" stop-color="#8a5420"/><stop offset="0.42" stop-color="#4a2710"/><stop offset="0.78" stop-color="#25130a"/><stop offset="1" stop-color="#130905"/>
    </radialGradient>
    <linearGradient id="${p}-brass" gradientUnits="userSpaceOnUse" x1="-60" y1="-60" x2="60" y2="60">
      <stop offset="0" stop-color="#fff0c2"/><stop offset="0.35" stop-color="#e3ab54"/><stop offset="0.75" stop-color="#9a642b"/><stop offset="1" stop-color="#5f3a17"/>
    </linearGradient>
    <linearGradient id="${p}-copper" gradientUnits="userSpaceOnUse" x1="-50" y1="-50" x2="50" y2="50">
      <stop offset="0" stop-color="#ffd0a0"/><stop offset="0.45" stop-color="#c9773a"/><stop offset="1" stop-color="#7a3f1d"/>
    </linearGradient>
    <linearGradient id="${p}-patina" gradientUnits="userSpaceOnUse" x1="-50" y1="-50" x2="50" y2="50">
      <stop offset="0" stop-color="#a7e3d6"/><stop offset="0.5" stop-color="#4fb3a6"/><stop offset="1" stop-color="#276b68"/>
    </linearGradient>
    <radialGradient id="${p}-dial" cx="0.42" cy="0.38" r="0.7">
      <stop offset="0" stop-color="#fff6dd"/><stop offset="0.6" stop-color="#e8cb95"/><stop offset="1" stop-color="#b88b55"/>
    </radialGradient>
    <radialGradient id="${p}-glow" cx="0.5" cy="0.5" r="0.54">
      <stop offset="0" stop-color="#fff7d6" stop-opacity="0.95"/><stop offset="0.4" stop-color="#ffcc7a" stop-opacity="0.6"/><stop offset="1" stop-color="#ffcc7a" stop-opacity="0"/>
    </radialGradient>`;
  const css = `
    .${p}-rot{animation:${p}-rot 24s linear infinite;transform-origin:0 0}
    .${p}-rot-rev{animation:${p}-rot 18s linear infinite reverse;transform-origin:0 0}
    @keyframes ${p}-rot{to{transform:rotate(360deg)}}
    .${p}-second{animation:${p}-rot 8s steps(60) infinite;transform-origin:0 0}
    .${p}-glow{animation:${p}-glow 2.6s ease-in-out infinite alternate;transform-origin:0 0}
    @keyframes ${p}-glow{from{opacity:0.55}to{opacity:1}}
    .${p}-steam{animation:${p}-steam 5s ease-in-out infinite alternate}
    @keyframes ${p}-steam{from{transform:translateY(4px);opacity:0.16}to{transform:translateY(-5px);opacity:0.34}}
    .${p}-ember{animation:${p}-ember 4.2s ease-in-out infinite alternate}
    @keyframes ${p}-ember{from{transform:translateY(5px);opacity:0.35}to{transform:translateY(-7px);opacity:0.9}}`;

  const re = rng(1887);
  let embers = '';
  for (let i = 0; i < 18; i++) {
    const ex = (24 + re() * 520).toFixed(0);
    const ey = (30 + re() * 600).toFixed(0);
    const er = (1.6 + re() * 2.8).toFixed(1);
    embers += `<circle cx="${ex}" cy="${ey}" r="${er}" fill="${re() > 0.5 ? '#ffd27a' : '#ff9d55'}" opacity="${(0.35 + re() * 0.5).toFixed(2)}" class="${i % 3 === 0 ? `${p}-ember` : ''}"/>`;
  }

  let panelLines = '';
  for (let i = 0; i < 6; i++) {
    panelLines += `<line x1="${40 + i * 98}" y1="0" x2="${40 + i * 98}" y2="660" stroke="#ffd9a0" stroke-width="1.2" opacity="0.07"/>`;
  }

  const gearsBack =
    gear(84, 122, 42, 10, `url(#${p}-copper)`, '#4a240f', '#2a1408', 10, `${p}-rot-rev`) +
    gear(486, 104, 38, 9, `url(#${p}-patina)`, '#1f4a45', '#122826', 16, `${p}-rot`) +
    gear(98, 544, 46, 11, `url(#${p}-brass)`, '#5f3a17', '#3a1e0e', 0, `${p}-rot`) +
    gear(478, 540, 44, 10, `url(#${p}-copper)`, '#4a240f', '#2a1408', 12, `${p}-rot-rev`);

  const gearsFront =
    gear(104, 300, 50, 12, `url(#${p}-patina)`, '#1f4a45', '#122826', 6, `${p}-rot`) +
    gear(466, 306, 48, 11, `url(#${p}-brass)`, '#5f3a17', '#3a1e0e', 0, `${p}-rot-rev`) +
    gear(152, 474, 26, 8, `url(#${p}-copper)`, '#4a240f', '#2a1408', 0, `${p}-rot-rev`) +
    gear(418, 472, 27, 8, `url(#${p}-brass)`, '#5f3a17', '#3a1e0e', 9, `${p}-rot`) +
    gear(150, 148, 23, 7, `url(#${p}-brass)`, '#5f3a17', '#3a1e0e', 0, `${p}-rot`) +
    gear(426, 136, 22, 7, `url(#${p}-copper)`, '#4a240f', '#2a1408', 8, `${p}-rot-rev`);

  let ticks = '';
  for (let i = 0; i < 60; i++) {
    const major = i % 5 === 0;
    ticks += `<line x1="0" y1="${i % 15 === 0 ? -118 : -119}" x2="0" y2="${major ? -103 : -113}" stroke="${major ? '#4a2c12' : '#7a5a2a'}" stroke-width="${i % 15 === 0 ? 5.5 : major ? 4 : 1.7}" stroke-linecap="round" transform="rotate(${i * 6})"/>`;
  }

  let rivets = '';
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    const rx = 284 + Math.cos(a) * 137;
    const ry = 326 + Math.sin(a) * 137;
    rivets += `<circle cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="4.6" fill="#fff0c2" opacity="0.75"/><circle cx="${rx.toFixed(1)}" cy="${(ry + 1.4).toFixed(1)}" r="1.6" fill="#6b4218" opacity="0.6"/>`;
  }

  const dial = `<g data-layer="clock-face" transform="translate(284 326)">` +
    `<circle r="152" fill="url(#${p}-brass)" stroke="#4a2a10" stroke-width="8"/>` +
    `<circle r="140" fill="none" stroke="#6b431a" stroke-width="2.5" opacity="0.7"/>` +
    rivets +
    `<circle r="128" fill="url(#${p}-dial)" stroke="#5a3714" stroke-width="5"/>` +
    `<circle r="116" fill="none" stroke="#b98d4f" stroke-width="2"/>` +
    ticks +
    `<g class="${p}-second"><line x1="0" y1="16" x2="0" y2="-94" stroke="#2f8f84" stroke-width="3.5" stroke-linecap="round"/><circle cx="0" cy="-94" r="5" fill="#4fb3a6"/></g>` +
    `<line x1="0" y1="0" x2="-46" y2="-44" stroke="#3a2411" stroke-width="11" stroke-linecap="round"/>` +
    `<line x1="0" y1="0" x2="60" y2="-72" stroke="#2c1a0b" stroke-width="7.5" stroke-linecap="round"/>` +
    `<circle r="24" fill="url(#${p}-brass)" stroke="#4a2a10" stroke-width="4"/>` +
    `<circle r="12" fill="#3a1e0e"/>` +
    `<circle r="10" fill="url(#${p}-glow)" class="${p}-glow"/>` +
    `<circle cx="-6" cy="-7" r="3.5" fill="#fff6dd" opacity="0.8"/>` +
  `</g>`;

  const body =
    `<rect width="568" height="660" fill="url(#${p}-bg)"/>` +
    `<g data-layer="panel-lines">${panelLines}</g>` +
    `<g data-layer="steam-back" fill="none" stroke="#ffe2b8" stroke-linecap="round" class="${p}-steam">` +
      `<path d="M-10 214 C 40 170 26 120 78 96 C 108 80 114 52 104 26" stroke-width="24" opacity="0.14"/>` +
      `<path d="M578 244 C 528 208 544 152 496 126 C 464 108 458 76 470 48" stroke-width="22" opacity="0.12"/>` +
    `</g>` +
    `<g data-layer="gears-back">${gearsBack}</g>` +
    dial +
    `<g data-layer="gears-front">${gearsFront}</g>` +
    `<g data-layer="pipes">` +
      `<rect x="-20" y="588" width="152" height="36" rx="18" fill="url(#${p}-copper)" stroke="#4a2a12" stroke-width="4"/>` +
      `<rect x="34" y="580" width="14" height="52" rx="4" fill="url(#${p}-brass)" stroke="#4a2a12" stroke-width="3"/>` +
      `<rect x="86" y="580" width="14" height="52" rx="4" fill="url(#${p}-brass)" stroke="#4a2a12" stroke-width="3"/>` +
      `<rect x="436" y="588" width="152" height="36" rx="18" fill="url(#${p}-copper)" stroke="#4a2a12" stroke-width="4"/>` +
      `<rect x="468" y="580" width="14" height="52" rx="4" fill="url(#${p}-brass)" stroke="#4a2a12" stroke-width="3"/>` +
      `<rect x="520" y="580" width="14" height="52" rx="4" fill="url(#${p}-brass)" stroke="#4a2a12" stroke-width="3"/>` +
    `</g>` +
    `<g data-layer="steam-front" fill="none" stroke="#ffe9c8" stroke-linecap="round">` +
      `<path d="M180 642 C 206 612 186 592 206 572 C 222 558 216 540 206 528" stroke-width="10" opacity="0.24" class="${p}-steam"/>` +
      `<path d="M392 646 C 372 618 394 600 376 578 C 364 564 370 548 380 536" stroke-width="9" opacity="0.2" class="${p}-steam"/>` +
    `</g>` +
    `<g data-layer="embers">${embers}</g>` +
    `<g data-layer="sparkles">` +
      sparkle(58, 70, 8, '#ffe6ad', 0.8) + sparkle(520, 392, 7, '#ffe6ad', 0.7) + sparkle(320, 56, 6, '#ffd27a', 0.6) +
    `</g>`;

  return { defs, css, body };
}

// ------------------------------------------------------------------ Paper Crane

function miniCrane(x, y, s, rot, fill, accent, opacity = 0.85, cls = 'pc-mini') {
  return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})" opacity="${opacity}"><g class="${cls}">` +
    `<polygon points="-4,-4 -70,-78 -24,-86 14,-20" fill="${fill}"/>` +
    `<polygon points="-2,-4 64,-76 88,-44 22,8" fill="${fill}"/>` +
    `<polygon points="-34,18 0,-8 36,16 6,32" fill="${fill}"/>` +
    `<polygon points="-28,14 -88,0 -72,24 -18,32" fill="${accent}"/>` +
    `<polygon points="28,16 82,-32 92,-14 42,30" fill="${fill}"/>` +
    `<polygon points="82,-32 104,-38 90,-18" fill="${accent}"/>` +
    `</g></g>`;
}

function paperCraneArt(p) {
  const defs = `
    <linearGradient id="${p}-sky" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="660">
      <stop offset="0" stop-color="#15204c"/><stop offset="0.36" stop-color="#3a4c8f"/><stop offset="0.6" stop-color="#c4668b"/>
      <stop offset="0.8" stop-color="#f6a88a"/><stop offset="1" stop-color="#ffe2c6"/>
    </linearGradient>
    <radialGradient id="${p}-sun" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#fff8e8"/><stop offset="0.62" stop-color="#ffe2b8" stop-opacity="0.9"/><stop offset="1" stop-color="#ffd3a2" stop-opacity="0"/>
    </radialGradient>`;
  const css = `
    .${p}-crane{animation:${p}-crane 4.6s ease-in-out infinite alternate}
    @keyframes ${p}-crane{from{transform:translateY(-7px) rotate(-2deg)}to{transform:translateY(7px) rotate(2deg)}}
    .${p}-cloud-a{animation:${p}-cloud 9s ease-in-out infinite alternate}
    .${p}-cloud-b{animation:${p}-cloud 11s ease-in-out infinite alternate-reverse}
    @keyframes ${p}-cloud{from{transform:translateX(-9px)}to{transform:translateX(9px)}}
    .${p}-confetti-a{animation:${p}-confetti 6s ease-in-out infinite alternate}
    .${p}-confetti-b{animation:${p}-confetti 7.5s ease-in-out infinite alternate-reverse}
    @keyframes ${p}-confetti{from{transform:translateY(-8px) rotate(-10deg)}to{transform:translateY(8px) rotate(10deg)}}
    .${p}-seal{animation:${p}-seal 5s ease-in-out infinite alternate}
    @keyframes ${p}-seal{from{opacity:0.86}to{opacity:1}}`;

  const sunPts = [];
  for (let i = 0; i < 10; i++) {
    const a = ((i * 36 - 90) * Math.PI) / 180;
    sunPts.push(`${(568 * 0 + 432 + Math.cos(a) * 58).toFixed(1)},${(158 + Math.sin(a) * 58).toFixed(1)}`);
  }

  const foldedCloud = (x, y, s, opacity, cls, tone) =>
    `<g transform="translate(${x} ${y}) scale(${s})" opacity="${opacity}"><g class="${cls}">` +
    `<polygon points="-46,26 -30,4 -8,14 12,-4 38,12 58,30" fill="${tone}"/>` +
    `<polygon points="-8,14 12,-4 22,18 4,30" fill="#fff3e2" opacity="0.55"/>` +
    `<polygon points="12,-4 38,12 26,26 22,18" fill="#d9c9ee" opacity="0.6"/>` +
    `</g></g>`;

  const body =
    `<rect width="568" height="660" fill="url(#${p}-sky)"/>` +
    `<circle data-layer="sun" cx="432" cy="158" r="124" fill="url(#${p}-sun)"/>` +
    `<polygon points="${sunPts.join(' ')}" fill="#ffe7c2" opacity="0.92"/>` +
    `<polygon points="432,100 472,124 432,146 392,124" fill="#ffd3ac" opacity="0.75"/>` +
    `<polygon points="432,216 478,188 432,170 392,196" fill="#fff3df" opacity="0.7"/>` +
    `<g data-layer="folded-clouds">` +
      foldedCloud(104, 164, 1.05, 0.74, `${p}-cloud-a`, '#cdb8ee') +
      foldedCloud(448, 92, 0.78, 0.58, `${p}-cloud-b`, '#e6c9e8') +
      foldedCloud(310, 250, 0.62, 0.45, `${p}-cloud-a`, '#f0c4d2') +
    `</g>` +
    `<g data-layer="distant-cranes">` +
      miniCrane(126, 122, 0.42, -12, '#fff6ea', '#ff8a6b', 0.6, `${p}-cloud-b`) +
      miniCrane(508, 238, 0.3, 10, '#fff6ea', '#ff8a6b', 0.42, `${p}-cloud-a`) +
    `</g>` +
    `<g data-layer="paper-mountains-back">` +
      `<path d="M0 520 L88 356 L150 430 L230 296 L310 438 L380 348 L452 470 L522 388 L568 450 L568 660 L0 660 Z" fill="#4d5fa6" opacity="0.85"/>` +
      `<polygon points="230,296 310,438 262,438" fill="#7080c4" opacity="0.6"/>` +
      `<polygon points="380,348 452,470 414,470" fill="#3d4d96" opacity="0.65"/>` +
      `<polygon points="88,356 150,430 116,430" fill="#6b7bc4" opacity="0.5"/>` +
    `</g>` +
    `<g data-layer="paper-mountains-mid">` +
      `<path d="M0 566 L84 430 L162 502 L250 390 L342 520 L430 432 L512 522 L568 470 L568 660 L0 660 Z" fill="#2f3a7c"/>` +
      `<polygon points="250,390 342,520 300,520" fill="#4656a0" opacity="0.7"/>` +
      `<polygon points="430,432 512,522 468,522" fill="#242d68" opacity="0.7"/>` +
      `<polygon points="84,430 162,502 124,502" fill="#3e4c94" opacity="0.65"/>` +
    `</g>` +
    `<g data-layer="paper-ridge">` +
      `<path d="M0 612 L92 544 L192 594 L300 522 L410 602 L500 548 L568 592 L568 660 L0 660 Z" fill="#e78473" opacity="0.92"/>` +
      `<polygon points="300,522 410,602 354,602" fill="#ffb096" opacity="0.64"/>` +
      `<polygon points="92,544 192,594 148,594" fill="#ffb096" opacity="0.45"/>` +
      `<polygon points="500,548 568,592 532,592" fill="#c96358" opacity="0.55"/>` +
    `</g>` +
    `<g data-layer="hero" transform="translate(250 356) rotate(-10) scale(1.2)"><g class="${p}-crane">` +
      `<polygon points="-6,-8 -128,-148 -40,-166 22,-34" fill="#fff7ea"/>` +
      `<polygon points="-6,-8 -128,-148 -78,-92" fill="#ffe3cf"/>` +
      `<polygon points="-4,-6 112,-150 162,-82 34,10" fill="#ffe9d8"/>` +
      `<polygon points="-4,-6 112,-150 96,-84" fill="#ffc9b2"/>` +
      `<polygon points="-58,32 -2,-14 58,24 8,54" fill="#ffffff"/>` +
      `<polygon points="-58,32 8,54 22,30" fill="#ffd9c6"/>` +
      `<polygon points="-52,24 -158,-4 -132,40 -34,56" fill="#fff3e4"/>` +
      `<polygon points="-158,-4 -132,40 -110,8" fill="#ff6b4a"/>` +
      `<polygon points="48,26 142,-62 162,-30 72,52" fill="#fff7ea"/>` +
      `<polygon points="48,26 142,-62 120,-28" fill="#ffe0cc"/>` +
      `<polygon points="142,-62 180,-76 156,-42" fill="#ff6b4a"/>` +
      `<circle cx="152" cy="-57" r="2.6" fill="#2a1b3d"/>` +
      `<g fill="none" stroke="#c99f90" stroke-width="1.3" opacity="0.6">` +
        `<path d="M-6 -8 L-40 -166"/><path d="M-4 -6 L112 -150"/><path d="M-2 -14 L8 54"/>` +
        `<path d="M-52 24 L-132 40"/><path d="M48 26 L72 52"/><path d="M142 -62 L156 -42"/>` +
      `</g>` +
    `</g></g>` +
    `<g data-layer="paper-waves">` +
      `<path d="M0 640 L80 610 L152 634 L232 602 L312 636 L392 606 L472 630 L540 604 L568 616 L568 660 L0 660 Z" fill="#fff2df" opacity="0.22"/>` +
      `<path d="M0 656 L110 632 L214 652 L330 628 L446 652 L546 632 L568 642 L568 660 L0 660 Z" fill="#1f2550" opacity="0.35"/>` +
    `</g>` +
    `<g data-layer="companions">` +
      miniCrane(94, 280, 0.46, -14, '#fff7ea', '#ff6b4a', 0.9, `${p}-confetti-a`) +
      miniCrane(476, 420, 0.34, 8, '#fff7ea', '#ffb38a', 0.82, `${p}-confetti-b`) +
      miniCrane(456, 330, 0.22, -4, '#ffe7d6', '#ff6b4a', 0.65, `${p}-confetti-a`) +
    `</g>` +
    `<g data-layer="confetti">` +
      `<g transform="translate(150 440) rotate(18)"><g class="${p}-confetti-a"><polygon points="0,-9 9,6 -8,7" fill="#fff3e2" opacity="0.8"/></g></g>` +
      `<g transform="translate(360 480) rotate(-24)"><g class="${p}-confetti-b"><rect x="-6" y="-6" width="12" height="12" fill="#ff8a6b" opacity="0.75"/></g></g>` +
      `<g transform="translate(516 90) rotate(32)"><g class="${p}-confetti-a"><polygon points="0,-8 8,5 -7,6" fill="#fff3e2" opacity="0.7"/></g></g>` +
      `<g transform="translate(210 98) rotate(-12)"><g class="${p}-confetti-b"><rect x="-5" y="-5" width="10" height="10" fill="#ffb38a" opacity="0.7"/></g></g>` +
    `</g>` +
    `<g data-layer="seal" transform="translate(492 574) rotate(-4)" class="${p}-seal">` +
      `<rect x="-27" y="-27" width="54" height="54" rx="8" fill="#d94e36"/>` +
      `<rect x="-20" y="-20" width="40" height="40" rx="4" fill="none" stroke="#fff1e2" stroke-width="2.4" opacity="0.9"/>` +
      `<path d="M-13 9 L0 -12 L13 9 L5 5 L0 13 L-5 5 Z" fill="#fff1e2"/>` +
    `</g>`;

  return { defs, css, body };
}

// ------------------------------------------------------------ card face

function finishOverlay(card, p) {
  const finish = card.material?.finish ?? 'gloss';
  const sheen = esc(card.material?.sheen ?? '#ffffff');
  const c = card.colors;
  if (finish === 'holo') {
    const defs = `
      <linearGradient id="${p}-holo" gradientUnits="userSpaceOnUse" x1="36" y1="86" x2="604" y2="746">
        <stop offset="0" stop-color="#ff9de2"/><stop offset="0.28" stop-color="#9df2ff"/><stop offset="0.52" stop-color="#ffe38a"/>
        <stop offset="0.76" stop-color="#c7a8ff"/><stop offset="1" stop-color="#ff9de2"/>
      </linearGradient>`;
    const overlay =
      `<g clip-path="url(#${p}-window)"><rect x="36" y="86" width="568" height="660" fill="url(#${p}-holo)" opacity="0.16"/>` +
      `<polygon points="36,86 220,86 36,420" fill="#ffffff" opacity="0.10"/>` +
      `<polygon points="604,746 404,746 604,420" fill="${sheen}" opacity="0.10"/></g>`;
    return { defs, overlay };
  }
  if (finish === 'foil') {
    const defs = `
      <pattern id="${p}-foil" width="15" height="15" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
        <line x1="0" y1="0" x2="0" y2="15" stroke="#ffffff" stroke-width="1" opacity="0.4"/>
      </pattern>`;
    const overlay =
      `<g clip-path="url(#${p}-window)"><rect x="36" y="86" width="568" height="660" fill="${sheen}" opacity="0.13"/>` +
      `<rect x="36" y="86" width="568" height="660" fill="url(#${p}-foil)" opacity="0.34"/>` +
      `<polygon points="36,86 250,86 36,440" fill="#ffffff" opacity="0.12"/>` +
      `<polygon points="604,746 420,746 604,450" fill="#ffffff" opacity="0.12"/></g>`;
    return { defs, overlay };
  }
  if (finish === 'brass') {
    const defs = `
      <pattern id="${p}-brushed" width="8" height="8" patternUnits="userSpaceOnUse">
        <line x1="0" y1="2" x2="8" y2="2" stroke="#fff4d6" stroke-width="0.8" opacity="0.35"/>
        <line x1="0" y1="6" x2="8" y2="6" stroke="#2a160b" stroke-width="0.8" opacity="0.22"/>
      </pattern>`;
    const overlay =
      `<g clip-path="url(#${p}-window)"><rect x="36" y="86" width="568" height="660" fill="url(#${p}-brushed)" opacity="0.42"/>` +
      `<rect x="36" y="86" width="568" height="660" fill="${sheen}" opacity="0.08"/></g>`;
    return { defs, overlay };
  }
  if (finish === 'matte') {
    const defs = `
      <pattern id="${p}-paper" width="10" height="10" patternUnits="userSpaceOnUse">
        <circle cx="2" cy="3" r="0.9" fill="#2a1b3d" opacity="0.14"/>
        <circle cx="7" cy="8" r="0.7" fill="#ffffff" opacity="0.3"/>
        <line x1="0" y1="5" x2="10" y2="5.4" stroke="#ffffff" stroke-width="0.4" opacity="0.16"/>
      </pattern>`;
    const overlay =
      `<g clip-path="url(#${p}-window)"><rect x="36" y="86" width="568" height="660" fill="url(#${p}-paper)" opacity="0.55"/>` +
      `<polygon points="36,86 604,86 604,300 36,420" fill="#ffffff" opacity="0.05"/></g>`;
    return { defs, overlay };
  }
  if (finish === 'pearl') {
    const defs = `
      <radialGradient id="${p}-pearl" cx="0.4" cy="0.34" r="0.72">
        <stop offset="0" stop-color="#ffffff" stop-opacity="0.32"/><stop offset="0.55" stop-color="${sheen}" stop-opacity="0.12"/><stop offset="1" stop-color="${c.accent}" stop-opacity="0.08"/>
      </radialGradient>`;
    const overlay =
      `<g clip-path="url(#${p}-window)"><rect x="36" y="86" width="568" height="660" fill="url(#${p}-pearl)"/>` +
      `<path d="M70 660 C 180 520 360 380 604 300" fill="none" stroke="#ffffff" stroke-width="16" opacity="0.10"/></g>`;
    return { defs, overlay };
  }
  // Gloss (default)
  const defs = `
    <linearGradient id="${p}-gloss" gradientUnits="userSpaceOnUse" x1="36" y1="86" x2="604" y2="746">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.32"/><stop offset="0.3" stop-color="#ffffff" stop-opacity="0.04"/>
      <stop offset="0.62" stop-color="#ffffff" stop-opacity="0"/><stop offset="0.86" stop-color="${sheen}" stop-opacity="0.14"/><stop offset="1" stop-color="#ffffff" stop-opacity="0.05"/>
    </linearGradient>`;
  const overlay =
    `<g clip-path="url(#${p}-window)"><rect x="36" y="86" width="568" height="660" fill="url(#${p}-gloss)"/>` +
    `<path d="M64 470 C 170 330 320 210 604 140" fill="none" stroke="#ffffff" stroke-width="24" opacity="0.10" stroke-linecap="round"/></g>`;
  return { defs, overlay };
}

const ART_BUILDERS = {
  'strawberry-cloud': strawberryArt,
  'midnight-cat': midnightArt,
  'ocean-melody': oceanArt,
  'sakura-dream': sakuraArt,
  clockwork: clockworkArt,
  'paper-crane': paperCraneArt
};

function buildArt(card) {
  const builder = ART_BUILDERS[card.id] ?? strawberryArt;
  return builder(card.id);
}

/// The illustration alone (568 x 660 design units), layered and animated.
export function cardArtSvg(card, width = ART_WIDTH, height = ART_HEIGHT) {
  const p = card.id;
  const art = buildArt(card);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ART_WIDTH} ${ART_HEIGHT}" width="${width}" height="${height}">` +
    `<defs>${art.defs}<style>${art.css}</style>` +
    `<clipPath id="${p}-art-frame"><rect width="${ART_WIDTH}" height="${ART_HEIGHT}"/></clipPath></defs>` +
    `<g clip-path="url(#${p}-art-frame)">${art.body}</g></svg>`;
}

/// The complete card face: themed frame, artwork window with material finish,
/// series strip, name plate and tagline.
export function cardFrontSvg(card, width = CARD_WIDTH, height = CARD_HEIGHT) {
  const p = card.id;
  const c = card.colors;
  const art = buildArt(card);
  const finish = finishOverlay(card, p);
  const frameGrad = `<linearGradient id="${p}-frame" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="640" y2="896">` +
    `<stop offset="0" stop-color="#ffffff"/><stop offset="0.18" stop-color="${c.glow}"/><stop offset="0.45" stop-color="${c.primary}"/>` +
    `<stop offset="0.7" stop-color="${c.secondary}"/><stop offset="0.88" stop-color="${c.primary}"/><stop offset="1" stop-color="#ffffff"/></linearGradient>`;
  const plateGrad = `<linearGradient id="${p}-plate" gradientUnits="userSpaceOnUse" x1="0" y1="746" x2="0" y2="896">` +
    `<stop offset="0" stop-color="#000000" stop-opacity="0"/><stop offset="0.4" stop-color="#000000" stop-opacity="0.35"/><stop offset="1" stop-color="#000000" stop-opacity="0.55"/></linearGradient>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}" width="${width}" height="${height}">` +
    `<defs>${art.defs}<style>${art.css}</style>${finish.defs}${frameGrad}${plateGrad}` +
      `<clipPath id="${p}-outer"><rect width="640" height="896" rx="46"/></clipPath>` +
      `<clipPath id="${p}-window"><rect x="36" y="86" width="568" height="660" rx="24"/></clipPath>` +
    `</defs>` +
    // Outer frame and dark inner plate
    `<g clip-path="url(#${p}-outer)"><rect width="640" height="896" fill="url(#${p}-frame)"/>` +
      `<rect x="20" y="20" width="600" height="856" rx="32" fill="${c.dark}"/></g>` +
    // Artwork window: translated 568x660 illustration, clipped to rounded window
    `<g clip-path="url(#${p}-window)"><g transform="translate(36 86)">${art.body}</g>${finish.overlay}</g>` +
    `<rect x="36" y="86" width="568" height="660" rx="24" fill="none" stroke="#ffffff" stroke-opacity="0.5" stroke-width="3"/>` +
    // Top strip
    `<text x="42" y="62" fill="#ffffff" fill-opacity="0.86" font-family="${FONT}" font-weight="700" font-size="19">${esc(card.series.toUpperCase())}</text>` +
    `<text x="526" y="62" text-anchor="end" fill="${c.glow}" font-family="${FONT}" font-weight="700" font-size="19">${esc(card.rarity.toUpperCase())}</text>` +
    `<rect x="-11" y="-11" width="22" height="22" fill="${c.primary}" stroke="#ffffff" stroke-width="2.5" transform="translate(574 55) rotate(45)"/>` +
    // Name plate
    `<rect x="24" y="746" width="592" height="126" fill="url(#${p}-plate)"/>` +
    `<text x="320" y="814" text-anchor="middle" fill="#ffffff" font-family="${FONT}" font-weight="800" font-size="44" letter-spacing="0.4">${esc(card.name.toUpperCase())}</text>` +
    `<text x="320" y="848" text-anchor="middle" fill="${c.glow}" font-family="${FONT}" font-weight="600" font-size="18">${esc(card.tagline)}</text>` +
    `<text x="320" y="876" text-anchor="middle" fill="#ffffff" fill-opacity="0.38" font-family="${FONT}" font-weight="700" font-size="13" letter-spacing="3">${getLang() === 'zh' ? '卡 牌 竞 速' : 'C A R D S H I F T   R A C I N G'}</text>` +
    `<rect x="8" y="8" width="624" height="880" rx="40" fill="none" stroke="#ffffff" stroke-opacity="0.35" stroke-width="2"/>` +
    `<rect x="15" y="15" width="610" height="866" rx="36" fill="none" stroke="${c.glow}" stroke-opacity="0.38" stroke-width="1.5"/>` +
    `<rect x="46" y="96" width="548" height="640" rx="18" fill="none" stroke="#ffffff" stroke-opacity="0.32" stroke-width="1.5"/>` +
  `</svg>`;
}

const dataURLCache = new Map();

function svgDataURL(key, builder) {
  if (!dataURLCache.has(key)) {
    dataURLCache.set(key, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(builder())}`);
  }
  return dataURLCache.get(key);
}

export function cardArtDataURL(card, width = ART_WIDTH, height = ART_HEIGHT) {
  return svgDataURL(`art:${getLang()}:${card.id}:${width}x${height}`, () => cardArtSvg(card, width, height));
}

export function cardFrontDataURL(card, width = CARD_WIDTH, height = CARD_HEIGHT) {
  return svgDataURL(`front:${getLang()}:${card.id}:${width}x${height}`, () => cardFrontSvg(card, width, height));
}
