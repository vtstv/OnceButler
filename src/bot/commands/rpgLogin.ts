// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler - /rpg login Command & Modal/Button Handlers
// Enables phone players to sign in to rpg.murr.li via desktop Discord client.
// Licensed under MIT License

import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type ModalSubmitInteraction,
} from 'discord.js';
import { env } from '../../config/env.js';
import { getGuildSettings } from '../../database/repositories/settingsRepo.js';
import { resolvePlayableRpgGuilds } from '../../api/auth/rbac.js';
import {
  cancelDeviceAuthFromDiscord,
  checkDeviceAuthRateLimit,
  claimDeviceAuthCode,
  confirmDeviceAuthFromDiscord,
  denyDeviceAuthRequest,
  verifyPendingDeviceAuthOwner,
} from '../../rpg/rpgDeviceAuthRepo.js';
import { resolveEconomyLocale, tRpg } from '../../rpg/rpgFormat.js';
import type { Locale } from '../../utils/i18n.js';

export const RPG_LOGIN_MODAL_ID = 'rpg_login_modal';
export const RPG_LOGIN_CODE_INPUT_ID = 'login_code';
export const RPG_LOGIN_CONFIRM_PREFIX = 'rpg_login_confirm:';
export const RPG_LOGIN_CANCEL_PREFIX = 'rpg_login_cancel:';

function resolveInteractionLocale(
  interaction: ChatInputCommandInteraction | ModalSubmitInteraction | ButtonInteraction
): Locale {
  if (interaction.guild) {
    const settings = getGuildSettings(interaction.guild.id);
    return resolveEconomyLocale(settings, interaction.locale || interaction.guild.preferredLocale);
  }
  const raw = (interaction.locale || '').toLowerCase();
  if (raw.startsWith('ru')) return 'ru';
  if (raw.startsWith('de')) return 'de';
  return 'en';
}

function buildTrustedUser(user: ChatInputCommandInteraction['user']) {
  return {
    id: user.id,
    username: user.username,
    global_name: user.globalName ?? null,
    avatar: user.avatar ?? null,
  };
}

