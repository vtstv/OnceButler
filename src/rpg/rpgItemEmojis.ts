// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Custom Application Emojis for RPG Items
// Licensed under MIT License

export interface RpgCustomEmoji {
  id: string;
  name: string;
}

const LEADING_EMOJI_RE = /^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*\s*)/u;

export const RPG_ITEM_EMOJIS: Record<string, RpgCustomEmoji> = {
  aegis_shield: { id: '1583861806114283722', name: 'ob_aegis_shield' },
  archmage_circlet: { id: '1583861808689578024', name: 'ob_archmage_circlet' },
  battle_axe: { id: '1583861812124979211', name: 'ob_battle_axe' },
  chainmail: { id: '1583861814796619896', name: 'ob_chainmail' },
  cloth_wraps: { id: '1583861817317269566', name: 'ob_cloth_wraps' },
  copper_talisman: { id: '1583861820526170142', name: 'ob_copper_talisman' },
  crimson_ring: { id: '1583861823168581848', name: 'ob_crimson_ring' },
  crown_of_valor: { id: '1583861825592889438', name: 'ob_crown_of_valor' },
  crystal_armor: { id: '1583861828067393576', name: 'ob_crystal_armor' },
  dawnbreak_aegisblade: { id: '1585616431566028952', name: 'ob_dawnbreak_aegisblade' },
  dragon_scale_mail: { id: '1583861830499962910', name: 'ob_dragon_scale_mail' },
  dragonbone_crown: { id: '1583861832916140092', name: 'ob_dragonbone_crown' },
  elixir_of_restoration: { id: '1583861835671539924', name: 'ob_elixir_of_restoration' },
  emberstep_boots: { id: '1583861838028996648', name: 'ob_emberstep_boots' },
  energy_potion: { id: '1583861848581603460', name: 'ob_energy_potion' },
  frostfire_signet: { id: '1583861851500970096', name: 'ob_frostfire_signet' },
  greater_energy_potion: { id: '1583861853875085342', name: 'ob_greater_energy_potion' },
  greater_mood_booster: { id: '1583861856089677834', name: 'ob_greater_mood_booster' },
  heart_of_ash: { id: '1583861858379632661', name: 'ob_heart_of_ash' },
  hunter_band: { id: '1583861860900405278', name: 'ob_hunter_band' },
  inferno_sword: { id: '1583861863408738408', name: 'ob_inferno_sword' },
  iron_helm: { id: '1583861868064411761', name: 'ob_iron_helm' },
  iron_shield: { id: '1583861871809925210', name: 'ob_iron_shield' },
  iron_signet: { id: '1583861874301083648', name: 'ob_iron_signet' },
  iron_sword: { id: '1583861876612403292', name: 'ob_iron_sword' },
  knight_armor: { id: '1583861879527440524', name: 'ob_knight_armor' },
  knight_greaves: { id: '1583861882031313088', name: 'ob_knight_greaves' },
  leather_gauntlets: { id: '1583861884522602552', name: 'ob_leather_gauntlets' },
  leather_hood: { id: '1583861886888448111', name: 'ob_leather_hood' },
  leather_vest: { id: '1583861889371344896', name: 'ob_leather_vest' },
  lightning_blade: { id: '1583861891808362676', name: 'ob_lightning_blade' },
  lucky_ring: { id: '1583861894618550353', name: 'ob_lucky_ring' },
  minor_energy_potion: { id: '1583861897437118727', name: 'ob_minor_energy_potion' },
  mood_booster: { id: '1583861900155035759', name: 'ob_mood_booster' },
  orb_of_eternity: { id: '1583861902373556249', name: 'ob_orb_of_eternity' },
  phoenix_band: { id: '1583861905326608464', name: 'ob_phoenix_band' },
  power_amulet: { id: '1583861909160198177', name: 'ob_power_amulet' },
  rune_focus: { id: '1583861911848624239', name: 'ob_rune_focus' },
  shadow_grips: { id: '1583861914411466785', name: 'ob_shadow_grips' },
  star_pendant: { id: '1583861917179445410', name: 'ob_star_pendant' },
  steel_trident: { id: '1583861919998025758', name: 'ob_steel_trident' },
  steel_vambraces: { id: '1583861922359541971', name: 'ob_steel_vambraces' },
  swift_boots: { id: '1583861925069201508', name: 'ob_swift_boots' },
  tempest_archstaff: { id: '1585616428403392636', name: 'ob_tempest_archstaff' },
  thronebreaker_greatsword: { id: '1585616425610125385', name: 'ob_thronebreaker_greatsword' },
  titan_gauntlets: { id: '1583861930173399163', name: 'ob_titan_gauntlets' },
  venomfang_daggers: { id: '1585616426985717862', name: 'ob_venomfang_daggers' },
  wardstone_charm: { id: '1583861934799847495', name: 'ob_wardstone_charm' },
  windwalker_sabatons: { id: '1583861937161113734', name: 'ob_windwalker_sabatons' },
  wooden_buckler: { id: '1583861940994838670', name: 'ob_wooden_buckler' },
  wooden_sword: { id: '1583861943456890930', name: 'ob_wooden_sword' },
  worn_boots: { id: '1583861945818292354', name: 'ob_worn_boots' },
};

export function stripLeadingEmoji(rawName: string): string {
  const match = rawName.match(LEADING_EMOJI_RE);
  return (match ? rawName.slice(match[1].length) : rawName).trim();
}

export function getRpgItemSlug(rawName: string): string {
  const base = stripLeadingEmoji(rawName).replace(/\s+(?:\+\d+|×\d+)$/, '').trim();
  return base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function getRpgItemEmoji(rawName: string): RpgCustomEmoji | null {
  const slug = getRpgItemSlug(rawName);
  return slug ? (RPG_ITEM_EMOJIS[slug] ?? null) : null;
}

export function getRpgItemEmojiString(rawName: string, fallback: string = '📦'): string {
  const e = getRpgItemEmoji(rawName);
  return e ? `<:${e.name}:${e.id}>` : fallback;
}

export const RPG_POWER_EMOJI: RpgCustomEmoji = {
  id: '1584920797875671137',
  name: 'ob_power',
};

export function getPowerEmojiString(): string {
  return `<:${RPG_POWER_EMOJI.name}:${RPG_POWER_EMOJI.id}>`;
}

export function getRpgItemSelectEmoji(rawName: string, fallback: string = '📦'): RpgCustomEmoji | string {
  return getRpgItemEmoji(rawName) ?? fallback;
}
