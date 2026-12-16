import { InteractionContextType, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { config } from './config.js';
import { buildDashboard, PERIODS } from './dashboard.js';
import { BOARD_PERMISSIONS, startBoard } from './live.js';
import { endPause, midnightAfter, remainingToday, startPause } from './pause.js';
import { logEvent } from './webhook.js';

const COMMAND_NAME = 'timefarm';

const timefarmCommand = new SlashCommandBuilder()
  .setName(COMMAND_NAME)
  .setDescription('Wrapped Police: who is farming hours?')
  .addSubcommand((sub) =>
    sub
      .setName('stats')
      .setDescription('Show leaderboards and statistics')
      .addUserOption((o) => o.setName('user').setDescription('Show the rap sheet for one member'))
      .addRoleOption((o) => o.setName('role').setDescription('Only show members with a role'))
      .addStringOption((o) =>
        o
          .setName('period')
          .setDescription('Time period (default: all time)')
          .addChoices(...['24h', '7d', '30d', 'year'].map((value) => ({ name: PERIODS[value].label, value }))),
      ),
  )
  .addSubcommand((sub) =>
    sub.setName('live').setDescription('Post a live board of who is about to be disconnected in this channel'),
  )
  .addSubcommand((sub) =>
    sub
      .setName('pause')
      .setDescription('Pause Wrapped Police for a member in voice, using their daily allowance')
      .addUserOption((o) => o.setName('user').setDescription('Who to pause (default: you)')),
  )
  .addSubcommand((sub) =>
    sub
      .setName('resume')
      .setDescription('End a pause early and keep the rest of the daily allowance')
      .addUserOption((o) => o.setName('user').setDescription('Who to resume (default: you)')),
  )
  .setContexts(InteractionContextType.Guild)
  .toJSON();

export async function registerCommands(client) {
  if (config.guildIds.size > 0) {
    for (const id of config.guildIds) {
      const guild = client.guilds.cache.get(id);
      if (guild) await guild.commands.set([timefarmCommand]);
      else console.warn(`[commands] guild ${id} from GUILD_IDS not found, /${COMMAND_NAME} not registered there`);
    }
    // A global registration from an earlier run without GUILD_IDS would show up as a duplicate.
    await client.application.commands.set([]);
  } else {
    await client.application.commands.set([timefarmCommand]);
  }
  console.log(`[commands] /${COMMAND_NAME} registered`);
}

const ephemeral = (content) => ({ content, flags: MessageFlags.Ephemeral });

async function roleMemberIds(guild, role) {
  if (guild.members.cache.size < guild.memberCount) {
    try {
      await guild.members.fetch();
    } catch (err) {
      console.warn('[commands] could not fetch all members, using cache:', err.message);
    }
  }
  return [...role.members.keys()];
}

async function handleStats(interaction) {
  const { guild } = interaction;
  const user = interaction.options.getUser('user');
  const role = interaction.options.getRole('role');
  if (user && role) {
    return void (await interaction.reply(ephemeral('Pick either a user or a role, not both.')));
  }

  await interaction.deferReply();

  let scope = { type: 'all', label: 'Whole server' };
  let userIds = null;
  if (user) {
    scope = { type: 'user', label: `<@${user.id}>` };
    userIds = [user.id];
  } else if (role && role.id !== guild.id) {
    scope = { type: 'role', label: `<@&${role.id}>` };
    userIds = await roleMemberIds(guild, guild.roles.cache.get(role.id) ?? role);
  }

  const periodKey = interaction.options.getString('period') ?? 'all';
  const embed = buildDashboard({ guild, scope, userIds, periodKey });
  await interaction.editReply({ embeds: [embed], allowedMentions: { parse: [] } });
}

async function handleLive(interaction) {
  const { channel, guild } = interaction;
  if (!channel?.isTextBased() || !channel.permissionsFor(guild.members.me)?.has(BOARD_PERMISSIONS)) {
    return void (await interaction.reply(
      ephemeral('I need **View Channel**, **Send Messages** and **Embed Links** in this channel.'),
    ));
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await startBoard(channel);
  await interaction.editReply('⏱️ The live board is running here now. Any previous board has been removed.');
}

const minutes = (ms) => `${Math.floor(ms / 60_000)} min`;
const stamp = (ms, style) => `<t:${Math.floor(ms / 1000)}:${style}>`;

async function targetMember(interaction) {
  const user = interaction.options.getUser('user') ?? interaction.user;
  return interaction.guild.members.fetch(user.id).catch(() => null);
}

async function handlePause(interaction) {
  const member = await targetMember(interaction);
  if (!member) return void (await interaction.reply(ephemeral('That member is not in this server.')));
  if (member.user.bot) return void (await interaction.reply(ephemeral('Bots are never checked anyway.')));

  const now = Date.now();
  const result = startPause(member, now);
  const errors = {
    'not-in-voice': `<@${member.id}> is not in a voice channel.`,
    'already-paused': `<@${member.id}> is already paused.`,
    'quota-used': `<@${member.id}> has used today's pause. It resets ${stamp(midnightAfter(now), 'R')}.`,
  };
  if (result.error) return void (await interaction.reply(ephemeral(errors[result.error])));

  await interaction.reply({
    content: `⏸️ <@${member.id}> is paused until ${stamp(result.until, 't')} (${minutes(result.until - now)} left today).`,
    allowedMentions: { parse: [] },
  });
  await logEvent({ level: 'skipped', title: 'Paused', member, channel: member.voice.channel, details: `by ${interaction.user.tag}` });
}

async function handleResume(interaction) {
  const member = await targetMember(interaction);
  if (!member) return void (await interaction.reply(ephemeral('That member is not in this server.')));
  if (!endPause(interaction.guild.id, member.id)) {
    return void (await interaction.reply(ephemeral(`<@${member.id}> is not paused.`)));
  }

  const left = remainingToday(interaction.guild.id, member.id);
  await interaction.reply({
    content: `▶️ <@${member.id}> is being watched again (${minutes(left)} of pause left today).`,
    allowedMentions: { parse: [] },
  });
  await logEvent({ level: 'skipped', title: 'Resumed', member, channel: member.voice.channel, details: `by ${interaction.user.tag}` });
}

const HANDLERS = { stats: handleStats, live: handleLive, pause: handlePause, resume: handleResume };

export async function handleInteraction(interaction) {
  if (!interaction.isChatInputCommand() || interaction.commandName !== COMMAND_NAME) return;

  try {
    if (!interaction.guild) return void (await interaction.reply(ephemeral('This command only works in a server.')));
    if (config.guildIds.size > 0 && !config.guildIds.has(interaction.guild.id)) {
      return void (await interaction.reply(ephemeral('Wrapped Police is not active in this server.')));
    }
    await HANDLERS[interaction.options.getSubcommand()](interaction);
  } catch (err) {
    console.error(`[commands] /${COMMAND_NAME} failed:`, err);
    const msg = 'Something went wrong.';
    if (interaction.deferred || interaction.replied) await interaction.editReply(msg).catch(() => {});
    else await interaction.reply(ephemeral(msg)).catch(() => {});
  }
}
