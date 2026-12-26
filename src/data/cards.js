// The six launch cards of CardShift Racing. Every card's look and feel
// (SVG artwork, car shape, trail, transformation choreography, card material
// and handling) is described here once and read by the card renderer, the
// transformation scene, the collection and the race.

import { getLang } from '../i18n.js';

export const CARDS = [
  {
    id: 'strawberry-cloud',
    name: 'Strawberry Cloud',
    shortName: 'Strawberry',
    series: 'Sweet Dreams',
    tagline: 'Sweet drift. Cloud-soft landings.',
    blurb: 'A plump berry racer that skates through corners on a pocket of pink cloud.',
    artDescription: 'A beaming strawberry sits on a bank of cotton-candy clouds while a pastel sun fans soft rays behind it. Glossy seeds, floating berries and sugar-pink sparkles keep the whole illustration bright and playful.',
    frameName: 'Berry-ribbon frame',
    rarity: 'Starter',
    supply: 100,
    colors: {
      primary: '#ff4f8b',
      secondary: '#ffe3f0',
      accent: '#ff2e63',
      glow: '#ff8fc4',
      dark: '#5c1638'
    },
    // 1..10 for the card detail bars. The race uses the real numbers below.
    displayStats: {
      speed: 7.6,
      acceleration: 8.4,
      handling: 8.2,
      stability: 7.2,
      boost: 8.0
    },
    stats: { topSpeed: 46.4, accel: 30.2, handling: 0.95, stability: 0.64, boost: 0.60 },
    transform: {
      choreography: 'cloud-swirl',
      duration: 4.0,
      flash: '#ffd9ea',
      revealSpin: -0.55,
      revealDirection: 1
    },
    fx: 'berry',
    trail: { style: 'cloud', color: '#ffd6e7', accent: '#ff4f8b', dust: '#ffe6f0' },
    material: { finish: 'gloss', name: 'Glossy berry laminate', sheen: '#ffd7e6' }
  },
  {
    id: 'midnight-cat',
    name: 'Midnight Cat',
    shortName: 'Midnight',
    series: 'Neon Nocturne',
    tagline: 'Silent speed under the neon moon.',
    blurb: 'A shadow-sleek coupe with twin ear fins and eyes that cut through the dark.',
    artDescription: 'A midnight-black cat with crescent-gold eyes perches before a violet skyline, a thin crescent moon hanging beside its pointed ears. Stars, neon horizon glow and a purple halo carve its silhouette out of the dark.',
    frameName: 'Nocturne neon frame',
    rarity: 'Starter',
    supply: 250,
    colors: {
      primary: '#8b5cff',
      secondary: '#1a0f3d',
      accent: '#ff4fd8',
      glow: '#a37bff',
      dark: '#0b0620'
    },
    displayStats: {
      speed: 8.8,
      acceleration: 7.4,
      handling: 8.9,
      stability: 7.6,
      boost: 7.4
    },
    stats: { topSpeed: 47.8, accel: 28.6, handling: 0.99, stability: 0.58, boost: 0.58 },
    transform: {
      choreography: 'shadow-dash',
      duration: 3.8,
      flash: '#cdb4ff',
      revealSpin: -0.72,
      revealDirection: -1
    },
    fx: 'shards',
    trail: { style: 'shard', color: '#b58cff', accent: '#ff4fd8', dust: '#cdb4ff' },
    material: { finish: 'holo', name: 'Midnight holo foil', sheen: '#a37bff' }
  },
  {
    id: 'ocean-melody',
    name: 'Ocean Melody',
    shortName: 'Ocean',
    series: 'Tidal Symphony',
    tagline: 'Ride the rhythm of the tide.',
    blurb: 'A wave-shaped roadster that flows from apex to apex like a chorus.',
    artDescription: 'A turquoise wave curls into a crest of white foam beneath shafts of undersea light, sending musical notes and glassy bubbles drifting across the blue. Deep navy water anchors the bright aqua horizon.',
    frameName: 'Tidal glass frame',
    rarity: 'Starter',
    supply: 500,
    colors: {
      primary: '#19c8d8',
      secondary: '#e8fbff',
      accent: '#4f7dff',
      glow: '#57e6ff',
      dark: '#08306b'
    },
    displayStats: {
      speed: 8.1,
      acceleration: 8.1,
      handling: 8.5,
      stability: 8.8,
      boost: 8.6
    },
    stats: { topSpeed: 46.9, accel: 28.9, handling: 0.96, stability: 0.68, boost: 0.66 },
    transform: {
      choreography: 'tide-rise',
      duration: 4.2,
      flash: '#c9f7ff',
      revealSpin: -0.42,
      revealDirection: 1
    },
    fx: 'bubbles',
    trail: { style: 'bubble', color: '#8af2ff', accent: '#19c8d8', dust: '#c9f7ff' },
    material: { finish: 'pearl', name: 'Pearl-aqua card stock', sheen: '#9ff0ff' }
  },
  {
    id: 'sakura-dream',
    name: 'Sakura Dream',
    shortName: 'Sakura',
    series: 'Blossom Reverie',
    tagline: 'Drift soft as falling blossom.',
    blurb: 'A moonlit kitsune roadster that dances through corners on a swirl of petals.',
    artDescription: 'A snow-white moon-fox rests beneath a blossom-laden branch while a huge rose moon rises over violet mountains and a lantern-lit pagoda. Loose petals drift across the dusk sky, catching the last warm light.',
    frameName: 'Hanami lacquer frame',
    rarity: 'Launch',
    supply: 500,
    colors: {
      primary: '#ff6fa5',
      secondary: '#ffe4ef',
      accent: '#ff3d77',
      glow: '#ffb1cf',
      dark: '#3b1436'
    },
    displayStats: {
      speed: 8.2,
      acceleration: 8.7,
      handling: 9.2,
      stability: 7.4,
      boost: 8.1
    },
    stats: { topSpeed: 47.2, accel: 30.0, handling: 1.03, stability: 0.62, boost: 0.63 },
    transform: {
      choreography: 'petal-storm',
      duration: 4.1,
      flash: '#ffd6e6',
      revealSpin: -0.62,
      revealDirection: 1
    },
    fx: 'petals',
    trail: { style: 'petal', color: '#ffc2da', accent: '#ff5f9e', dust: '#ffeaf2' },
    material: { finish: 'foil', name: 'Rose-foil card stock', sheen: '#ffd1e3' }
  },
  {
    id: 'clockwork',
    name: 'Clockwork',
    shortName: 'Clockwork',
    series: 'Brass & Steam',
    tagline: 'Precision forged in brass.',
    blurb: 'A ticking brass loco-roadster that builds speed like a mainspring and never breaks rhythm.',
    artDescription: 'Interlocking brass and copper gears turn around a parchment clock face, lit by a warm furnace glow against dark workshop walls. Steam curls past rivets and patina-green pinions, catching on a bright golden heart at the centre.',
    frameName: 'Brass gear frame',
    rarity: 'Launch',
    supply: 300,
    colors: {
      primary: '#e0a04a',
      secondary: '#fff0cf',
      accent: '#4fb3a6',
      glow: '#ffcc7a',
      dark: '#2a160b'
    },
    displayStats: {
      speed: 9.0,
      acceleration: 7.0,
      handling: 7.6,
      stability: 9.0,
      boost: 8.2
    },
    stats: { topSpeed: 48.3, accel: 28.0, handling: 0.91, stability: 0.74, boost: 0.64 },
    transform: {
      choreography: 'gear-assemble',
      duration: 4.3,
      flash: '#ffe0a3',
      revealSpin: -0.5,
      revealDirection: -1
    },
    fx: 'gears',
    trail: { style: 'gear', color: '#ffd27a', accent: '#e0853a', dust: '#fff0cf' },
    material: { finish: 'brass', name: 'Brushed brass card stock', sheen: '#ffe2a8' }
  },
  {
    id: 'paper-crane',
    name: 'Paper Crane',
    shortName: 'Crane',
    series: 'Folded Sky',
    tagline: 'Light as a wish, sharp as a fold.',
    blurb: 'An origami flyer with featherweight handling and a trail of drifting paper folds.',
    artDescription: 'An origami crane in warm cream and coral rides the wind above faceted paper mountains, with folded clouds drifting past a cream-paper sun. Crisp crease lines and a red seal stamp give the whole scene the feel of a hand-folded keepsake.',
    frameName: 'Folded-paper frame',
    rarity: 'Launch',
    supply: 750,
    colors: {
      primary: '#ff6b4a',
      secondary: '#fff3e2',
      accent: '#3d4f9c',
      glow: '#ffb38a',
      dark: '#1f2550'
    },
    displayStats: {
      speed: 7.4,
      acceleration: 9.0,
      handling: 9.3,
      stability: 6.8,
      boost: 8.4
    },
    stats: { topSpeed: 46.2, accel: 30.8, handling: 1.05, stability: 0.56, boost: 0.62 },
    transform: {
      choreography: 'paper-unfold',
      duration: 4.0,
      flash: '#fff1dc',
      revealSpin: -0.48,
      revealDirection: 1
    },
    fx: 'paper',
    trail: { style: 'paper', color: '#fff1dc', accent: '#ff6b4a', dust: '#ffe3d1' },
    material: { finish: 'matte', name: 'Cotton-paper card stock', sheen: '#ffe9d6' }
  }
];

