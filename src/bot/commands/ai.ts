// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - AI Commands (/ai and /translate)
// Licensed under MIT License

import { ChatInputCommandInteraction, Message, MessageFlags } from 'discord.js';
import { getGuildSettings } from '../../database/repositories/settingsRepo.js';
import { isTrackedAiMessage, trackAiMessage } from '../../database/repositories/aiMessagesRepo.js';
import {
  AI_CONFIG,
  createMediaBudget,
  downloadCandidatesWithinBudget,
  isProviderConfigured,
  normalizeImageMimeType,
  translate,
  type AIConfig,
  LANGUAGE_CODES,
} from '../../ai/index.js';
import {
  buildReplyChainContext,
  getEmptyQuotedNotice,
  runChatWithVisionFallback,
} from './aiReplyHelper.js';

const AI_SYSTEM_PROMPT =
  'You are a helpful AI assistant on a Discord server. Be concise but friendly. Format your responses for Discord when appropriate (use markdown, emojis, etc.).';

function splitMessage(content: string, maxLength = 2000): string[] {
  const messages: string[] = [];
  let remaining = content;
  
  while (remaining.length > 0) {
    if (remaining.length <= maxLength) {
      messages.push(remaining);
      break;
    }
    
    // Find a good break point
    let breakPoint = remaining.lastIndexOf('\n', maxLength);
    if (breakPoint === -1 || breakPoint < maxLength * 0.5) {
      breakPoint = remaining.lastIndexOf(' ', maxLength);
    }
    if (breakPoint === -1 || breakPoint < maxLength * 0.5) {
      breakPoint = maxLength;
    }
    
    messages.push(remaining.substring(0, breakPoint));
    remaining = remaining.substring(breakPoint).trimStart();
  }
  
  return messages;
}

async function getAIConfig(guildId: string): Promise<AIConfig | null> {
  const settings = getGuildSettings(guildId);
  
  if (!settings.enableAI) {
    return null;
  }
  
  if (!isProviderConfigured(settings.aiProvider, settings.aiApiKey, settings.aiAccountId)) {
    return null;
  }
  
  return {
    provider: settings.aiProvider,
    apiKey: settings.aiApiKey!,
    accountId: settings.aiAccountId ?? undefined,
    model: settings.aiModel ?? undefined,
  };
}

function isChannelAllowed(guildId: string, channelId: string, commandType: 'ai' | 'translate'): boolean {
  const settings = getGuildSettings(guildId);
  
  if (commandType === 'ai') {
    // If AI allowed everywhere, permit
    if (settings.aiAllowAllChannels) return true;
    // Otherwise check if current channel is the designated AI channel
    return settings.aiChannelId === channelId;
  }
  
  // For translate, check if allowed everywhere or in designated channel
  if (settings.aiAllowAllChannels) return true;
  return settings.aiChannelId === channelId;
}

export async function handleAICommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const guildId = interaction.guildId;
  
  if (!guildId) {
    await interaction.reply({ 
      content: '❌ This command can only be used in a server.', 
      flags: MessageFlags.Ephemeral 
    });
    return;
  }
  
  const settings = getGuildSettings(guildId);
  
  if (!settings.enableAI) {
    await interaction.reply({ 
      content: '❌ AI module is not enabled on this server.', 
      flags: MessageFlags.Ephemeral 
    });
    return;
  }
  
  if (!isChannelAllowed(guildId, interaction.channelId, 'ai')) {
    const channelMention = settings.aiChannelId ? `<#${settings.aiChannelId}>` : 'a designated channel';
    await interaction.reply({ 
      content: `❌ This command can only be used in ${channelMention}.`, 
      flags: MessageFlags.Ephemeral 
    });
    return;
  }
  
  const config = await getAIConfig(guildId);
  if (!config) {
    await interaction.reply({ 
      content: '❌ AI is not configured properly. Please contact a server administrator.', 
      flags: MessageFlags.Ephemeral 
    });
    return;
  }
  
  const prompt = interaction.options.getString('prompt', true);
  const imageAttachment = interaction.options.getAttachment('image');
  const lang = settings.language ?? 'ru';

  await interaction.deferReply();

  try {
    const budget = createMediaBudget(
      settings.aiMaxMediaSizeMb ?? AI_CONFIG.defaultMaxMediaSizeMb,
      AI_CONFIG.maxImagesPerRequest
    );
    const images = imageAttachment
      ? await downloadCandidatesWithinBudget(
          [
            {
              url: imageAttachment.url,
              proxyUrl: imageAttachment.proxyURL ?? null,
              width: typeof imageAttachment.width === 'number' ? imageAttachment.width : null,
              height: typeof imageAttachment.height === 'number' ? imageAttachment.height : null,
              mimeType: normalizeImageMimeType(imageAttachment.contentType, imageAttachment.name || imageAttachment.url),
              sizeBytes: typeof imageAttachment.size === 'number' ? imageAttachment.size : undefined,
              name: imageAttachment.name ?? undefined,
            },
          ],
          budget
        )
      : [];

    const outcome = await runChatWithVisionFallback(
      config,
      {
        prompt,
        systemPrompt: AI_SYSTEM_PROMPT,
        maxTokens: 2048,
        images,
        history: [],
      },
      lang,
      budget
    );

    if (outcome.directError) {
      await interaction.editReply(outcome.directError);
      return;
    }

    if (!outcome.response || !outcome.response.success) {
      await interaction.editReply(`❌ AI Error: ${outcome.response?.error ?? 'Unknown error'}`);
      return;
    }

    const baseContent = outcome.response.content ?? 'No response generated.';
    const content = outcome.prefixNotice ? `${outcome.prefixNotice}\n\n${baseContent}` : baseContent;
    const messages = splitMessage(content);

    // Send first message as reply and track its ID so follow-up replies work without /ai.
    const firstMsg = await interaction.editReply(messages[0]);
    trackAiMessage(firstMsg.id, guildId, interaction.channelId);

    // Send additional messages as follow-ups
    for (let i = 1; i < messages.length; i++) {
      const followMsg = await interaction.followUp(messages[i]);
      trackAiMessage(followMsg.id, guildId, interaction.channelId);
    }
  } catch (error) {
    console.error('[AI CMD] Error:', error);
    await interaction.editReply('❌ An error occurred while processing your request.');
  }
}

