// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Ashen Citadel SVG Card Theme & Vector Icons
// Licensed under MIT License

export const CARD_THEME = {
  bgTop: '#0d1019',
  bgBottom: '#080a10',
  surface: '#141825',
  surfaceAlt: '#1a2030',
  surfaceRaised: '#1f263a',
  border: '#2d354d',
  borderGold: '#705528',
  ember: '#e6b048',
  emberGlow: '#fdda82',
  parchment: '#faf7f0',
  ash: '#b8b3a8',
  muted: '#7d859c',
  verdant: '#4ee0a8',
  verdantBg: '#102b24',
  blood: '#f87171',
  bloodBg: '#31171b',
  arcane: '#c6acff',
  arcaneBg: '#231b38',
  sky: '#70d4ff',
  skyBg: '#122636',
  amber: '#fbbf24',
  amberBg: '#2d2310',
  fontFamily: 'Inter',
} as const;

export interface RarityStyle {
  accent: string;
  bg: string;
  border: string;
  text: string;
}

export const CARD_RARITY: Record<string, RarityStyle> = {
  common: { accent: '#9ca3af', bg: '#1e2330', border: '#3f475c', text: '#d1d5db' },
  uncommon: { accent: '#4ee0a8', bg: '#102a22', border: '#1f6e52', text: '#6ee7b7' },
  rare: { accent: '#60a5fa', bg: '#13243e', border: '#2759a5', text: '#93c5fd' },
  epic: { accent: '#c084fc', bg: '#251738', border: '#6b33a8', text: '#d8b4fe' },
  legendary: { accent: '#f59e0b', bg: '#30200d', border: '#b46910', text: '#fcd34d' },
};

