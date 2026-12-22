import {
  ActionRowBuilder, ButtonStyle, MessageFlags,
  RoleSelectMenuBuilder, StringSelectMenuBuilder, StringSelectMenuOptionBuilder
} from "discord.js";
import { createGamePanel, gamePayload } from "./game-ui.js";
import { getGuildSettings, updateGuildSettings } from "../db/guild-settings-repository.js";

export const AVERO_PERMISSION_COMMANDS = Object.freeze([
  "achievements","admin","ai","ask","autoresponder","balance","buy","collections","coinflip","config",
  "contracts","creator","daily","games","guess","help","inventory","leaderboard","perks","ping","profile",
  "profile-edit","rep","rps","scavenge","setup","shop","titles","vault","work","convert","pet","reminders"
]);
const PAGE_SIZE = 25;
export async function updateCommandPermissionsPanel(interaction, payload) {
  const sourceIsV2 = Boolean(interaction.message?.flags?.has?.(MessageFlags.IsComponentsV2));
  const payloadIsV2 = Boolean((payload?.flags ?? 0) & MessageFlags.IsComponentsV2);
  const hasLegacyFields = payload && (
    Object.hasOwn(payload, "content") ||
    Object.hasOwn(payload, "embeds") ||
    (Array.isArray(payload.components) && payload.components.length > 0 && !payloadIsV2)
  );

  if (sourceIsV2 && hasLegacyFields) {
    if (!interaction.deferred && !interaction.replied) await interaction.deferUpdate();
    return interaction.followUp({
      ...payload,
      flags: (payload.flags ?? 0) | MessageFlags.Ephemeral
    });
  }
  if (interaction.deferred) return interaction.editReply(payload);
  if (interaction.replied) return interaction.followUp(payload);
  return interaction.update(payload);
}
const ID = /^\d{17,20}$/;

export function isAveroCommandAllowed(settings, member, commandName, ownerId, permissions) {
  if (!settings || !Array.isArray(settings.commandRolePermissions) || settings.commandRolePermissions.length === 0) return true;
  if (permissions?.has?.("Administrator") || member?.permissions?.has?.("Administrator") || (ownerId && (member?.user?.id === ownerId || member?.id === ownerId))) return true;
  const roleIds = member?.roles?.cache?.keys ? [...member.roles.cache.keys()] : Array.isArray(member?.roles) ? member.roles : [];
  const memberRoleIds = new Set(roleIds);
  const applicable = settings.commandRolePermissions.filter((entry) => memberRoleIds.has(entry.roleId));
  if (!applicable.length) return false;
  return applicable.some((entry) => Array.isArray(entry.commands) && entry.commands.includes(commandName));
}

function permissionPanel(role, rules, page = 0) {
  const commands = AVERO_PERMISSION_COMMANDS;
  const pages = Math.ceil(commands.length / PAGE_SIZE);
  const currentPage = Math.max(0, Math.min(page, pages - 1));
  const pageCommands = commands.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const selected = new Set(rules.find((entry) => entry.roleId === role.id)?.commands ?? []);
  const menu = new StringSelectMenuBuilder()
    .setCustomId("avero-config-select|permissions-commands|" + role.id + "|" + currentPage)
    .setPlaceholder("Choose commands this role can use")
    .setMinValues(0).setMaxValues(pageCommands.length)
    .addOptions(pageCommands.map((name) => new StringSelectMenuOptionBuilder()
      .setLabel("/" + name).setValue(name).setDefault(selected.has(name))));
  const buttons = [
    { customId: "avero-config|permissions-all|" + role.id, label: "Select all", style: ButtonStyle.Success },
    { customId: "avero-config|permissions-clear|" + role.id, label: "Clear all", style: ButtonStyle.Secondary },
    { customId: "avero-config|permissions-remove|" + role.id, label: "Remove role rule", style: ButtonStyle.Danger },
    { customId: "avero-config|permissions-page|" + role.id + "|" + Math.max(0, currentPage - 1), label: "Previous", style: ButtonStyle.Secondary, disabled: currentPage === 0 },
    { customId: "avero-config|permissions-page|" + role.id + "|" + Math.min(pages - 1, currentPage + 1), label: "Next", style: ButtonStyle.Secondary, disabled: currentPage >= pages - 1 }
  ];
  const assigned = selected.size ? [...selected].sort().map((name) => "`/" + name + "`").join(", ") : "No commands selected";
  return gamePayload(createGamePanel({
    title: "Role command access · " + role.name,
    eyebrow: "AVERO / CONFIG / ROLES & PERMISSIONS",
    description: "Select the Avero commands this role can use. Changes save automatically. Members with multiple configured roles receive the combined permissions of those roles.",
    sections: [
      "**ACCESS SUMMARY** · " + selected.size + " of " + commands.length + " commands enabled.",
      "**SELECTED COMMANDS**\n" + assigned.slice(0, 1800),
      "**PAGE** · " + (currentPage + 1) + " / " + pages + " · Select all applies to every Avero command."
    ],
    selectMenus: [new ActionRowBuilder().addComponents(menu)],
    buttons,
    footer: "SERVER ADMINS ALWAYS RETAIN ACCESS • SLASH + AVERO PREFIX",
    separators: true
  }));
}

