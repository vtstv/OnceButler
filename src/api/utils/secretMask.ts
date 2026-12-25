// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Secret Masking & Preservation
// Licensed under MIT License

import type { GuildSettings } from '../../database/repositories/settingsRepo.js';

export const SECRET_SETTING_KEYS = [
  'steamNewsGeminiKey',
  'steamNewsTokenHarborKey',
  'aiApiKey',
  'aiDigestApiKey',
  'imageGenApiKey',
  'streamAlertsTwitchClientSecret',
] as const;

export type SecretSettingKey = (typeof SECRET_SETTING_KEYS)[number];

export interface MaskedSecretMeta {
  hasKey: boolean;
  maskedKey: string | null;
}

export type MaskedGuildSettings = Omit<
  GuildSettings,
  SecretSettingKey | 'twitchDropsApiKey' | 'twitchDropsApiUrl' | 'twitchDropsCheckInterval'
> & {
  secrets: Record<SecretSettingKey, MaskedSecretMeta>;
};

export function maskSecret(value: string | null | undefined): MaskedSecretMeta {
  if (!value || !value.trim()) {
    return { hasKey: false, maskedKey: null };
  }
  const trimmed = value.trim();
  if (trimmed.length <= 8) {
    return { hasKey: true, maskedKey: '••••••••' };
  }
  return {
    hasKey: true,
    maskedKey: `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`,
  };
}

export function toMaskedGuildSettings(settings: GuildSettings): MaskedGuildSettings {
  const {
    steamNewsGeminiKey,
    steamNewsTokenHarborKey,
    aiApiKey,
    aiDigestApiKey,
    imageGenApiKey,
    twitchDropsApiKey: _legacyDropsKey,
    twitchDropsApiUrl: _legacyDropsUrl,
    twitchDropsCheckInterval: _legacyDropsInterval,
    streamAlertsTwitchClientSecret,
    ...publicFields
  } = settings;

  return {
    ...publicFields,
    secrets: {
      steamNewsGeminiKey: maskSecret(steamNewsGeminiKey),
      steamNewsTokenHarborKey: maskSecret(steamNewsTokenHarborKey),
      aiApiKey: maskSecret(aiApiKey),
      aiDigestApiKey: maskSecret(aiDigestApiKey),
      imageGenApiKey: maskSecret(imageGenApiKey),
      streamAlertsTwitchClientSecret: maskSecret(streamAlertsTwitchClientSecret),
    },
  };
}

/**
 * Resolves secret field updates safely:
 * - undefined or empty/masked sentinel -> preserve existing value
 * - null -> explicitly clear key
 * - non-empty string -> store new key
 */
export function resolveSecretUpdate(
  incoming: string | null | undefined,
  existing: string | null
): string | null {
  if (incoming === undefined) return existing;
  if (incoming === null) return null;
  const trimmed = incoming.trim();
  if (trimmed === '' || trimmed.includes('••••')) {
    return existing;
  }
  return trimmed;
}
