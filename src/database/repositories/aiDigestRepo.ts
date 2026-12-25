// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - AI Digest Sources Repository
// Licensed under MIT License

import { getDb } from '../db.js';

export type AiDigestPlatform = 'youtube' | 'rss';
export type AiDigestPostMode = 'per_item' | 'digest';
export type AiDigestEmojiMode = 'none' | 'minimal' | 'normal';
export type AiDigestYoutubeMode = 'transcript' | 'gemini_video' | 'auto';
export type AiDigestSeenStatus = 'seeded' | 'posted' | 'skipped' | 'deferred';

/**
 * Per-source overrides are nullable: `null` means inherit the guild's AI Digest default.
 */
export interface AiDigestSourceRecord {
  id: number;
  guildId: string;
  platform: AiDigestPlatform;
  sourceId: string;
  displayName: string;
  channelId: string | null;
  mentionRoleId: string | null;
  language: 'auto' | 'en' | 'ru' | 'de';
  topicPrompt: string | null;
  includeKeywords: string | null;
  excludeKeywords: string | null;
  maxInputChars: number | null;
  maxOutputWords: number | null;
  maxVideoDurationMinutes: number | null;
  minAgeMinutes: number | null;
  postMode: AiDigestPostMode | null;
  deletePrevious: boolean | null;
  emojiMode: AiDigestEmojiMode | null;
  youtubeMode: AiDigestYoutubeMode | null;
  videoFps: number | null;
  enabled: boolean;
  lastItemId: string | null;
  lastMessageId: string | null;
  lastMessageChannelId: string | null;
  lastCheckedAt: number | null;
  lastError: string | null;
  createdAt: number;
}

function clampNullableInt(val: unknown, min: number, max: number): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function clampNullableFloat(val: unknown, min: number, max: number): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  return Math.max(min, Math.min(max, Math.round(n * 100) / 100));
}

function normalizeYoutubeMode(val: unknown): AiDigestYoutubeMode | null {
  return val === 'transcript' || val === 'gemini_video' || val === 'auto' ? val : null;
}

function mapSource(row: any): AiDigestSourceRecord {
  return {
    id: row.id,
    guildId: row.guild_id,
    platform: row.platform === 'rss' ? 'rss' : 'youtube',
    sourceId: row.source_id,
    displayName: row.display_name,
    channelId: row.channel_id ?? null,
    mentionRoleId: row.mention_role_id ?? null,
    language: row.language === 'ru' || row.language === 'en' || row.language === 'de' ? row.language : 'auto',
    topicPrompt: row.topic_prompt ?? null,
    includeKeywords: row.include_keywords ?? null,
    excludeKeywords: row.exclude_keywords ?? null,
    maxInputChars: clampNullableInt(row.max_input_chars, 1000, 120000),
    maxOutputWords: clampNullableInt(row.max_output_words, 15, 400),
    maxVideoDurationMinutes: clampNullableInt(row.max_video_duration_minutes, 0, 360),
    minAgeMinutes: clampNullableInt(row.min_age_minutes, 0, 1440),
    postMode: row.post_mode === 'digest' ? 'digest' : row.post_mode === 'per_item' ? 'per_item' : null,
    deletePrevious: row.delete_previous === 1 ? true : row.delete_previous === 0 ? false : null,
    emojiMode: row.emoji_mode === 'none' || row.emoji_mode === 'minimal' || row.emoji_mode === 'normal' ? row.emoji_mode : null,
    youtubeMode: normalizeYoutubeMode(row.youtube_mode),
    videoFps: clampNullableFloat(row.video_fps, 0.02, 1),
    enabled: row.enabled === 1,
    lastItemId: row.last_item_id ?? null,
    lastMessageId: row.last_message_id ?? null,
    lastMessageChannelId: row.last_message_channel_id ?? null,
    lastCheckedAt: row.last_checked_at ?? null,
    lastError: row.last_error ?? null,
    createdAt: row.created_at,
  };
}

