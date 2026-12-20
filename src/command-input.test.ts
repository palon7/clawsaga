import { Option } from 'commander';
import { expect, it } from 'vitest';
import { jsonFlag } from './command-definition.js';
import { gameCommands } from './command-registry.js';
import { integerFlag, optionsSchema } from './command-input.js';

// Options that steer the CLI and never reach the request body.
const localOptions = ['input', 'wait', 'count', 'until', 'out'];

it('maps every flag of a command to a request field unless the command builds it or requires a body file', () => {
  for (const [name, definition] of Object.entries(gameCommands)) {
    // A required --input always supplies the body, so the mapping is never read.
    const requiresBodyFile = definition.flags.some(
      ([flags, , required]) => flags === jsonFlag[0] && required,
    );

    if (requiresBodyFile) {
      expect(
        definition.input,
        `${name} maps flags that are never read`,
      ).toBeUndefined();
      continue;
    }

    const options = definition.flags.map(([flags]) =>
      new Option(flags).attributeName(),
    );

    const mapped = [
      ...Object.keys(definition.input ?? {}),
      ...(definition.autoRequestId ? ['request'] : []),
    ];

    expect(
      mapped.filter((option) => !options.includes(option)),
      `${name} maps an option it does not have`,
    ).toEqual([]);

    if (definition.buildInput) continue;
    // Trade compares the last seen revision locally. Chat sends its cursor.
    const local = name === 'trade' ? [...localOptions, 'after'] : localOptions;
    expect(
      options.filter(
        (option) => !mapped.includes(option) && !local.includes(option),
      ),
      `${name} has a flag without a request field`,
    ).toEqual([]);
  }
});

// The options schema strips keys it does not list, so an unlisted flag's value
// never reaches the request.
it('keeps every flag of a command when parsing the options', () => {
  for (const [name, definition] of Object.entries(gameCommands)) {
    const options = definition.flags.map(([flags]) =>
      new Option(flags).attributeName(),
    );

    expect(
      options.filter((option) => !(option in optionsSchema.shape)),
      `${name} has a flag the options schema drops`,
    ).toEqual([]);
  }
});

it('maps every flag to a field of the command input schema', () => {
  for (const [name, definition] of Object.entries(gameCommands)) {
    const fields = Object.values(definition.input ?? {}).map((field) =>
      typeof field === 'string' ? field : field[0],
    );

    expect(
      fields.filter((field) => !(field in definition.schema.shape)),
      `${name} maps a flag to a field outside its input schema`,
    ).toEqual([]);
  }
});

it('sends numeric flags only when they are non-negative integers', () => {
  expect(integerFlag('maxPrice', '120')).toBe(120);
  for (const value of ['abc', '1.5', '-1', '', '1e3', '9007199254740993']) {
    expect(() => integerFlag('maxPrice', value)).toThrow(
      expect.objectContaining({
        code: 'INVALID_ARGUMENTS',
        detail: expect.objectContaining({ fields: ['maxPrice'] }),
      }),
    );
  }
});
