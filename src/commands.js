import { InteractionContextType, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { config } from './config.js';
import { buildDashboard, PERIODS } from './dashboard.js';
import { BOARD_PERMISSIONS, startBoard } from './live.js';

const COMMAND_NAME = 'timefarm';

const timefarmCommand = new SlashCommandBuilder()
  .setName(COMMAND_NAME)
  .setDescription('Wrapped Police: hvem farmer timer?')
  .addSubcommand((sub) =>
    sub
      .setName('statistik')
      .setDescription('Vis rangliste og statistik')
      .addUserOption((o) => o.setName('bruger').setDescription('Vis straffeattest for én bruger'))
      .addRoleOption((o) => o.setName('rolle').setDescription('Vis kun for medlemmer med en rolle'))
      .addStringOption((o) =>
        o
          .setName('periode')
          .setDescription('Tidsperiode (standard: altid)')
          .addChoices(...['24h', '7d', '30d', 'year'].map((value) => ({ name: PERIODS[value].label, value }))),
      ),
  )
  .addSubcommand((sub) =>
    sub.setName('live').setDescription('Post en live-oversigt over hvem der er på vej ud, i denne kanal'),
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
  const user = interaction.options.getUser('bruger');
  const role = interaction.options.getRole('rolle');
  if (user && role) {
    return void (await interaction.reply(ephemeral('Vælg enten en bruger eller en rolle – ikke begge.')));
  }

  await interaction.deferReply();

  let scope = { type: 'all', label: 'Hele serveren' };
  let userIds = null;
  if (user) {
    scope = { type: 'user', label: `<@${user.id}>` };
    userIds = [user.id];
  } else if (role && role.id !== guild.id) {
    scope = { type: 'role', label: `<@&${role.id}>` };
    userIds = await roleMemberIds(guild, guild.roles.cache.get(role.id) ?? role);
  }

  const periodKey = interaction.options.getString('periode') ?? 'all';
  const embed = buildDashboard({ guild, scope, userIds, periodKey });
  await interaction.editReply({ embeds: [embed], allowedMentions: { parse: [] } });
}

async function handleLive(interaction) {
  const { channel, guild } = interaction;
  if (!channel?.isTextBased() || !channel.permissionsFor(guild.members.me)?.has(BOARD_PERMISSIONS)) {
    return void (await interaction.reply(
      ephemeral('Jeg mangler **View Channel**, **Send Messages** eller **Embed Links** i denne kanal.'),
    ));
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await startBoard(channel);
  await interaction.editReply('⏱️ Live-oversigten kører nu her. En eventuel gammel oversigt er fjernet.');
}

export async function handleInteraction(interaction) {
  if (!interaction.isChatInputCommand() || interaction.commandName !== COMMAND_NAME) return;

  try {
    if (!interaction.guild) return void (await interaction.reply(ephemeral('Kommandoen virker kun på en server.')));
    if (config.guildIds.size > 0 && !config.guildIds.has(interaction.guild.id)) {
      return void (await interaction.reply(ephemeral('Wrapped Police er ikke aktiv på denne server.')));
    }
    if (interaction.options.getSubcommand() === 'live') await handleLive(interaction);
    else await handleStats(interaction);
  } catch (err) {
    console.error(`[commands] /${COMMAND_NAME} failed:`, err);
    const msg = 'Noget gik galt.';
    if (interaction.deferred || interaction.replied) await interaction.editReply(msg).catch(() => {});
    else await interaction.reply(ephemeral(msg)).catch(() => {});
  }
}