export async function handleTranslateCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const guildId = interaction.guildId;
  const settings = guildId ? getGuildSettings(guildId) : null;
  
  // Check if DMs are allowed
  if (!guildId) {
    // DM command - need to find a guild where user is member and AI is enabled
    await interaction.reply({ 
      content: '❌ Translation in DMs requires being on a server with the bot. Use this command in a server channel instead.', 
      flags: MessageFlags.Ephemeral 
    });
    return;
  }
  
  if (!settings?.enableAI) {
    await interaction.reply({ 
      content: '❌ AI module is not enabled on this server.', 
      flags: MessageFlags.Ephemeral 
    });
    return;
  }
  
  const config = await getAIConfig(guildId);
  if (!config) {
    await interaction.reply({ 
      content: '❌ AI is not configured properly. Please contact a server administrator.', 
      flags: MessageFlags.Ephemeral 
    });
    return;
  }
  
  const text = interaction.options.getString('text', true);
  const targetLang = interaction.options.getString('language') ?? settings.aiDefaultTranslateLanguage;
  
  // Validate language code
  const langName = LANGUAGE_CODES[targetLang.toLowerCase()];
  if (!langName && targetLang.length !== 2) {
    await interaction.reply({ 
      content: `❌ Invalid language code: \`${targetLang}\`. Use 2-letter codes like: ru, en, de, fr, es, etc.`, 
      flags: MessageFlags.Ephemeral 
    });
    return;
  }
  
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  
  try {
    const response = await translate(config, {
      text,
      targetLanguage: targetLang,
    });
    
    if (!response.success) {
      await interaction.editReply(`❌ Translation Error: ${response.error}`);
      return;
    }
    
    const content = response.content ?? 'No translation generated.';
    const displayLang = langName ?? targetLang.toUpperCase();
    const header = `🌐 **Translation to ${displayLang}:**\n\n`;
    const messages = splitMessage(header + content);
    
    // Send first message as reply
    await interaction.editReply(messages[0]);
    
    // Send additional messages as follow-ups (ephemeral)
    for (let i = 1; i < messages.length; i++) {
      await interaction.followUp({ content: messages[i], flags: MessageFlags.Ephemeral });
    }
  } catch (error) {
    console.error('[TRANSLATE CMD] Error:', error);
    await interaction.editReply('❌ An error occurred while translating.');
  }
}

export function parseAiReplyCommand(content: string): { matched: boolean; extraPrompt: string } {
  const match = content.match(/^\s*\/ai(?:\s+([\s\S]*))?$/i);
  if (!match) {
    return { matched: false, extraPrompt: '' };
  }
  return { matched: true, extraPrompt: (match[1] ?? '').trim() };
}