// Simplified Chinese card text. The card objects expose these through getters
// so every screen, canvas texture and SVG card face follows the language
// setting without being rebuilt by hand.
const ZH_CARD_TEXT = {
  'strawberry-cloud': {
    name: '草莓云朵',
    shortName: '草莓',
    series: '甜美梦境',
    tagline: '甜蜜漂移，云端般轻柔落地。',
    blurb: '一颗圆润的草莓赛车手，踏着粉色云垫滑过弯道。',
    artDescription: '一颗笑眯眯的草莓坐在棉花糖云朵上，柔和的粉彩太阳在身后洒下光芒。光泽的草莓籽、飘浮的草莓与糖粉色星光让整幅插画明快俏皮。',
    frameName: '莓果缎带边框',
    rarity: '初始',
    materialName: '光泽莓果卡膜'
  },
  'midnight-cat': {
    name: '午夜灵猫',
    shortName: '午夜',
    series: '霓虹夜曲',
    tagline: '霓虹月下，无声疾驰。',
    blurb: '暗影般流畅的双门跑车，拥有双耳鳍片和洞穿黑夜的双眼。',
    artDescription: '一只午夜黑猫蹲坐在紫色天际线前，弯月般的金色双眸闪耀，尖耳旁悬着一弯细月。繁星、霓虹地平线辉光与紫色光晕勾勒出它的暗夜剪影。',
    frameName: '夜曲霓虹边框',
    rarity: '初始',
    materialName: '午夜镭射箔卡'
  },
  'ocean-melody': {
    name: '海洋旋律',
    shortName: '海洋',
    series: '潮汐交响',
    tagline: '随潮汐的节奏驰骋。',
    blurb: '海浪造型的敞篷跑车，如合唱般从弯心流向弯心。',
    artDescription: '碧绿海浪卷起白色浪花，海底光束倾泻而下，音符与琉璃般的泡泡在蔚蓝中飘荡。深蓝海水托起明亮的碧蓝海平线。',
    frameName: '潮汐玻璃边框',
    rarity: '初始',
    materialName: '珍珠碧蓝卡纸'
  },
  'sakura-dream': {
    name: '樱花之梦',
    shortName: '樱花',
    series: '落樱遐想',
    tagline: '如落樱般轻盈漂移。',
    blurb: '月下狐灵跑车，伴随花瓣旋涡在弯道间起舞。',
    artDescription: '雪白月狐静卧在繁花枝下，巨大玫瑰色满月从紫色群山与灯火通明的宝塔后升起。飘散的花瓣掠过暮色天空，映出最后一缕暖光。',
    frameName: '花见漆器边框',
    rarity: '首发',
    materialName: '玫瑰箔卡纸'
  },
  clockwork: {
    name: '发条机关',
    shortName: '发条',
    series: '黄铜与蒸汽',
    tagline: '以黄铜铸就的精准。',
    blurb: '一辆滴答作响的黄铜蒸汽机车跑车，如发条般积蓄速度，从不乱了节奏。',
    artDescription: '黄铜与紫铜齿轮围绕羊皮纸钟面咬合转动，温暖炉火照亮昏暗的工坊墙面。蒸汽掠过铆钉与铜绿小齿轮，在中央明亮金色心脏上凝成水光。',
    frameName: '黄铜齿轮边框',
    rarity: '首发',
    materialName: '拉丝黄铜卡纸'
  },
  'paper-crane': {
    name: '纸鹤',
    shortName: '纸鹤',
    series: '折纸天空',
    tagline: '轻如心愿，利如折痕。',
    blurb: '折纸飞行者，拥有轻羽般的操控与一路飘散的纸折尾迹。',
    artDescription: '暖米色与珊瑚色的折纸鹤乘着风，飞越棱角分明的纸山，折纸云朵掠过米纸太阳。清晰的折痕与红色印章让整幅画面宛如手工折叠的纪念品。',
    frameName: '折纸边框',
    rarity: '首发',
    materialName: '棉纸卡纸'
  }
};

