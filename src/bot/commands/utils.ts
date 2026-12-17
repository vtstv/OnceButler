// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Command Utilities
// Licensed under MIT License

import { Guild, GuildMember, PermissionFlagsBits, type APIInteractionGuildMember } from 'discord.js';
import { env } from '../../config/env.js';
import { isGuildAdminOverridden } from '../../database/repositories/adminOverrideRepo.js';
import { getGuildLanguage, isManager } from '../../database/repositories/settingsRepo.js';
import { isValidLocale, type Locale } from '../../utils/i18n.js';

export function getLocale(interaction: { guildId: string | null }): Locale {
  if (!interaction.guildId) return 'en';
  const lang = getGuildLanguage(interaction.guildId);
  return isValidLocale(lang) ? lang : 'en';
}

export interface GuildPermissionInteraction {
  guild: Guild | null;
  member: GuildMember | APIInteractionGuildMember | null;
  user?: { id: string };
}

function resolveMemberId(interaction: GuildPermissionInteraction): string | undefined {
  if (interaction.user?.id) return interaction.user.id;
  const member = interaction.member as { id?: string; user?: { id?: string } } | null;
  return member?.id ?? member?.user?.id;
}

export function getMemberRoleIds(member: GuildMember | APIInteractionGuildMember): string[] {
  if ('cache' in member.roles) {
    return member.roles.cache.map(r => r.id);
  }
  return member.roles as unknown as string[];
}

function memberHasAdministrator(member: GuildMember | APIInteractionGuildMember): boolean {
  const m = member as GuildMember;
  return typeof m.permissions?.has === 'function'
    ? m.permissions.has(PermissionFlagsBits.Administrator)
    : false;
}

/**
 * Checks strict server-admin tier: global bot admin, Discord server owner, or
 * Discord Administrator (unless the guild has manager-only admin override enabled).
 */
export function hasGuildAdminOnlyPermission(interaction: GuildPermissionInteraction): boolean {
  if (!interaction.guild || !interaction.member) return false;
  const userId = resolveMemberId(interaction);
  if (userId && env.botAdminIds.includes(userId)) return true;
  if (userId && interaction.guild.ownerId === userId) return true;
  if (!isGuildAdminOverridden(interaction.guild.id) && memberHasAdministrator(interaction.member)) {
    return true;
  }
  return false;
}

export function hasAdminPermission(interaction: GuildPermissionInteraction): boolean {
  if (!interaction.guild || !interaction.member) return false;
  if (hasGuildAdminOnlyPermission(interaction)) return true;
  return isManager(interaction.guild.id, getMemberRoleIds(interaction.member));
}

export function createProgressBar(value: number): string {
  const clampedValue = Math.max(0, Math.min(100, value));
  const filled = Math.round(clampedValue / 10);
  const empty = 10 - filled;
  return '█'.repeat(filled) + '░'.repeat(empty);
}