async function openRoleEditor(interaction, prisma, roleId, page = 0) {
  if (!ID.test(roleId || "")) throw new TypeError("That role selection is invalid.");
  const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
  if (!role || role.id === interaction.guild.id || role.managed) throw new TypeError("Choose a regular server role.");
  const settings = await getGuildSettings(prisma, interaction.guildId);
  await updateCommandPermissionsPanel(interaction, permissionPanel(role, settings.commandRolePermissions ?? [], page));
}

export async function handleCommandPermissionsButton(interaction, prisma) {
  const parts = interaction.customId.split("|");
  const action = parts[1];
  if (!action?.startsWith("permissions-")) return false;
  if (!interaction.guildId || !interaction.memberPermissions?.has?.("Administrator")) {
    await interaction.reply({ content: "Only server administrators can edit Roles & Permissions.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "permissions-open") {
    const roleMenu = new RoleSelectMenuBuilder()
      .setCustomId("avero-config-select|permissions-role")
      .setPlaceholder("Select a server role")
      .setMinValues(1).setMaxValues(1);
    await interaction.reply({
      ...gamePayload(createGamePanel({
        title: "Choose a role",
        eyebrow: "AVERO / CONFIG / ROLES & PERMISSIONS",
        description: "Select the server role whose Avero command access you want to configure. The next panel lets you choose individual commands, select all, or clear the role's access.",
        selectMenus: [new ActionRowBuilder().addComponents(roleMenu)],
        footer: "SERVER ADMINS ALWAYS RETAIN ACCESS"
      })),
      flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
    });
    return true;
  }
  if (!interaction.deferred && !interaction.replied) await interaction.deferUpdate();
  const roleId = parts[2];
  const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
  if (!role || role.id === interaction.guild.id || role.managed) {
    await updateCommandPermissionsPanel(interaction, { content: "That role is no longer available. Reopen Roles & Permissions.", components: [] });
    return true;
  }
  const settings = await getGuildSettings(prisma, interaction.guildId);
  const rules = Array.isArray(settings.commandRolePermissions) ? settings.commandRolePermissions : [];
  if (action === "permissions-page") {
    await updateCommandPermissionsPanel(interaction, permissionPanel(role, rules, Number(parts[3]) || 0));
    return true;
  }
  if (action === "permissions-all" || action === "permissions-clear" || action === "permissions-remove") {
    const next = action === "permissions-remove"
      ? rules.filter((entry) => entry.roleId !== roleId)
      : [...rules.filter((entry) => entry.roleId !== roleId), {
          roleId, commands: action === "permissions-all" ? [...AVERO_PERMISSION_COMMANDS] : []
        }];
    await updateGuildSettings(prisma, interaction.guildId, { commandRolePermissions: next });
    if (action === "permissions-remove") {
      await updateCommandPermissionsPanel(interaction, { content: "Removed the command-access rule for " + role.toString() + ". With no role rules configured, Avero commands are open to everyone again.", components: [] });
      return true;
    }
    await updateCommandPermissionsPanel(interaction, permissionPanel(role, next));
    return true;
  }
  return false;
}

export async function handleCommandPermissionsSelect(interaction, prisma) {
  const parts = interaction.customId.split("|");
  const action = parts[1];
  if (!action?.startsWith("permissions-")) return false;
  if (!interaction.guildId || !interaction.memberPermissions?.has?.("Administrator")) {
    await interaction.reply({ content: "Only server administrators can edit Roles & Permissions.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (action === "permissions-role") {
    const roleId = interaction.values?.[0];
    const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
    if (!role || role.id === interaction.guild.id || role.managed) {
      await updateCommandPermissionsPanel(interaction, { content: "Choose a regular server role.", components: [] });
      return true;
    }
    const settings = await getGuildSettings(prisma, interaction.guildId);
    await updateCommandPermissionsPanel(interaction, permissionPanel(role, settings.commandRolePermissions ?? []));
    return true;
  }
  if (action === "permissions-commands") {
    const roleId = parts[2], page = Number(parts[3]) || 0;
    const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
    if (!role || role.id === interaction.guild.id || role.managed) {
      await updateCommandPermissionsPanel(interaction, { content: "That role is no longer available.", components: [] });
      return true;
    }
    const settings = await getGuildSettings(prisma, interaction.guildId);
    const rules = Array.isArray(settings.commandRolePermissions) ? settings.commandRolePermissions : [];
    const current = rules.find((entry) => entry.roleId === roleId)?.commands ?? [];
    const pageCommands = AVERO_PERMISSION_COMMANDS.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
    const chosen = new Set([...current.filter((name) => !pageCommands.includes(name)), ...(interaction.values ?? [])]);
    const next = [...rules.filter((entry) => entry.roleId !== roleId), { roleId, commands: [...chosen] }];
    await updateGuildSettings(prisma, interaction.guildId, { commandRolePermissions: next });
    await updateCommandPermissionsPanel(interaction, permissionPanel(role, next, page));
    return true;
  }
  return false;
}