export function createAiDigestSource(input: {
  guildId: string;
  platform: AiDigestPlatform;
  sourceId: string;
  displayName: string;
  channelId?: string | null;
  mentionRoleId?: string | null;
  language?: 'auto' | 'en' | 'ru' | 'de';
  topicPrompt?: string | null;
  includeKeywords?: string | null;
  excludeKeywords?: string | null;
  maxInputChars?: number | null;
  maxOutputWords?: number | null;
  maxVideoDurationMinutes?: number | null;
  minAgeMinutes?: number | null;
  postMode?: AiDigestPostMode | null;
  deletePrevious?: boolean | null;
  emojiMode?: AiDigestEmojiMode | null;
  youtubeMode?: AiDigestYoutubeMode | null;
  videoFps?: number | null;
}): AiDigestSourceRecord {
  const db = getDb();
  const result = db.prepare(`
    INSERT INTO ai_digest_sources (
      guild_id, platform, source_id, display_name, channel_id, mention_role_id,
      language, topic_prompt, include_keywords, exclude_keywords,
      max_input_chars, max_output_words, max_video_duration_minutes, min_age_minutes,
      post_mode, delete_previous, emoji_mode, youtube_mode, video_fps, enabled, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `).run(
    input.guildId,
    input.platform,
    input.sourceId.trim(),
    input.displayName.trim(),
    input.channelId ?? null,
    input.mentionRoleId ?? null,
    input.language ?? 'auto',
    input.topicPrompt?.trim() || null,
    input.includeKeywords?.trim() || null,
    input.excludeKeywords?.trim() || null,
    clampNullableInt(input.maxInputChars, 1000, 120000),
    clampNullableInt(input.maxOutputWords, 15, 400),
    clampNullableInt(input.maxVideoDurationMinutes, 0, 360),
    clampNullableInt(input.minAgeMinutes, 0, 1440),
    input.postMode === 'digest' || input.postMode === 'per_item' ? input.postMode : null,
    input.deletePrevious === true ? 1 : input.deletePrevious === false ? 0 : null,
    input.emojiMode === 'none' || input.emojiMode === 'minimal' || input.emojiMode === 'normal' ? input.emojiMode : null,
    normalizeYoutubeMode(input.youtubeMode),
    clampNullableFloat(input.videoFps, 0.02, 1),
    Date.now()
  );
  return getAiDigestSourceById(Number(result.lastInsertRowid))!;
}

export function getAiDigestSourceById(id: number): AiDigestSourceRecord | null {
  const row = getDb().prepare('SELECT * FROM ai_digest_sources WHERE id = ?').get(id);
  return row ? mapSource(row) : null;
}

export function listGuildAiDigestSources(guildId: string): AiDigestSourceRecord[] {
  const rows = getDb()
    .prepare('SELECT * FROM ai_digest_sources WHERE guild_id = ? ORDER BY created_at DESC')
    .all(guildId) as any[];
  return rows.map(mapSource);
}

