import { InteractionContextType, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { config } from './config.js';
import { buildDashboard, PERIODS } from './dashboard.js';

const COMMAND_NAME = 'timefarm';

const dashboardCommand = new SlashCommandBuilder()
  .setName(COMMAND_NAME)
  .setDescription('Vis voice-statistik fra Wrapped Police')
  .addUserOption((o) => o.setName('bruger').setDescription('Vis kun for én bruger'))
  .addRoleOption((o) => o.setName('rolle').setDescription('Vis kun for medlemmer med en rolle'))
  .addStringOption((o) =>
    o
      .setName('periode')
      .setDescription('Tidsperiode (standard: altid)')
      .addChoices(...['24h', '7d', '30d', 'year'].map((value) => ({ name: PERIODS[value].label, value }))),
  )
  .setContexts(InteractionContextType.Guild)
  .toJSON();

export async function registerCommands(client) {
  if (config.guildIds.size > 0) {
    for (const id of config.guildIds) {
      const guild = client.guilds.cache.get(id);
      if (guild) await guild.commands.set([dashboardCommand]);
      else console.warn(`[commands] guild ${id} from GUILD_IDS not found, /${COMMAND_NAME} not registered there`);
    }
    // A global registration from an earlier run without GUILD_IDS would show up as a duplicate.
    await client.application.commands.set([]);
  } else {
    await client.application.commands.set([dashboardCommand]);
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

export async function handleInteraction(interaction) {
  if (!interaction.isChatInputCommand() || interaction.commandName !== COMMAND_NAME) return;

  try {
    const { guild } = interaction;
    if (!guild) return void (await interaction.reply(ephemeral('Kommandoen virker kun på en server.')));
    if (config.guildIds.size > 0 && !config.guildIds.has(guild.id)) {
      return void (await interaction.reply(ephemeral('Wrapped Police er ikke aktiv på denne server.')));
    }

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
  } catch (err) {
    console.error(`[commands] /${COMMAND_NAME} failed:`, err);
    const msg = 'Noget gik galt, da dashboardet skulle bygges.';
    if (interaction.deferred || interaction.replied) await interaction.editReply(msg).catch(() => {});
    else await interaction.reply(ephemeral(msg)).catch(() => {});
  }
}