export function buildReplyPromptFromReferenced(referenced: Message, extraPrompt: string): string | null {
  const parts: string[] = [];
  if (referenced.content?.trim()) {
    parts.push(referenced.content.trim());
  }
  for (const embed of referenced.embeds ?? []) {
    const embedText = [embed.title, embed.description].filter(Boolean).join('\n').trim();
    if (embedText) {
      parts.push(embedText);
    }
  }
  const snapshots = referenced.messageSnapshots as { values?: () => Iterable<{ content?: string; embeds?: Array<{ title?: string | null; description?: string | null }> }> } | undefined;
  if (snapshots && typeof snapshots.values === 'function') {
    for (const snapshot of snapshots.values()) {
      if (snapshot.content?.trim()) {
        parts.push(snapshot.content.trim());
      }
      for (const embed of snapshot.embeds ?? []) {
        const embedText = [embed.title, embed.description].filter(Boolean).join('\n').trim();
        if (embedText) {
          parts.push(embedText);
        }
      }
    }
  }
  const quotedText = parts.join('\n\n').trim();
  if (!quotedText) {
    return extraPrompt || null;
  }
  return extraPrompt ? `${extraPrompt}\n\nQuoted message:\n${quotedText}` : quotedText;
}

export async function handleAIReplyMessage(message: Message): Promise<void> {
  if (!message.guild || message.author.bot) {
    return;
  }

  const parsed = parseAiReplyCommand(message.content);
  const hasReference = Boolean(message.reference?.messageId);
  const hasOwnAttachments = Boolean(message.attachments?.size);

  // Ignore standalone messages unless they explicitly invoke /ai with content or attachments.
  if (!hasReference && !(parsed.matched && (parsed.extraPrompt || hasOwnAttachments))) {
    return;
  }

  // Avoid stealing unrelated slash-like commands when replying to the bot.
  if (!parsed.matched && /^\s*\/[a-z]/i.test(message.content)) {
    return;
  }

  const guildId = message.guild.id;
  const settings = getGuildSettings(guildId);
  if (!settings.enableAI || !settings.aiAllowReplyTrigger) {
    return;
  }

  if (!isChannelAllowed(guildId, message.channelId, 'ai')) {
    return;
  }

  const config = await getAIConfig(guildId);
  if (!config) {
    return;
  }

  const botUserId = message.client.user?.id ?? '';
  let isDirectContinuation = false;

  if (!parsed.matched) {
    // Only continue automatically when replying directly to one of the bot's own AI responses.
    if (!hasReference || !botUserId) return;
    const referenced = await message.fetchReference().catch(() => null);
    if (!referenced || referenced.author.id !== botUserId || !isTrackedAiMessage(referenced.id)) {
      return;
    }
    if (!message.content.trim() && !hasOwnAttachments) {
      return;
    }
    isDirectContinuation = true;
  }

  const lang = settings.language ?? 'ru';
  const maxMediaSizeMb = settings.aiMaxMediaSizeMb ?? AI_CONFIG.defaultMaxMediaSizeMb;

  const context = await buildReplyChainContext(
    message,
    parsed.matched ? parsed.extraPrompt : message.content.trim(),
    botUserId,
    maxMediaSizeMb,
    isDirectContinuation
  );

  if (!context.hasAnyText && context.images.length === 0 && !context.history.some((m) => m.images?.length)) {
    await message.reply({
      content: getEmptyQuotedNotice(lang),
      allowedMentions: { repliedUser: false },
    }).catch(() => {});
    return;
  }

  if ('sendTyping' in message.channel) {
    await message.channel.sendTyping().catch(() => {});
  }

  try {
    const outcome = await runChatWithVisionFallback(
      config,
      {
        prompt: context.prompt,
        systemPrompt: AI_SYSTEM_PROMPT,
        maxTokens: 2048,
        images: context.images,
        history: context.history,
      },
      lang,
      context.budget
    );

    if (outcome.directError) {
      const errMsg = await message.reply({
        content: outcome.directError,
        allowedMentions: { repliedUser: false },
      });
      trackAiMessage(errMsg.id, guildId, message.channelId);
      return;
    }

    if (!outcome.response || !outcome.response.success) {
      await message.reply({
        content: `❌ AI Error: ${outcome.response?.error ?? 'Unknown error'}`,
        allowedMentions: { repliedUser: false },
      });
      return;
    }

    const baseContent = outcome.response.content ?? 'No response generated.';
    const content = outcome.prefixNotice ? `${outcome.prefixNotice}\n\n${baseContent}` : baseContent;
    const messages = splitMessage(content);

    const firstMsg = await message.reply({
      content: messages[0],
      allowedMentions: { repliedUser: false },
    });
    trackAiMessage(firstMsg.id, guildId, message.channelId);

    if ('send' in message.channel) {
      for (let i = 1; i < messages.length; i++) {
        const chunkMsg = await message.channel.send(messages[i]);
        trackAiMessage(chunkMsg.id, guildId, message.channelId);
      }
    }
  } catch (error) {
    console.error('[AI REPLY] Error:', error);
    await message.reply({
      content: '❌ An error occurred while processing your request.',
      allowedMentions: { repliedUser: false },
    }).catch(() => {});
  }
}
