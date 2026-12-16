import { InteractionContextType, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { config } from './config.js';
import { buildDashboard, PERIODS } from './dashboard.js';
import { BOARD_PERMISSIONS, startBoard } from './live.js';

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

export async function handleInteraction(interaction) {
  if (!interaction.isChatInputCommand() || interaction.commandName !== COMMAND_NAME) return;

  try {
    if (!interaction.guild) return void (await interaction.reply(ephemeral('This command only works in a server.')));
    if (config.guildIds.size > 0 && !config.guildIds.has(interaction.guild.id)) {
      return void (await interaction.reply(ephemeral('Wrapped Police is not active in this server.')));
    }
    if (interaction.options.getSubcommand() === 'live') await handleLive(interaction);
    else await handleStats(interaction);
  } catch (err) {
    console.error(`[commands] /${COMMAND_NAME} failed:`, err);
    const msg = 'Something went wrong.';
    if (interaction.deferred || interaction.replied) await interaction.editReply(msg).catch(() => {});
    else await interaction.reply(ephemeral(msg)).catch(() => {});
  }
}