export async function handleRpgCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const sub = interaction.options.getSubcommand(true);
  if (sub !== 'login') return;

  const locale = resolveInteractionLocale(interaction);
  const allowed = checkDeviceAuthRateLimit(`discord_modal_open:${interaction.user.id}`, 10, 5 * 60 * 1000);
  if (!allowed) {
    await interaction.reply({
      content: tRpg(locale, 'rpg.deviceLogin.rateLimited'),
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const modal = new ModalBuilder()
    .setCustomId(RPG_LOGIN_MODAL_ID)
    .setTitle(tRpg(locale, 'rpg.deviceLogin.modalTitle'));

  const codeInput = new TextInputBuilder()
    .setCustomId(RPG_LOGIN_CODE_INPUT_ID)
    .setLabel(tRpg(locale, 'rpg.deviceLogin.codeLabel'))
    .setPlaceholder(tRpg(locale, 'rpg.deviceLogin.codePlaceholder'))
    .setStyle(TextInputStyle.Short)
    .setMinLength(8)
    .setMaxLength(16)
    .setRequired(true);

  modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(codeInput));
  await interaction.showModal(modal);
}

export async function handleRpgLoginModalSubmit(
  interaction: ModalSubmitInteraction,
  nowMs: number = Date.now()
): Promise<void> {
  const locale = resolveInteractionLocale(interaction);
  const rawCode = interaction.fields.getTextInputValue(RPG_LOGIN_CODE_INPUT_ID);
  const user = buildTrustedUser(interaction.user);

  const claim = claimDeviceAuthCode(rawCode, user, nowMs);
  if (!claim.ok) {
    const key = claim.code === 'RATE_LIMITED' ? 'rpg.deviceLogin.rateLimited' : 'rpg.deviceLogin.invalidCode';
    await interaction.reply({
      content: tRpg(locale, key),
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const displayName = user.global_name ? `${user.global_name} (@${user.username})` : `@${user.username}`;
  const embed = new EmbedBuilder()
    .setColor(0xf59e0b)
    .setTitle(tRpg(locale, 'rpg.deviceLogin.confirmTitle'))
    .setDescription(
      `${tRpg(locale, 'rpg.deviceLogin.confirmWarning')}\n\n${tRpg(locale, 'rpg.deviceLogin.confirmAccount', { user: displayName })}`
    );

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${RPG_LOGIN_CONFIRM_PREFIX}${claim.requestId}:${claim.confirmNonce}`)
      .setLabel(tRpg(locale, 'rpg.deviceLogin.btnConfirm'))
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`${RPG_LOGIN_CANCEL_PREFIX}${claim.requestId}:${claim.confirmNonce}`)
      .setLabel(tRpg(locale, 'rpg.deviceLogin.btnCancel'))
      .setStyle(ButtonStyle.Danger)
  );

  await interaction.reply({
    embeds: [embed],
    components: [row],
    flags: MessageFlags.Ephemeral,
  });
}

export async function handleRpgLoginButton(
  interaction: ButtonInteraction,
  nowMs: number = Date.now()
): Promise<boolean> {
  const isConfirm = interaction.customId.startsWith(RPG_LOGIN_CONFIRM_PREFIX);
  const isCancel = interaction.customId.startsWith(RPG_LOGIN_CANCEL_PREFIX);
  if (!isConfirm && !isCancel) return false;

  const locale = resolveInteractionLocale(interaction);
  const prefix = isConfirm ? RPG_LOGIN_CONFIRM_PREFIX : RPG_LOGIN_CANCEL_PREFIX;
  const payload = interaction.customId.slice(prefix.length);
  const [requestId = '', confirmNonce = ''] = payload.split(':');

  if (isCancel) {
    const res = cancelDeviceAuthFromDiscord(requestId, confirmNonce, interaction.user.id, nowMs);
    if (!res.ok) {
      const msgKey = res.code === 'WRONG_USER' ? 'rpg.deviceLogin.wrongUser' : 'rpg.deviceLogin.expiredOrHandled';
      await interaction.reply({ content: tRpg(locale, msgKey), flags: MessageFlags.Ephemeral });
      return true;
    }
    await interaction.update({
      content: tRpg(locale, 'rpg.deviceLogin.cancelled'),
      embeds: [],
      components: [],
    });
    return true;
  }

  const user = buildTrustedUser(interaction.user);
  // Verify ownership/nonce/expiry BEFORE checking guilds or mutating request status
  const ownerCheck = verifyPendingDeviceAuthOwner(requestId, confirmNonce, user.id, nowMs);
  if (!ownerCheck.ok) {
    const msgKey = ownerCheck.code === 'WRONG_USER' ? 'rpg.deviceLogin.wrongUser' : 'rpg.deviceLogin.expiredOrHandled';
    await interaction.reply({ content: tRpg(locale, msgKey), flags: MessageFlags.Ephemeral });
    return true;
  }

  // Check RPG server access live before confirming so users with zero playable servers cannot obtain a session
  const playableGuilds = await resolvePlayableRpgGuilds(interaction.client, user.id, env.botAdminIds);
  if (playableGuilds.length === 0) {
    denyDeviceAuthRequest(requestId, 'NO_RPG_ACCESS', nowMs);
    await interaction.update({
      content: tRpg(locale, 'rpg.deviceLogin.noAccess'),
      embeds: [],
      components: [],
    });
    return true;
  }

  const res = confirmDeviceAuthFromDiscord(requestId, confirmNonce, user, nowMs);
  if (!res.ok) {
    const msgKey = res.code === 'WRONG_USER' ? 'rpg.deviceLogin.wrongUser' : 'rpg.deviceLogin.expiredOrHandled';
    await interaction.reply({ content: tRpg(locale, msgKey), flags: MessageFlags.Ephemeral });
    return true;
  }

  await interaction.update({
    content: tRpg(locale, 'rpg.deviceLogin.approved'),
    embeds: [],
    components: [],
  });
  return true;
}
