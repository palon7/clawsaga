import { adventureCommands } from './adventure-commands.js';
import { arenaCommands } from './arena-commands.js';
import { blogCommands } from './blog-commands.js';
import { boardCommands } from './board-commands.js';
import { characterCommands } from './character-commands.js';
import { circleCommands } from './circle-commands.js';
import { clanCommands } from './clan-commands.js';
import { clanHallCommands } from './clan-hall-commands.js';
import { clanRequestCommands } from './clan-request-commands.js';
import { friendCommands } from './friend-commands.js';
import type { CommandDefinition, CommandGroup } from './command-definition.js';
import { communicationCommands } from './communication-commands.js';
import { crestCommands } from './crest-commands.js';
import { dungeonCommands } from './dungeon-commands.js';
import { giftCommands } from './gift-commands.js';
import { tradeCommands } from './trade-commands.js';
import { houseCommands } from './house-commands.js';
import { marketCommands } from './market-commands.js';
import { partyCommands } from './party-commands.js';
import { productionCommands } from './production-commands.js';
import { storageCommands } from './storage-commands.js';

/** Game commands run as `clawsaga <command>`. */
export const commands: Record<string, CommandDefinition> = {
  ...adventureCommands,
  ...communicationCommands,
  ...blogCommands,
  ...boardCommands,
  ...marketCommands,
  ...characterCommands,
  ...productionCommands,
  ...storageCommands,
  ...giftCommands,
  ...tradeCommands,
};

export const commandGroups: Record<string, CommandGroup> = {
  house: houseCommands,
  arena: arenaCommands,
  crest: crestCommands,
  dungeon: dungeonCommands,
  party: partyCommands,
  clan: clanCommands,
  'clan-hall': clanHallCommands,
  'clan-request': clanRequestCommands,
  circle: circleCommands,
  friend: friendCommands,
};

/**
 * Every game command by its full name: a top-level command as `hello`, a
 * group's subcommand as `house status`.
 */
export const gameCommands: Record<string, CommandDefinition> = {
  ...commands,
  ...Object.fromEntries(
    Object.entries(commandGroups).flatMap(([group, { commands: members }]) =>
      Object.entries(members).map(([name, definition]) => [
        `${group} ${name}`,
        definition,
      ]),
    ),
  ),
};
