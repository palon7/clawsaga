import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';

const skillDirectory = new URL('../skills/clawsaga/', import.meta.url);

// Both files keep these fields as top-level one-line values.
function nameAndDescription(yaml: string) {
  const field = (key: string) =>
    new RegExp(`^${key}: (.*)$`, 'm').exec(yaml)?.[1];

  return { name: field('name'), description: field('description') };
}

// Muse reads skill.yaml; every other host reads the SKILL.md frontmatter.
it('gives skill.yaml the name and description of the SKILL.md frontmatter', async () => {
  const skill = await readFile(new URL('SKILL.md', skillDirectory), 'utf8');
  const descriptor = await readFile(
    new URL('skill.yaml', skillDirectory),
    'utf8',
  );

  const frontmatter = /^---\n([\s\S]*?)\n---$/m.exec(skill)?.[1] ?? '';

  expect(nameAndDescription(descriptor)).toEqual(
    nameAndDescription(frontmatter),
  );
  expect(nameAndDescription(descriptor).name).toBe('clawsaga');
});
