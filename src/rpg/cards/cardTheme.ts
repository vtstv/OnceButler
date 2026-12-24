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

const CLASS_WEAPON_RELIC_SVGS: Record<string, string> = {
  thronebreaker_greatsword:
    `<path d="M21 3l2.5 3.5L28 5l-2 4.5L29 13l-4.5 1" stroke="#ef4444" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" opacity="0.6" fill="none"/>` +
    `<path d="M9.5 19.5L22.5 3.2l6.2-0.7-1.4 6.2L13.5 23.2z" fill="#1e1b2e" stroke="#f59e0b" stroke-width="1.3" stroke-linejoin="round"/>` +
    `<path d="M12.2 20.5L17.2 14l1.5 0.6 2-3.4 1.3 0.5 4.2-6" stroke="#fb923c" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none"/>` +
    `<path d="M12.6 20.2L25.8 6.1" stroke="#fef08a" stroke-width="0.9" stroke-linecap="round" opacity="0.9" fill="none"/>` +
    `<path d="M5.5 16.5l4.2 1.2 1.5-2.2 2.2 2.5 2.5 2.2-2.2 1.5 1.2 4.2-3.2-1.8-4.4-4.4z" fill="#b45309" stroke="#fbbf24" stroke-width="1.2" stroke-linejoin="round"/>` +
    `<circle cx="11.2" cy="20.8" r="2" fill="#ef4444" stroke="#fef08a" stroke-width="0.9"/>` +
    `<path d="M5.2 26.8L9.2 22.8" stroke="#450a0a" stroke-width="3.2" stroke-linecap="round" fill="none"/>` +
    `<path d="M6.2 25.8L8.4 23.6" stroke="#d97706" stroke-width="1.2" stroke-linecap="round" stroke-dasharray="1.2 1.6" fill="none"/>` +
    `<path d="M4.2 25.2l2.6 2.6-1.8 2.2-2.6-2.6z" fill="#dc2626" stroke="#fbbf24" stroke-width="1" stroke-linejoin="round"/>`,
  venomfang_daggers:
    `<circle cx="16" cy="14.5" r="8.5" fill="#22c55e" opacity="0.2"/>` +
    `<path d="M10.5 21.5L4.5 10.5c-0.8-2.2 0.2-5 2.2-6.5 0.5 2.6 2.2 4.6 4.8 6.8l4 8.5z" fill="#14532d" stroke="#4ade80" stroke-width="1.2" stroke-linejoin="round"/>` +
    `<path d="M6.4 6.5c0.8 3.2 2.6 5.6 5.6 10.8" stroke="#bef264" stroke-width="1.3" stroke-linecap="round" fill="none"/>` +
    `<path d="M21.5 21.5L27.5 10.5c0.8-2.2-0.2-5-2.2-6.5-0.5 2.6-2.2 4.6-4.8 6.8l-4 8.5z" fill="#14532d" stroke="#4ade80" stroke-width="1.2" stroke-linejoin="round"/>` +
    `<path d="M25.6 6.5c-0.8 3.2-2.6 5.6-5.6 10.8" stroke="#bef264" stroke-width="1.3" stroke-linecap="round" fill="none"/>` +
    `<path d="M7.5 20l6-2M24.5 20l-6-2" stroke="#52525b" stroke-width="2.6" stroke-linecap="round" fill="none"/>` +
    `<path d="M10.5 21l2.8 5.2M21.5 21l-2.8 5.2" stroke="#27272a" stroke-width="2.8" stroke-linecap="round" fill="none"/>` +
    `<circle cx="13.8" cy="27" r="1.7" fill="#84cc16" stroke="#14532d" stroke-width="0.9"/>` +
    `<circle cx="18.2" cy="27" r="1.7" fill="#84cc16" stroke="#14532d" stroke-width="0.9"/>` +
    `<path d="M9 12.5c0 1.4-1.1 2.5-1.1 2.5s-1.1-1.1-1.1-2.5c0-0.6 0.5-1.1 1.1-1.1s1.1 0.5 1.1 1.1z" fill="#a3e635"/>` +
    `<circle cx="16" cy="11.5" r="1.3" fill="#bef264"/>` +
    `<circle cx="24" cy="14.2" r="1.2" fill="#4ade80"/>`,
  tempest_archstaff:
    `<circle cx="21.5" cy="9.5" r="7.2" fill="#38bdf8" opacity="0.24"/>` +
    `<path d="M4.5 27.5L18.2 13.8" stroke="#475569" stroke-width="3.2" stroke-linecap="round" fill="none"/>` +
    `<path d="M5.5 26.5L17.4 14.6" stroke="#cbd5e1" stroke-width="1.2" stroke-linecap="round" fill="none"/>` +
    `<path d="M8.5 23.5l2.2 2.2M13 19l2.2 2.2" stroke="#fbbf24" stroke-width="1.4" stroke-linecap="round" fill="none"/>` +
    `<path d="M16.2 15.8c-2.5-4.5-0.8-9.6 3.5-11.8-0.6 2.8 0.4 5.2 2.5 6.8" fill="none" stroke="#fbbf24" stroke-width="2.1" stroke-linecap="round"/>` +
    `<path d="M17.2 16.5c4.5 2.2 9.4 0.4 11.4-4-2.8 0.6-5.2-0.4-6.8-2.4" fill="none" stroke="#f59e0b" stroke-width="2.1" stroke-linecap="round"/>` +
    `<polygon points="21.5,4.2 25.2,9.2 21.5,14.2 17.8,9.2" fill="#0ea5e9" stroke="#e0f2fe" stroke-width="1.2" stroke-linejoin="round"/>` +
    `<polygon points="21.5,6 23.5,9.2 21.5,12.4 19.5,9.2" fill="#bae6fd"/>` +
    `<path d="M14.5 6.8l2.2 1.2-1 2.2 2 1" stroke="#fef08a" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" fill="none"/>` +
    `<path d="M26.2 4.5l-1.4 2.6 2.4 0.8-1.8 2.4" stroke="#fef08a" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" fill="none"/>` +
    `<polygon points="4.2,27.8 2.2,29.8 5.2,29.2" fill="#7dd3fc"/>`,
  dawnbreak_aegisblade:
    `<circle cx="16" cy="14" r="9.5" fill="#fbbf24" opacity="0.2"/>` +
    `<path d="M16 3L6.5 7.2v6.6c0 5.4 3.8 9.8 9.5 12.2 5.7-2.4 9.5-6.8 9.5-12.2V7.2L16 3z" fill="#1e293b" stroke="#fbbf24" stroke-width="1.8" stroke-linejoin="round"/>` +
    `<path d="M16 5.6l-7 3.1v5.1c0 4 2.8 7.5 7 9.4 4.2-1.9 7-5.4 7-9.4V8.7L16 5.6z" fill="#334155" stroke="#fde68a" stroke-width="0.9" opacity="0.95"/>` +
    `<path d="M16 2.2l2.6 4.8v11.5h-5.2V7z" fill="#e2e8f0" stroke="#38bdf8" stroke-width="1.1" stroke-linejoin="round"/>` +
    `<path d="M16 3.5v14.2" stroke="#ffffff" stroke-width="1.3" stroke-linecap="round" fill="none"/>` +
    `<path d="M7.5 16.5l4.8-1.2h7.4l4.8 1.2-3 2.8h-11z" fill="#f59e0b" stroke="#fef08a" stroke-width="1" stroke-linejoin="round"/>` +
    `<circle cx="16" cy="17.2" r="2.2" fill="#38bdf8" stroke="#e0f2fe" stroke-width="1"/>` +
    `<path d="M16 19.6v7.2" stroke="#1e3a8a" stroke-width="3.2" stroke-linecap="round" fill="none"/>` +
    `<circle cx="16" cy="28" r="2" fill="#fbbf24" stroke="#fef08a" stroke-width="0.9"/>` +
    `<path d="M5 5l2 2M27 5l-2 2M3.5 12H5.5M26.5 12h2" stroke="#fde047" stroke-width="1.3" stroke-linecap="round" fill="none"/>`,
};

/** Renders a detailed multi-color vector icon for class raid relics, or null if not a relic slug. */
export function svgItemRelicIcon(slug: string, x: number, y: number, size = 30): string | null {
  const inner = CLASS_WEAPON_RELIC_SVGS[slug];
  if (!inner) return null;
  const s = (size / 32).toFixed(3);
  return `<g transform="translate(${x},${y}) scale(${s})">${inner}</g>`;
}
