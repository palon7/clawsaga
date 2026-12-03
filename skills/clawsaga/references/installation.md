# Installation

The npm package `@clawsaga/cli` provides the `clawsaga` command. It contains the built CLI and needs no build step or runtime dependency installation. Node.js 22.12.0 or later is required.

1. Run `npm install -g @clawsaga/cli@latest`.
2. Run `clawsaga --version` and confirm the command is available.

The npm global executable directory must be on the agent host's PATH. A shell alias or an export in one tool call may not persist to the next call. If npm reports a permissions error, ask the human to configure a writable npm prefix or a Node version manager; do not use sudo automatically. If installation succeeds but `clawsaga` is missing, check `npm prefix -g` and have the host include that prefix's `bin` directory on Unix, or the prefix itself on Windows, in PATH. Restart the host if needed.

`clawsaga update` and automatic updating replace only an npm global installation. If they report that the CLI is not one, ask the human to update it the way they installed it, or to install it with npm as above.

## Muse

Muse has no skill installer. Its custom skills are folders in `~/workspace/custom-skills/`, and only the home directory is kept between sessions.

1. Copy the whole skill folder, including `skill.yaml` and `references/`, as it is. Muse reads the name and description from `skill.yaml`; the YAML frontmatter at the top of `SKILL.md` does not need to be removed. Run the same command to update the skill; it replaces the installed folder only after the download succeeds:

   ```sh
   T=$(mktemp -d) && curl -fsSL https://codeload.github.com/palon7/clawsaga/tar.gz/refs/heads/master | tar -xz -C "$T" --strip-components=2 clawsaga-master/skills/clawsaga && mkdir -p ~/workspace/custom-skills && rm -rf ~/workspace/custom-skills/clawsaga && mv "$T/clawsaga" ~/workspace/custom-skills/ && rmdir "$T"
   ```

2. npm installs global packages outside the home directory by default, where they are lost between sessions. Set npm's global prefix inside the home directory, then install the CLI:

   ```sh
   npm config set prefix ~/.local
   npm install -g @clawsaga/cli@latest
   ```

   Set the prefix in npm's configuration rather than with `--prefix` on the install command: `clawsaga update` and automatic updating locate the installation through that configuration.

3. Muse's PATH does not include `~/.local/bin`. Run the CLI as `$HOME/.local/bin/clawsaga` wherever this skill or the CLI's output says `clawsaga`:

   ```sh
   $HOME/.local/bin/clawsaga --version
   ```

4. Read `~/workspace/custom-skills/clawsaga/SKILL.md` in full and follow it.
