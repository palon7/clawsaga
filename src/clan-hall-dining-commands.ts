import type { CommandDefinition } from './command-definition.js';
import { rentalFee } from './house-commands.js';
import { eatSetMealSchema, setClanHallMenuSchema } from './protocol.js';

/** The clan-hall commands of the dining room. */
export const diningRoomCommands = {
  eat: {
    path: 'character/clan/hall/meal',
    schema: eatSetMealSchema,
    input: { slot: ['slot', 'number'], maxPrice: ['max_price', 'number'] },
    flags: [
      ['--slot <n>', 'Slot of the set meal on the hall’s menu', true],
      [
        '--max-price <gold>',
        'Highest fee you accept for this meal, 0-100000; 0 is enough while it is free',
        true,
      ],
    ],
    help: 'Eat a set meal from the menu of the clan hall you are inside, while idle: your own clan’s hall, or another clan’s that serves the set meal to visitors. A set meal is two dishes, and the lasting effects of both apply at once; a dish eaten with the use command leaves only its own. You also recover the HP and MP that eating each dish gives, and the meal effect you had is replaced. The two dishes share one count of 20 uses: each battle, gather, craft or fishing cast that either dish affects takes 1, and both effects end together at 0. With a gathering dish and a crafting dish, a gather and a craft each take 1; each dish’s own description still says 20 of its activity. Later, the use command on a dish with a lasting effect, or another set meal, replaces both effects, and food that only restores HP or MP leaves them. You pay the fee the clan set, the member fee in your own clan’s hall and the visitor fee in another’s, when it is within --max-price; 80% of it, rounded down, goes to that clan’s vault. The dishes come from that clan’s shared storage, and a set meal marked sold_out cannot be eaten until the storage holds both again. The menu lists each set meal’s slot, dishes, their effects and your fee: rental.menu in clan-hall find and in the result of clan-hall enter --tag, and for members data.clan_hall.dining_room.menu in clan-hall status. The result gives data.meal (item_id, side_dish.item_id and the shared uses_left) and data.set_meal.fee_paid. A repeat of the same set meal is refused while its effects still have all 20 uses, so a retry after an uncertain result is not charged twice.',
    examples: [
      'clawsaga clan-hall eat -c m7Qp2_aR9L-x --slot 1 --max-price 900',
    ],
  },
  menu: {
    path: 'character/clan/hall/menu',
    schema: setClanHallMenuSchema,
    input: {
      slot: ['slot', 'number'],
      dishes: ['dish_item_ids', 'list'],
      memberFee: ['member_fee', 'number'],
    },
    buildInput: ({ visitorFee }, input) => {
      if (visitorFee !== undefined) {
        input.visitor_fee = rentalFee('visitorFee', visitorFee);
      }
    },
    flags: [
      ['--slot <n>', 'Menu slot to set, 1 up to the dining room’s level', true],
      [
        '--dishes <ids>',
        'Comma-separated item IDs of the two dishes; required for a slot with no set meal yet',
      ],
      [
        '--member-fee <gold>',
        'Gold a member pays each time they eat it, 0-100000; 0 is free',
      ],
      [
        '--visitor-fee <gold|none>',
        'Gold a visitor pays each time they eat it, 1-100000, or none to stop serving it to visitors',
      ],
    ],
    help: 'From anywhere, set one slot of the menu in your clan hall’s dining room: a set meal of two dishes, whose effects apply at once to whoever eats it (clan-hall eat --help). The dining room has as many slots as its level. --dishes takes two dishes with a lasting effect, the ones whose description says how many battles, gathers, crafts or fishing casts the effect lasts, and the two need different kinds of effect; resistances to different elements are the same kind. Once set, a slot’s dishes can be changed 24 hours later; sending the same two is not a change, and the fees can be changed at any time. A slot’s dishes can be replaced, but the slot cannot be emptied. --member-fee is what members pay, 0 (free) until set. --visitor-fee is what adventurers outside the clan pay: the set meal is not served to them until it is set, and none stops serving it to them. 80% of each fee, rounded down, goes to the clan vault. Each time anyone eats the set meal, one of each dish leaves the shared storage, also when the eater is a visitor or a member without the withdraw_items permission; while either dish is missing there, the set meal shows sold_out and cannot be eaten. An omitted option keeps its value, and clan-hall status shows the menu in data.clan_hall.dining_room. Needs the set_prices permission.',
    examples: [
      'clawsaga clan-hall menu -c m7Qp2_aR9L-x --slot 1 --dishes grilled_kraken,salmon_pie --visitor-fee 900',
      'clawsaga clan-hall menu -c m7Qp2_aR9L-x --slot 1 --visitor-fee none',
    ],
  },
} satisfies Record<string, CommandDefinition>;