export function updateAiDigestSource(
  id: number,
  updates: Partial<{
    displayName: string;
    channelId: string | null;
    mentionRoleId: string | null;
    language: 'auto' | 'en' | 'ru' | 'de';
    topicPrompt: string | null;
    includeKeywords: string | null;
    excludeKeywords: string | null;
    maxInputChars: number | null;
    maxOutputWords: number | null;
    maxVideoDurationMinutes: number | null;
    minAgeMinutes: number | null;
    postMode: AiDigestPostMode | null;
    deletePrevious: boolean | null;
    emojiMode: AiDigestEmojiMode | null;
    youtubeMode: AiDigestYoutubeMode | null;
    videoFps: number | null;
    enabled: boolean;
  }>
): AiDigestSourceRecord | null {
  const existing = getAiDigestSourceById(id);
  if (!existing) return null;
  const db = getDb();
  const next = {
    displayName: updates.displayName !== undefined ? updates.displayName.trim() : existing.displayName,
    channelId: updates.channelId !== undefined ? updates.channelId : existing.channelId,
    mentionRoleId: updates.mentionRoleId !== undefined ? updates.mentionRoleId : existing.mentionRoleId,
    language: updates.language ?? existing.language,
    topicPrompt: updates.topicPrompt !== undefined ? (updates.topicPrompt?.trim() || null) : existing.topicPrompt,
    includeKeywords: updates.includeKeywords !== undefined ? (updates.includeKeywords?.trim() || null) : existing.includeKeywords,
    excludeKeywords: updates.excludeKeywords !== undefined ? (updates.excludeKeywords?.trim() || null) : existing.excludeKeywords,
    maxInputChars: updates.maxInputChars !== undefined ? clampNullableInt(updates.maxInputChars, 1000, 120000) : existing.maxInputChars,
    maxOutputWords: updates.maxOutputWords !== undefined ? clampNullableInt(updates.maxOutputWords, 15, 400) : existing.maxOutputWords,
    maxVideoDurationMinutes: updates.maxVideoDurationMinutes !== undefined ? clampNullableInt(updates.maxVideoDurationMinutes, 0, 360) : existing.maxVideoDurationMinutes,
    minAgeMinutes: updates.minAgeMinutes !== undefined ? clampNullableInt(updates.minAgeMinutes, 0, 1440) : existing.minAgeMinutes,
    postMode: updates.postMode !== undefined ? updates.postMode : existing.postMode,
    deletePrevious: updates.deletePrevious !== undefined ? updates.deletePrevious : existing.deletePrevious,
    emojiMode: updates.emojiMode !== undefined ? updates.emojiMode : existing.emojiMode,
    youtubeMode: updates.youtubeMode !== undefined ? normalizeYoutubeMode(updates.youtubeMode) : existing.youtubeMode,
    videoFps: updates.videoFps !== undefined ? clampNullableFloat(updates.videoFps, 0.02, 1) : existing.videoFps,
    enabled: updates.enabled !== undefined ? updates.enabled : existing.enabled,
  };
  db.prepare(`
    UPDATE ai_digest_sources
    SET display_name = ?, channel_id = ?, mention_role_id = ?, language = ?,
        topic_prompt = ?, include_keywords = ?, exclude_keywords = ?,
        max_input_chars = ?, max_output_words = ?, max_video_duration_minutes = ?,
        min_age_minutes = ?, post_mode = ?, delete_previous = ?, emoji_mode = ?,
        youtube_mode = ?, video_fps = ?, enabled = ?
    WHERE id = ?
  `).run(
    next.displayName,
    next.channelId,
    next.mentionRoleId,
    next.language,
    next.topicPrompt,
    next.includeKeywords,
    next.excludeKeywords,
    next.maxInputChars,
    next.maxOutputWords,
    next.maxVideoDurationMinutes,
    next.minAgeMinutes,
    next.postMode,
    next.deletePrevious === true ? 1 : next.deletePrevious === false ? 0 : null,
    next.emojiMode,
    next.youtubeMode,
    next.videoFps,
    next.enabled ? 1 : 0,
    id
  );
  return getAiDigestSourceById(id);
}

export function updateAiDigestSourceState(
  id: number,
  state: Partial<{
    lastItemId: string | null;
    lastMessageId: string | null;
    lastMessageChannelId: string | null;
    lastError: string | null;
    lastCheckedAt: number;
  }>
): void {
  const existing = getAiDigestSourceById(id);
  if (!existing) return;
  getDb().prepare(`
    UPDATE ai_digest_sources
    SET last_item_id = ?, last_message_id = ?, last_message_channel_id = ?,
        last_error = ?, last_checked_at = ?
    WHERE id = ?
  `).run(
    state.lastItemId !== undefined ? state.lastItemId : existing.lastItemId,
    state.lastMessageId !== undefined ? state.lastMessageId : existing.lastMessageId,
    state.lastMessageChannelId !== undefined ? state.lastMessageChannelId : existing.lastMessageChannelId,
    state.lastError !== undefined ? state.lastError : existing.lastError,
    state.lastCheckedAt ?? Date.now(),
    id
  );
}

export function deleteAiDigestSource(id: number): boolean {
  const info = getDb().prepare('DELETE FROM ai_digest_sources WHERE id = ?').run(id);
  return info.changes > 0;
}

export function hasSeenAiDigestItem(sourceId: number, itemId: string): boolean {
  const row = getDb()
    .prepare('SELECT status FROM ai_digest_seen_items WHERE source_id = ? AND item_id = ?')
    .get(sourceId, itemId) as { status: string } | undefined;
  return Boolean(row && row.status !== 'deferred');
}

export function hasAnyAiDigestSeenItem(sourceId: number): boolean {
  const row = getDb()
    .prepare('SELECT 1 FROM ai_digest_seen_items WHERE source_id = ? LIMIT 1')
    .get(sourceId);
  return Boolean(row);
}

export function markAiDigestItemSeen(sourceId: number, itemId: string, status: AiDigestSeenStatus = 'posted'): void {
  getDb().prepare(`
    INSERT INTO ai_digest_seen_items (source_id, item_id, status, seen_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(source_id, item_id) DO UPDATE SET status = excluded.status, seen_at = excluded.seen_at
  `).run(sourceId, itemId, status, Date.now());
}