const CARD_TEXT_FIELDS = [
  'name', 'shortName', 'series', 'tagline', 'blurb',
  'artDescription', 'frameName', 'rarity'
];

for (const card of CARDS) {
  const zh = ZH_CARD_TEXT[card.id] ?? {};
  const en = {};
  for (const field of CARD_TEXT_FIELDS) {
    en[field] = card[field];
    Object.defineProperty(card, field, {
      enumerable: true,
      configurable: true,
      get() {
        return getLang() === 'zh' && zh[field] ? zh[field] : en[field];
      }
    });
  }
  if (card.material) {
    const enName = card.material.name;
    const zhName = zh.materialName ?? enName;
    Object.defineProperty(card.material, 'name', {
      enumerable: true,
      configurable: true,
      get() {
        return getLang() === 'zh' ? zhName : enName;
      }
    });
  }
}

// The three starter cards remain the welcome set in the collection.
export const STARTER_CARDS = CARDS.slice(0, 3);

// Five rule-based rivals. They drive five of the six launch cars.
export const AI_DRIVERS = [
  {
    name: 'Rex Rivera',
    carId: 'strawberry-cloud',
    topSpeed: 45.9,
    accel: 29.6,
    handling: 0.93,
    stability: 0.62,
    laneBias: -1.5,
    pace: 0.985,
    color: '#ff6f9f'
  },
  {
    name: 'Nyx Vega',
    carId: 'midnight-cat',
    topSpeed: 46.8,
    accel: 28.4,
    handling: 0.97,
    stability: 0.58,
    laneBias: 1.4,
    pace: 0.99,
    color: '#a982ff'
  },
  {
    name: 'Marina Tide',
    carId: 'ocean-melody',
    topSpeed: 46.2,
    accel: 29.0,
    handling: 0.95,
    stability: 0.66,
    laneBias: -0.5,
    pace: 0.98,
    color: '#38e3e3'
  },
  {
    name: 'Juno Blaze',
    carId: 'sakura-dream',
    topSpeed: 46.1,
    accel: 29.8,
    handling: 0.92,
    stability: 0.62,
    laneBias: 1.0,
    pace: 0.975,
    color: '#ff8fc4'
  },
  {
    name: 'Echo Wave',
    carId: 'paper-crane',
    topSpeed: 45.6,
    accel: 28.5,
    handling: 0.96,
    stability: 0.66,
    laneBias: 0.0,
    pace: 0.97,
    color: '#ffb38a'
  }
];

export function cardById(id) {
  return CARDS.find((card) => card.id === id) ?? CARDS[0];
}

/// A card's accent colour as a THREE-friendly CSS string.
export function rgba(hex, alpha = 1) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