export function getRarityStyle(rarity: string): RarityStyle {
  return CARD_RARITY[rarity] ?? CARD_RARITY.common;
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function stripMarkdownAndEmoji(raw: string): string {
  return raw
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function clipText(raw: string, maxChars: number): string {
  const clean = raw.trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

export function svgDefs(): string {
  return `
    <defs>
      <linearGradient id="bgGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${CARD_THEME.bgTop}" />
        <stop offset="100%" stop-color="${CARD_THEME.bgBottom}" />
      </linearGradient>
      <linearGradient id="headerGlow" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#e6b048" stop-opacity="0.22" />
        <stop offset="50%" stop-color="#e6b048" stop-opacity="0.04" />
        <stop offset="100%" stop-color="#70d4ff" stop-opacity="0.14" />
      </linearGradient>
      <linearGradient id="goldBar" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#fdda82" />
        <stop offset="100%" stop-color="#c98e27" />
      </linearGradient>
      <linearGradient id="rateGood" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#34d399" />
        <stop offset="100%" stop-color="#10b981" />
      </linearGradient>
      <linearGradient id="rateMid" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#fcd34d" />
        <stop offset="100%" stop-color="#d97706" />
      </linearGradient>
      <linearGradient id="rateLow" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#f87171" />
        <stop offset="100%" stop-color="#dc2626" />
      </linearGradient>
    </defs>
  `;
}

/** Crisp 16x16-style inline vector icons placed via translate(x,y) scale(s). */
export function svgIcon(name: string, x: number, y: number, color: string, size = 18): string {
  const s = (size / 24).toFixed(3);
  let path = '';
  switch (name) {
    case 'coin':
      path = `<circle cx="12" cy="12" r="9" fill="none" stroke="${color}" stroke-width="2.2"/><path d="M12 7v10M9.5 9.5h4a1.5 1.5 0 0 1 0 3h-3a1.5 1.5 0 0 0 0 3h4" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round"/>`;
      break;
    case 'shard':
      path = `<polygon points="12,2 20,9 12,22 4,9" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="2" stroke-linejoin="round"/><path d="M4 9h16M12 2l3 7-3 13-3-13 3-7" fill="none" stroke="${color}" stroke-width="1.4" stroke-linejoin="round"/>`;
      break;
    case 'anvil':
    case 'weapon':
      path = `<path d="M14.5 3.5l6 6-9.5 9.5-3.5-3.5L17 6M7.5 15.5L4 19M5.5 13.5l5 5" fill="none" stroke="${color}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>`;
      break;
    case 'offhand':
    case 'shield':
      path = `<path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z" fill="${color}" fill-opacity="0.16" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>`;
      break;
    case 'head':
    case 'crown':
      path = `<path d="M3 18l2-10 4.5 4L12 6l2.5 6L19 8l2 10H3z" fill="${color}" fill-opacity="0.18" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>`;
      break;
    case 'armor':
      path = `<path d="M7 4l5 3 5-3 4 4-3 3v9H6v-9L3 8l4-4z" fill="${color}" fill-opacity="0.16" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>`;
      break;
    case 'gloves':
      path = `<path d="M8 13V6a2 2 0 1 1 4 0v4m0-4a2 2 0 1 1 4 0v5m0-3a2 2 0 1 1 4 0v6a6 6 0 0 1-6 6h-2a6 6 0 0 1-6-6v-3a2 2 0 1 1 2 2" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>`;
      break;
    case 'boots':
      path = `<path d="M7 4h6v8l5 3a2 2 0 0 1 1 1.7V20H5v-3l2-2V4z" fill="${color}" fill-opacity="0.16" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>`;
      break;
    case 'amulet':
      path = `<path d="M7 4c0 5 10 5 10 0" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="14" r="5.5" fill="${color}" fill-opacity="0.18" stroke="${color}" stroke-width="2"/>`;
      break;
    case 'ring':
      path = `<circle cx="12" cy="14" r="6" fill="none" stroke="${color}" stroke-width="2.2"/><polygon points="12,4 15,7.5 12,9.5 9,7.5" fill="${color}"/>`;
      break;
    case 'potion':
      path = `<path d="M9 3h6M10 3v5l-5 9a3 3 0 0 0 2.6 4.5h8.8A3 3 0 0 0 19 17l-5-9V3" fill="${color}" fill-opacity="0.16" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M7.5 15h9" stroke="${color}" stroke-width="1.8"/>`;
      break;
    case 'pet':
      path = `<circle cx="7.5" cy="9.5" r="2" fill="${color}"/><circle cx="12" cy="7" r="2" fill="${color}"/><circle cx="16.5" cy="9.5" r="2" fill="${color}"/><path d="M7 16c0-2.8 2.2-5 5-5s5 2.2 5 5c0 2-1.8 3.5-5 3.5S7 18 7 16z" fill="${color}"/>`;
      break;
    case 'mount':
      path = `<path d="M13 4l4 3-1 3 3 4-2 6h-3l-1-4-4 1-2 3H5l1-5 2-4 1-5 4-2z" fill="${color}" fill-opacity="0.2" stroke="${color}" stroke-width="1.8" stroke-linejoin="round"/>`;
      break;
    case 'star':
      path = `<polygon points="12,2.5 15,9 22,9.7 16.7,14.3 18.2,21.2 12,17.6 5.8,21.2 7.3,14.3 2,9.7 9,9" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="1.8" stroke-linejoin="round"/>`;
      break;
    case 'check':
      path = `<path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`;
      break;
    case 'lock':
      path = `<rect x="5" y="11" width="14" height="10" rx="2" fill="none" stroke="${color}" stroke-width="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="${color}" stroke-width="2"/>`;
      break;
    case 'bolt':
      path = `<polygon points="13,2 4,14 11,14 10,22 20,10 13,10" fill="${color}" fill-opacity="0.25" stroke="${color}" stroke-width="1.8" stroke-linejoin="round"/>`;
      break;
    case 'trophy':
      path = `<path d="M7 4h10v6a5 5 0 0 1-10 0V4zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3M12 15v4M8 21h8" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>`;
      break;
    default:
      path = `<rect x="5" y="5" width="14" height="14" rx="3" fill="${color}" fill-opacity="0.16" stroke="${color}" stroke-width="2"/>`;
      break;
  }
  return `<g transform="translate(${x},${y}) scale(${s})">${path}</g>`;
}
