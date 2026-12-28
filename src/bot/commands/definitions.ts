// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Command Definitions
// Licensed under MIT License

import { SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';

export const commands = [
  new SlashCommandBuilder()
    .setName('roles')
    .setDescription('Manage OnceButler roles')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(sub =>
      sub.setName('list').setDescription('List all managed roles'))
    .addSubcommand(sub =>
      sub.setName('add')
        .setDescription('Add or update a role definition')
        .addStringOption(opt => opt.setName('name').setDescription('Role name').setRequired(true))
        .addStringOption(opt =>
          opt.setName('category')
            .setDescription('Role category')
            .setRequired(true)
            .addChoices(
              { name: 'mood', value: 'mood' },
              { name: 'energy', value: 'energy' },
              { name: 'activity', value: 'activity' },
              { name: 'time', value: 'time' },
              { name: 'chaos', value: 'chaos' },
            ))
        .addIntegerOption(opt => opt.setName('priority').setDescription('Priority (higher = better)').setRequired(true))
        .addBooleanOption(opt => opt.setName('temporary').setDescription('Is temporary role'))
        .addIntegerOption(opt => opt.setName('duration').setDescription('Duration in minutes (for temp roles)')))
    .addSubcommand(sub =>
      sub.setName('remove')
        .setDescription('Remove a role from JSON storage')
        .addStringOption(opt => opt.setName('name').setDescription('Role name').setRequired(true)))
    .addSubcommand(sub =>
      sub.setName('import').setDescription('Import roles from JSON to Discord'))
    .addSubcommand(sub =>
      sub.setName('export').setDescription('Export Discord roles to JSON'))
    .addSubcommand(sub =>
      sub.setName('reload').setDescription('Reload role definitions from disk'))
    .addSubcommand(sub =>
      sub.setName('purge').setDescription('Delete ALL bot-managed roles from Discord')),

  new SlashCommandBuilder()
    .setName('stats')
    .setDescription('View your current stats'),

  new SlashCommandBuilder()
    .setName('leaderboard')
    .setDescription('View the server leaderboard')
    .addStringOption(opt =>
      opt.setName('stat')
        .setDescription('Stat to rank by')
        .setRequired(true)
        .addChoices(
          { name: 'Mood', value: 'mood' },
          { name: 'Energy', value: 'energy' },
          { name: 'Activity', value: 'activity' },
        )),

  new SlashCommandBuilder()
    .setName('trigger')
    .setDescription('Manage custom stat triggers')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(sub =>
      sub.setName('create')
        .setDescription('Create a new trigger')
        .addStringOption(opt => opt.setName('name').setDescription('Trigger name').setRequired(true))
        .addStringOption(opt =>
          opt.setName('stat')
            .setDescription('Stat to modify')
            .setRequired(true)
            .addChoices(
              { name: 'Mood', value: 'mood' },
              { name: 'Energy', value: 'energy' },
              { name: 'Activity', value: 'activity' },
            ))
        .addNumberOption(opt => opt.setName('modifier').setDescription('Stat modifier per tick (can be negative)').setRequired(true))
        .addIntegerOption(opt => opt.setName('duration').setDescription('Duration in minutes (empty = permanent)')))
    .addSubcommand(sub =>
      sub.setName('list').setDescription('List all triggers'))
    .addSubcommand(sub =>
      sub.setName('stop')
        .setDescription('Stop a trigger')
        .addIntegerOption(opt => opt.setName('id').setDescription('Trigger ID').setRequired(true))),

  new SlashCommandBuilder()
    .setName('achievements')
    .setDescription('View your achievements'),

  new SlashCommandBuilder()
    .setName('settings')
    .setDescription('Bot settings for this server')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(sub =>
      sub.setName('language')
        .setDescription('Set bot language for this server')
        .addStringOption(opt =>
          opt.setName('lang')
            .setDescription('Language')
            .setRequired(true)
            .addChoices(
              { name: '🇺🇸 English', value: 'en' },
              { name: '🇷🇺 Русский', value: 'ru' },
              { name: '🇩🇪 Deutsch', value: 'de' },
            )))
    .addSubcommandGroup(group =>
      group.setName('managers')
        .setDescription('Manage bot manager roles')
        .addSubcommand(sub =>
          sub.setName('add')
            .setDescription('Add a manager role')
            .addRoleOption(opt => opt.setName('role').setDescription('Role to add').setRequired(true)))
        .addSubcommand(sub =>
          sub.setName('remove')
            .setDescription('Remove a manager role')
            .addRoleOption(opt => opt.setName('role').setDescription('Role to remove').setRequired(true)))
        .addSubcommand(sub =>
          sub.setName('list')
            .setDescription('List all manager roles'))),

  new SlashCommandBuilder()
    .setName('version')
    .setDescription('Display bot version and system information'),

  new SlashCommandBuilder()
    .setName('setup')
    .setDescription('Configure OnceButler for this server'),

  new SlashCommandBuilder()
    .setName('hug')
    .setDescription('Give someone a warm hug!')
    .addUserOption(opt => opt.setName('user').setDescription('User to hug').setRequired(true)),

  new SlashCommandBuilder()
    .setName('duel')
    .setDescription('Challenge someone to a duel!')
    .addUserOption(opt => opt.setName('opponent').setDescription('User to challenge').setRequired(true))
    .addIntegerOption(opt => opt.setName('bet').setDescription('Optional coin wager').setMinValue(1)),

  new SlashCommandBuilder()
    .setName('rob')
    .setDescription('Attempt to rob coins from a member (cash only, bank is safe)')
    .addUserOption(opt => opt.setName('target').setDescription('Member to rob').setRequired(true)),

  // Giveaway commands
  new SlashCommandBuilder()
    .setName('giveaway')
    .setDescription('Manage giveaways')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(sub =>
      sub.setName('start')
        .setDescription('Start a new giveaway')
        .addStringOption(opt => opt.setName('prize').setDescription('Prize description').setRequired(true))
        .addStringOption(opt => 
          opt.setName('duration')
            .setDescription('Duration')
            .setRequired(true)
            .addChoices(
              { name: '1 hour', value: '60' },
              { name: '6 hours', value: '360' },
              { name: '1 day', value: '1440' },
              { name: 'Custom (enter minutes)', value: 'custom' },
            ))
        .addStringOption(opt => 
          opt.setName('winners')
            .setDescription('Number of winners')
            .setRequired(true)
            .addChoices(
              { name: '1 winner', value: '1' },
              { name: '3 winners', value: '3' },
              { name: '5 winners', value: '5' },
              { name: 'Custom', value: 'custom' },
            ))
        .addIntegerOption(opt => opt.setName('custom_duration').setDescription('Custom duration in minutes (if custom selected)'))
        .addIntegerOption(opt => opt.setName('days').setDescription('Duration in days (1-365)').setMinValue(1).setMaxValue(365))
        .addStringOption(opt => opt.setName('end_date').setDescription('Exact UTC end date/time (e.g. 2026-12-31 20:00)'))
        .addIntegerOption(opt => opt.setName('custom_winners').setDescription('Custom number of winners (if custom selected)'))
        .addRoleOption(opt => opt.setName('required_role').setDescription('Only this role can participate (optional)'))
        .addChannelOption(opt => opt.setName('channel').setDescription('Channel for giveaway (default: current)')))
    .addSubcommand(sub =>
      sub.setName('end')
        .setDescription('End a giveaway early')
        .addStringOption(opt => opt.setName('message_id').setDescription('Giveaway message ID').setRequired(true)))
    .addSubcommand(sub =>
      sub.setName('reroll')
        .setDescription('Reroll winners for a giveaway')
        .addStringOption(opt => opt.setName('message_id').setDescription('Giveaway message ID').setRequired(true))
        .addIntegerOption(opt => opt.setName('count').setDescription('Number of new winners (default: 1)')))
    .addSubcommand(sub =>
      sub.setName('list')
        .setDescription('List active giveaways'))
    .addSubcommand(sub =>
      sub.setName('delete')
        .setDescription('Delete a giveaway')
        .addStringOption(opt => opt.setName('message_id').setDescription('Giveaway message ID').setRequired(true))),

  // Economy commands
  new SlashCommandBuilder()
    .setName('economy')
    .setDescription('Economy system commands')
    .addSubcommand(sub =>
      sub.setName('balance')
        .setDescription('Check your balance')
        .addUserOption(opt => opt.setName('user').setDescription('User to check (optional)')))
    .addSubcommand(sub =>
      sub.setName('daily')
        .setDescription('Claim your daily reward'))
    .addSubcommand(sub =>
      sub.setName('work')
        .setDescription('Work to earn money'))
    .addSubcommand(sub =>
      sub.setName('pay')
        .setDescription('Pay another user')
        .addUserOption(opt => opt.setName('user').setDescription('User to pay').setRequired(true))
        .addIntegerOption(opt => opt.setName('amount').setDescription('Amount to pay').setRequired(true)))
    .addSubcommand(sub =>
      sub.setName('deposit')
        .setDescription('Deposit money to bank')
        .addIntegerOption(opt => opt.setName('amount').setDescription('Amount to deposit').setRequired(true)))
    .addSubcommand(sub =>
      sub.setName('withdraw')
        .setDescription('Withdraw money from bank')
        .addIntegerOption(opt => opt.setName('amount').setDescription('Amount to withdraw').setRequired(true)))
    .addSubcommand(sub =>
      sub.setName('leaderboard')
        .setDescription('View economy leaderboard'))
    .addSubcommand(sub =>
      sub.setName('shop')
        .setDescription('View available items in shop'))
    .addSubcommand(sub =>
      sub.setName('buy')
        .setDescription('Buy an item from shop')
        .addIntegerOption(opt => opt.setName('item_id').setDescription('Item ID to buy').setRequired(true)))
    .addSubcommandGroup(group =>
      group.setName('admin')
        .setDescription('Admin economy commands')
        .addSubcommand(sub =>
          sub.setName('give')
            .setDescription('Give money to a user')
            .addUserOption(opt => opt.setName('user').setDescription('User to give money').setRequired(true))
            .addIntegerOption(opt => opt.setName('amount').setDescription('Amount to give').setRequired(true)))
        .addSubcommand(sub =>
          sub.setName('take')
            .setDescription('Take money from a user')
            .addUserOption(opt => opt.setName('user').setDescription('User to take money from').setRequired(true))
            .addIntegerOption(opt => opt.setName('amount').setDescription('Amount to take').setRequired(true)))
        .addSubcommand(sub =>
          sub.setName('additem')
            .setDescription('Add item to shop')
            .addStringOption(opt => opt.setName('name').setDescription('Item name').setRequired(true))
            .addStringOption(opt => opt.setName('description').setDescription('Item description').setRequired(true))
            .addIntegerOption(opt => opt.setName('price').setDescription('Item price').setRequired(true))
            .addRoleOption(opt => opt.setName('role').setDescription('Role to give on purchase (optional)'))
            .addIntegerOption(opt => opt.setName('stock').setDescription('Stock limit (empty = unlimited)')))
        .addSubcommand(sub =>
          sub.setName('removeitem')
            .setDescription('Remove item from shop')
            .addIntegerOption(opt => opt.setName('item_id').setDescription('Item ID to remove').setRequired(true)))),

  // Economy aliases for convenience
  new SlashCommandBuilder()
    .setName('balance')
    .setDescription('Check your balance')
    .addUserOption(opt => opt.setName('user').setDescription('User to check (optional)')),

  new SlashCommandBuilder()
    .setName('daily')
    .setDescription('Claim your daily reward'),

  new SlashCommandBuilder()
    .setName('work')
    .setDescription('Work to earn money'),

  new SlashCommandBuilder()
    .setName('shop')
    .setDescription('View available items in shop'),

  // Mini-games commands
  new SlashCommandBuilder()
    .setName('games')
    .setDescription('Casino mini-games')
    .addSubcommand(sub =>
      sub.setName('coinflip')
        .setDescription('Flip a coin and bet on the result')
        .addIntegerOption(opt => opt.setName('bet').setDescription('Amount to bet').setRequired(true))
        .addStringOption(opt => 
          opt.setName('choice')
            .setDescription('Heads or tails')
            .setRequired(true)
            .addChoices(
              { name: '🪙 Heads', value: 'heads' },
              { name: '🌙 Tails', value: 'tails' },
            )))
    .addSubcommand(sub =>
      sub.setName('slots')
        .setDescription('Play the slot machine')
        .addIntegerOption(opt => opt.setName('bet').setDescription('Amount to bet').setRequired(true)))
    .addSubcommand(sub =>
      sub.setName('roulette')
        .setDescription('Play roulette')
        .addIntegerOption(opt => opt.setName('bet').setDescription('Amount to bet').setRequired(true))
        .addStringOption(opt =>
          opt.setName('choice')
            .setDescription('What to bet on')
            .setRequired(true)
            .addChoices(
              { name: '🔴 Red', value: 'red' },
              { name: '⚫ Black', value: 'black' },
              { name: '🟢 Green (0)', value: 'green' },
              { name: 'Odd', value: 'odd' },
              { name: 'Even', value: 'even' },
              { name: 'Low (1-18)', value: 'low' },
              { name: 'High (19-36)', value: 'high' },
            )))
    .addSubcommand(sub =>
      sub.setName('blackjack')
        .setDescription('Play blackjack against the dealer')
        .addIntegerOption(opt => opt.setName('bet').setDescription('Amount to bet').setRequired(true)))
    .addSubcommand(sub =>
      sub.setName('dice')
        .setDescription('Roll two dice and guess the total')
        .addIntegerOption(opt => opt.setName('bet').setDescription('Amount to bet').setRequired(true))
        .addIntegerOption(opt => 
          opt.setName('target')
            .setDescription('Target total (2-12)')
            .setRequired(true)
            .setMinValue(2)
            .setMaxValue(12))),

  // Casino interactive menu
  new SlashCommandBuilder()
    .setName('casino')
    .setDescription('Open the interactive casino menu'),

  // Leveling commands
  new SlashCommandBuilder()
    .setName('level')
    .setDescription('Leveling system commands')
    .addSubcommand(sub =>
      sub.setName('rank')
        .setDescription('Check your or someone\'s level')
        .addUserOption(opt => opt.setName('user').setDescription('User to check (optional)')))
    .addSubcommand(sub =>
      sub.setName('leaderboard')
        .setDescription('View the level leaderboard'))
    .addSubcommand(sub =>
      sub.setName('setlevel')
        .setDescription('Set a user\'s level (Admin only)')
        .addUserOption(opt => opt.setName('user').setDescription('User to set level for').setRequired(true))
        .addIntegerOption(opt => opt.setName('level').setDescription('Level to set').setRequired(true).setMinValue(0).setMaxValue(1000))),

  // Reaction Roles commands
  new SlashCommandBuilder()
    .setName('reactionroles')
    .setDescription('Manage reaction role panels')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand(sub =>
      sub.setName('create')
        .setDescription('Create a new reaction role panel')
        .addStringOption(opt => opt.setName('title').setDescription('Panel title').setRequired(true))
        .addStringOption(opt => opt.setName('description').setDescription('Panel description'))
        .addChannelOption(opt => opt.setName('channel').setDescription('Channel for the panel (default: current)')))
    .addSubcommand(sub =>
      sub.setName('add')
        .setDescription('Add a role to a panel')
        .addIntegerOption(opt => opt.setName('panel_id').setDescription('Panel ID').setRequired(true))
        .addStringOption(opt => opt.setName('emoji').setDescription('Emoji to react with').setRequired(true))
        .addRoleOption(opt => opt.setName('role').setDescription('Role to assign').setRequired(true)))
    .addSubcommand(sub =>
      sub.setName('list')
        .setDescription('List all reaction role panels'))
    .addSubcommand(sub =>
      sub.setName('edit')
        .setDescription('Edit a reaction role panel title and/or description')
        .addIntegerOption(opt => opt.setName('panel_id').setDescription('Panel ID to edit').setRequired(true))
        .addStringOption(opt => opt.setName('title').setDescription('New panel title'))
        .addStringOption(opt => opt.setName('description').setDescription('New panel description')))
    .addSubcommand(sub =>
      sub.setName('remove')
        .setDescription('Remove a role from a panel')
        .addIntegerOption(opt => opt.setName('panel_id').setDescription('Panel ID').setRequired(true))
        .addStringOption(opt => opt.setName('emoji').setDescription('Emoji to remove').setRequired(true)))
    .addSubcommand(sub =>
      sub.setName('delete')
        .setDescription('Delete a reaction role panel')
        .addIntegerOption(opt => opt.setName('panel_id').setDescription('Panel ID to delete').setRequired(true))),

  // Inventory commands
  new SlashCommandBuilder()
    .setName('inventory')
    .setDescription('Manage your inventory and equipment')
    .addSubcommand(sub =>
      sub.setName('view')
        .setDescription('View your inventory'))
    .addSubcommand(sub =>
      sub.setName('equip')
        .setDescription('Equip an item')
        .addIntegerOption(opt => opt.setName('item_id').setDescription('Item ID to equip').setRequired(true)))
    .addSubcommand(sub =>
      sub.setName('unequip')
        .setDescription('Unequip an item')
        .addIntegerOption(opt => opt.setName('item_id').setDescription('Item ID to unequip').setRequired(true)))
    .addSubcommand(sub =>
      sub.setName('use')
        .setDescription('Use a consumable item (potion)')
        .addIntegerOption(opt => opt.setName('item_id').setDescription('Item ID to use').setRequired(true)))
    .addSubcommand(sub =>
      sub.setName('shop')
        .setDescription('View the item shop'))
    .addSubcommand(sub =>
      sub.setName('buy')
        .setDescription('Buy an item from the shop')
        .addIntegerOption(opt => opt.setName('item_id').setDescription('Item ID to buy').setRequired(true)))
    .addSubcommand(sub =>
      sub.setName('stats')
        .setDescription('View combat stats from equipment')
        .addUserOption(opt => opt.setName('user').setDescription('User to check (optional)'))),

  // Image Generation
  new SlashCommandBuilder()
    .setName('imagine')
    .setDescription('Generate an image using AI (Cloudflare FLUX)')
    .addStringOption(option =>
      option
        .setName('prompt')
        .setDescription('What do you want to generate?')
        .setRequired(true)
        .setMaxLength(1000)
    )
    .addStringOption(option =>
      option
        .setName('aspect')
        .setDescription('Aspect ratio of the image')
        .setRequired(false)
        .addChoices(
          { name: '1:1 (Square)', value: '1:1' },
          { name: '16:9 (Landscape)', value: '16:9' },
          { name: '9:16 (Portrait)', value: '9:16' },
          { name: '4:3 (Standard)', value: '4:3' },
          { name: '3:4 (Portrait Standard)', value: '3:4' },
        )
    )
    .addIntegerOption(option =>
      option
        .setName('steps')
        .setDescription('Number of inference steps (4-8, higher = better quality but slower)')
        .setRequired(false)
        .setMinValue(4)
        .setMaxValue(8)
    ),

  // Voice channel management
  new SlashCommandBuilder()
    .setName('voice')
    .setDescription('Manage your temporary voice channel')
    .addSubcommand(sub =>
      sub.setName('rename')
        .setDescription('Rename your channel')
        .addStringOption(opt => 
          opt.setName('name')
            .setDescription('New channel name')
            .setRequired(true)
            .setMaxLength(100)))
    .addSubcommand(sub =>
      sub.setName('limit')
        .setDescription('Set user limit for your channel')
        .addIntegerOption(opt => 
          opt.setName('count')
            .setDescription('User limit (0 = unlimited)')
            .setRequired(true)
            .setMinValue(0)
            .setMaxValue(99)))
    .addSubcommand(sub =>
      sub.setName('lock')
        .setDescription('Lock your channel (prevent new users from joining)'))
    .addSubcommand(sub =>
      sub.setName('unlock')
        .setDescription('Unlock your channel (allow everyone to join)'))
    .addSubcommand(sub =>
      sub.setName('kick')
        .setDescription('Kick a user from your channel')
        .addUserOption(opt =>
          opt.setName('user')
            .setDescription('User to kick')
            .setRequired(true)))
    .addSubcommand(sub =>
      sub.setName('permit')
        .setDescription('Allow a user to join your locked channel')
        .addUserOption(opt =>
          opt.setName('user')
            .setDescription('User to permit')
            .setRequired(true)))
    .addSubcommand(sub =>
      sub.setName('reject')
        .setDescription('Ban a user from your channel')
        .addUserOption(opt =>
          opt.setName('user')
            .setDescription('User to reject')
            .setRequired(true)))
    .addSubcommand(sub =>
      sub.setName('claim')
        .setDescription('Claim ownership of the channel if current owner left'))
    .addSubcommand(sub =>
      sub.setName('transfer')
        .setDescription('Transfer channel ownership to another member')
        .addUserOption(opt =>
          opt.setName('user')
            .setDescription('New owner')
            .setRequired(true)))
    .addSubcommand(sub =>
      sub.setName('region')
        .setDescription('Change voice server region')
        .addStringOption(opt =>
          opt.setName('region')
            .setDescription('Voice region')
            .setRequired(true)
            .addChoices(
              { name: '🌐 Auto (Automatic)', value: 'auto' },
              { name: '🇷🇺 Russia', value: 'russia' },
              { name: '🇳🇱 Rotterdam', value: 'rotterdam' },
              { name: '🇩🇪 Frankfurt', value: 'frankfurt' },
              { name: '🇵🇱 Warsaw', value: 'warsaw' },
              { name: '🇫🇮 Helsinki', value: 'helsinki' },
              { name: '🇷🇴 Bucharest', value: 'bucharest' },
              { name: '🇬🇧 London', value: 'london' },
              { name: '🇪🇸 Madrid', value: 'madrid' },
              { name: '🇸🇪 Stockholm', value: 'stockholm' },
              { name: '🇺🇸 US East', value: 'us-east' },
              { name: '🇺🇸 US Central', value: 'us-central' },
              { name: '🇺🇸 US West', value: 'us-west' },
              { name: '🇸🇬 Singapore', value: 'singapore' },
              { name: '🇯🇵 Japan', value: 'japan' },
              { name: '🇭🇰 Hong Kong', value: 'hongkong' },
              { name: '🇧🇷 Brazil', value: 'brazil' },
              { name: '🇦🇺 Sydney', value: 'sydney' },
              { name: '🇮🇳 India', value: 'india' }
            )))
    .addSubcommand(sub =>
      sub.setName('info')
        .setDescription('View information about your channel')),

  // AI Commands
  new SlashCommandBuilder()
    .setName('ai')
    .setDescription('Chat with AI')
    .addStringOption(opt =>
      opt.setName('prompt')
        .setDescription('Your message to AI')
        .setRequired(true)
        .setMaxLength(2000))
    .addAttachmentOption(opt =>
      opt.setName('image')
        .setDescription('Optional image for AI to analyze')
        .setRequired(false)),

  new SlashCommandBuilder()
    .setName('translate')
    .setDescription('Translate text to another language')
    .addStringOption(opt =>
      opt.setName('text')
        .setDescription('Text to translate')
        .setRequired(true)
        .setMaxLength(2000))
    .addStringOption(opt =>
      opt.setName('language')
        .setDescription('Target language code (e.g., ru, en, de, fr)')
        .setRequired(false)
        .setMaxLength(5)),

  new SlashCommandBuilder()
    .setName('steamadmin')
    .setDescription('Steam News Bot Administration (Bot Owner only)')
    .addSubcommand(sub =>
      sub.setName('panel')
        .setDescription('Open Steam News administration panel'))
    .addSubcommand(sub =>
      sub.setName('model')
        .setDescription('Set or view Gemini model for Steam News processing')
        .addStringOption(opt =>
          opt.setName('name')
            .setDescription('Gemini model name (e.g. gemini-2.5-flash)')
            .setRequired(false))),

  // Tickets / Support
  new SlashCommandBuilder()
    .setName('ticket')
    .setDescription('Support tickets management')
    .addSubcommand(sub =>
      sub.setName('open')
        .setDescription('Open a new support ticket')
        .addStringOption(opt => opt.setName('topic').setDescription('Short subject').setMaxLength(200)))
    .addSubcommand(sub => sub.setName('claim').setDescription('Claim current ticket (support staff)'))
    .addSubcommand(sub =>
      sub.setName('close')
        .setDescription('Close current ticket')
        .addStringOption(opt => opt.setName('reason').setDescription('Closing reason').setMaxLength(300)))
    .addSubcommand(sub =>
      sub.setName('add')
        .setDescription('Add a member to current ticket')
        .addUserOption(opt => opt.setName('user').setDescription('Member to add').setRequired(true)))
    .addSubcommand(sub => sub.setName('panel').setDescription('Publish or refresh the ticket panel (Admin/Manager)')),

  // LFG / Squad Signups
  new SlashCommandBuilder()
    .setName('lfg')
    .setDescription('Squad signups and raid group finder')
    .addSubcommand(sub =>
      sub.setName('create')
        .setDescription('Create a new LFG / Raid signup')
        .addStringOption(opt => opt.setName('title').setDescription('Event title (optional if using template)').setMaxLength(100))
        .addStringOption(opt => opt.setName('date').setDescription('Start date & time (e.g. 25.12.2026 20:00, завтра 19:30)').setMaxLength(40))
        .addIntegerOption(opt => opt.setName('template_id').setDescription('Saved LFG template ID').setMinValue(1))
        .addStringOption(opt => opt.setName('game').setDescription('Game name').setMaxLength(80))
        .addStringOption(opt =>
          opt.setName('activity')
            .setDescription('Activity type')
            .addChoices(
              { name: 'Raid / Boss', value: 'raid' },
              { name: 'Dungeon / Silo', value: 'dungeon' },
              { name: 'PvP / War', value: 'pvp' },
              { name: 'Co-op / Chill', value: 'coop' }
            ))
        .addIntegerOption(opt => opt.setName('slots').setDescription('Max slots (2-50)').setMinValue(2).setMaxValue(50))
        .addIntegerOption(opt => opt.setName('in_minutes').setDescription('Starts in X minutes').setMinValue(5).setMaxValue(20160))
        .addStringOption(opt =>
          opt.setName('mode')
            .setDescription('Signup style')
            .addChoices(
              { name: 'Open Squad Slots', value: 'squad' },
              { name: 'Role-Based (Tank / Healer / DPS / Flex)', value: 'roles' }
            ))
        .addStringOption(opt => opt.setName('description').setDescription('Extra details or requirements').setMaxLength(400)))
    .addSubcommand(sub => sub.setName('list').setDescription('List active LFG events'))
    .addSubcommand(sub =>
      sub.setName('close')
        .setDescription('Close an active LFG event')
        .addIntegerOption(opt => opt.setName('id').setDescription('LFG event ID').setRequired(true))),

  // Stream & Feed Alerts
  new SlashCommandBuilder()
    .setName('streams')
    .setDescription('Manage Twitch, YouTube, and RSS feed alerts (Admin/Manager)')
    .addSubcommand(sub =>
      sub.setName('add')
        .setDescription('Add a Twitch, YouTube, or RSS alert source')
        .addStringOption(opt =>
          opt.setName('platform')
            .setDescription('Source platform')
            .setRequired(true)
            .addChoices(
              { name: 'Twitch Live', value: 'twitch' },
              { name: 'YouTube Channel', value: 'youtube' },
              { name: 'RSS / Atom Feed', value: 'rss' }
            ))
        .addStringOption(opt => opt.setName('source').setDescription('Twitch login, YouTube channel/handle, or RSS URL').setRequired(true))
        .addStringOption(opt => opt.setName('name').setDescription('Display name').setMaxLength(80))
        .addChannelOption(opt => opt.setName('channel').setDescription('Override alert channel'))
        .addRoleOption(opt => opt.setName('role').setDescription('Role to mention')))
    .addSubcommand(sub => sub.setName('list').setDescription('List configured stream & feed alerts'))
    .addSubcommand(sub =>
      sub.setName('remove')
        .setDescription('Remove an alert feed')
        .addIntegerOption(opt => opt.setName('id').setDescription('Feed ID').setRequired(true)))
    .addSubcommand(sub =>
      sub.setName('test')
        .setDescription('Test a configured stream/RSS feed')
        .addIntegerOption(opt => opt.setName('id').setDescription('Feed ID').setRequired(true))),

  // Birthdays
  new SlashCommandBuilder()
    .setName('birthday')
    .setDescription('Server birthday calendar and zodiac sign')
    .addSubcommand(sub =>
      sub.setName('set')
        .setDescription('Set your birthday')
        .addIntegerOption(opt => opt.setName('day').setDescription('Day (1-31)').setRequired(true).setMinValue(1).setMaxValue(31))
        .addIntegerOption(opt => opt.setName('month').setDescription('Month (1-12)').setRequired(true).setMinValue(1).setMaxValue(12))
        .addIntegerOption(opt => opt.setName('year').setDescription('Optional birth year').setMinValue(1920).setMaxValue(2026))
        .addStringOption(opt => opt.setName('name').setDescription('Optional display name (e.g. first name)').setMaxLength(80))
        .addBooleanOption(opt => opt.setName('private').setDescription('Hide your name in the server calendar list')))
    .addSubcommand(sub => sub.setName('remove').setDescription('Remove your saved birthday'))
    .addSubcommand(sub =>
      sub.setName('visibility')
        .setDescription('Choose whether your name appears in the birthday list')
        .addStringOption(opt =>
          opt.setName('mode')
            .setDescription('Visibility mode')
            .setRequired(true)
            .addChoices(
              { name: 'Public (show my name)', value: 'public' },
              { name: 'Hidden (count only)', value: 'private' }
            )))
    .addSubcommand(sub => sub.setName('list').setDescription('View server birthdays list'))
    .addSubcommand(sub => sub.setName('panel').setDescription('Publish or refresh the zodiac birthday panel & calendar (Admin/Manager)'))
    .addSubcommand(sub =>
      sub.setName('add')
        .setDescription('Manually add or update a member or non-Discord birthday (Admin/Manager)')
        .addIntegerOption(opt => opt.setName('day').setDescription('Day (1-31)').setRequired(true).setMinValue(1).setMaxValue(31))
        .addIntegerOption(opt => opt.setName('month').setDescription('Month (1-12)').setRequired(true).setMinValue(1).setMaxValue(12))
        .addUserOption(opt => opt.setName('user').setDescription('Discord member (leave empty for non-Discord person)'))
        .addStringOption(opt => opt.setName('name').setDescription('Name (required for non-Discord person, optional label for Discord member)').setMaxLength(80))
        .addIntegerOption(opt => opt.setName('year').setDescription('Optional birth year').setMinValue(1920).setMaxValue(2026))
        .addBooleanOption(opt => opt.setName('private').setDescription('Hide identity in user_choice calendar mode')))
    .addSubcommand(sub =>
      sub.setName('admin-remove')
        .setDescription('Remove any birthday entry by Discord user or manual name (Admin/Manager)')
        .addUserOption(opt => opt.setName('user').setDescription('Discord member to remove'))
        .addStringOption(opt => opt.setName('target').setDescription('Manual entry name or record ID (e.g. non-Discord name)').setMaxLength(80))),

  // Gaming & Community Member Card
  new SlashCommandBuilder()
    .setName('profile')
    .setDescription('View or edit gaming & community member profile card')
    .addSubcommand(sub =>
      sub.setName('view')
        .setDescription('View your or another member profile card')
        .addUserOption(opt => opt.setName('user').setDescription('Target member')))
    .addSubcommand(sub => sub.setName('edit').setDescription('Edit your in-game name, favorite game, timezone, and bio')),

  // RPG commands (desktop Discord login for rpg.murr.li)
  new SlashCommandBuilder()
    .setName('rpg')
    .setDescription('OnceButler RPG commands')
    .addSubcommand(sub =>
      sub.setName('login')
        .setDescription('Sign in to rpg.murr.li using a one-time code from your phone')),
];