// Shared markup for the Championship trophy card reward. The card is a
// collectible honour shown on the Championship rules screen and in final
// results; it is drawn from CSS and a Lucide trophy symbol, so it follows the
// game's language setting without any extra bitmap assets.

import { t } from './i18n.js';
import { iconDataURI } from './icons.js';
import { TROPHY_CARD } from './modes.js';

function esc(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/// Returns HTML for the trophy card. `earned` styles it as unlocked gold;
/// otherwise it appears as a locked preview of the Championship prize.
export function trophyCardHTML(earned = true) {
  const icon = iconDataURI('trophy', earned ? '#3a2500' : '#d9cff7');
  const iconStyle = icon ? ` style="background-image:url('${icon}')"` : '';
  return `<div class="cs-trophy-card${earned ? ' is-earned' : ' is-locked'}" style="--trophy-primary:${TROPHY_CARD.colors.primary};--trophy-glow:${TROPHY_CARD.colors.glow};--trophy-dark:${TROPHY_CARD.colors.dark}">` +
    `<div class="cs-trophy-card-inner">` +
      `<span class="cs-trophy-card-series">${esc(t(TROPHY_CARD.series))}</span>` +
      `<span class="cs-trophy-card-emblem"${iconStyle}></span>` +
      `<strong class="cs-trophy-card-name">${esc(t(TROPHY_CARD.name))}</strong>` +
      `<span class="cs-trophy-card-tag">${esc(t(TROPHY_CARD.tagline))}</span>` +
      `<span class="cs-trophy-card-ribbon">${esc(earned ? t('Champion') : t('Locked'))}</span>` +
    `</div>` +
  `</div>`;
}
