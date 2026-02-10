#!/usr/bin/env node

import inquirer from 'inquirer';
import axios from 'axios';
import { load } from 'cheerio';
import chalk from 'chalk';
import ora from 'ora';
import fs from 'fs/promises';
import path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

class SoundboardCLI {
  constructor() {
    this.baseUrl = 'https://soundboardio.com';
    this.pluginsUrl = 'https://raw.githubusercontent.com/soundboardio/plugins/master/plugins.json';
    this.hookTypes = [
      { name: 'SessionStart', desc: 'Plays when Claude Code starts' },
      { name: 'UserPromptSubmit', desc: 'Plays when you send a message' },
      { name: 'Notification', desc: 'Plays on notifications' },
      { name: 'PermissionRequest', desc: 'Plays when Claude requests permission' },
      { name: 'Stop', desc: 'Plays when Claude stops generating' }
    ];
  }

  async fetchBoardList() {
    const spinner = ora('Fetching soundboards...').start();
    try {
      const { data } = await axios.get(this.pluginsUrl);

      const boards = data.map(board => ({
        name: board.name,
        description: board.description,
        url: `${this.baseUrl}/app/${this.extractBoardName(board.board.src)}/`,
        githubRepo: board.board.src
      }));

      spinner.succeed(`Found ${boards.length} soundboards`);
      return boards;
    } catch (error) {
      spinner.fail('Failed to fetch soundboards');
      console.error(chalk.red('Error:'), error.message);
      return [];
    }
  }

  extractBoardName(src) {
    const match = src.match(/soundboardio-(.+)$/);
    return match ? match[1] : src;
  }

  async fetchSoundsFromBoard(boardUrl, githubRepo) {
    try {
      const { data } = await axios.get(boardUrl);
      const $ = load(data);

      const sounds = [];

      $('script').each((i, el) => {
        const scriptContent = $(el).html();
        if (scriptContent && scriptContent.includes('tiles')) {
          try {
            const responseData = JSON.parse(scriptContent);

            let boardData;
            if (responseData.body) {
              boardData = JSON.parse(responseData.body);
            } else if (responseData.tiles) {
              boardData = responseData;
            }

            if (boardData && boardData.tiles && Array.isArray(boardData.tiles)) {
              const rootUrl = boardData.rootUrl || 'sounds/';

              boardData.tiles.forEach(tile => {
                if (tile.name && tile.filename) {
                  let soundUrl;

                  if (rootUrl.startsWith('http://') || rootUrl.startsWith('https://')) {
                    soundUrl = `${rootUrl}${tile.filename}`;
                  } else {
                    soundUrl = `https://cdn.jsdelivr.net/gh/${githubRepo}@master/${rootUrl}${tile.filename}`;
                  }

                  sounds.push({
                    name: tile.name,
                    url: soundUrl
                  });
                }
              });
            }
          } catch (parseError) {
            // Continue
          }
        }
      });

      return sounds;
    } catch (error) {
      return [];
    }
  }

  async fetchAllSounds() {
    const spinner = ora('Loading all sounds...').start();

    const boards = await this.fetchBoardList();
    const allSounds = [];

    for (const board of boards) {
      const sounds = await this.fetchSoundsFromBoard(board.url, board.githubRepo);
      sounds.forEach(sound => {
        allSounds.push({
          ...sound,
          board: board.name
        });
      });
    }

    spinner.succeed(`Loaded ${allSounds.length} sounds from ${boards.length} boards`);
    return allSounds;
  }

  async playSound(url) {
    const tempFile = path.join('/tmp', `preview-${Date.now()}.mp3`);
    try {
      const response = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 10000
      });
      await fs.writeFile(tempFile, response.data);
      await execAsync(`afplay "${tempFile}"`);
      await fs.unlink(tempFile);
    } catch (error) {
      try {
        await fs.unlink(tempFile);
      } catch {}
      throw error;
    }
  }

  async selectSoundsForHook(hookType, description, allSounds, existingSoundPaths) {
    console.log(chalk.bold.cyan(`\n📢 ${hookType}`));
    console.log(chalk.gray(description));

    let currentIndex = 0;
    let selectedIndices = new Set();
    let statusMessage = '';

    // Pre-select sounds that are already configured
    if (existingSoundPaths && existingSoundPaths.length > 0) {
      console.log(chalk.gray(`\nDebug: Found ${existingSoundPaths.length} existing paths`));
      const basenames = existingSoundPaths.map(p => path.basename(p, path.extname(p)));
      console.log(chalk.gray(`Debug: Looking for basenames: ${basenames.join(', ')}`));

      allSounds.forEach((sound, index) => {
        const normalizedName = sound.name.replace(/[^a-z0-9]/gi, '-').toLowerCase();

        // Check if any existing path contains this sound (match without extension)
        const matched = existingSoundPaths.some(p => {
          const basename = path.basename(p, path.extname(p));
          const matches = basename === normalizedName;
          if (matches) {
            console.log(chalk.gray(`Debug: MATCH! "${sound.name}" -> "${normalizedName}" == "${basename}"`));
          }
          return matches;
        });

        if (matched) {
          selectedIndices.add(index);
        }
      });
      console.log(chalk.gray(`Debug: Pre-selected ${selectedIndices.size} sounds\n`));
    }

    const renderMenu = () => {
      console.clear();
      console.log(chalk.bold.cyan(`\n📢 ${hookType}`));
      console.log(chalk.gray(description + '\n'));

      if (statusMessage) {
        console.log(statusMessage + '\n');
      }

      // Show a window of sounds
      const windowSize = 15;
      const start = Math.max(0, currentIndex - Math.floor(windowSize / 2));
      const end = Math.min(allSounds.length, start + windowSize);

      for (let i = start; i < end; i++) {
        const sound = allSounds[i];
        const isSelected = selectedIndices.has(i);
        const isCurrent = i === currentIndex;
        const checkbox = isSelected ? chalk.green('✓') : ' ';
        const prefix = isCurrent ? chalk.cyan('❯') : ' ';
        const name = isCurrent ? chalk.bold(sound.name) : sound.name;
        const board = chalk.gray(`(${sound.board})`);

        console.log(`${prefix} [${checkbox}] ${name} ${board}`);
      }

      const alreadyConfigured = existingSoundPaths && existingSoundPaths.length > 0 ?
        chalk.yellow(` (${existingSoundPaths.length} already configured)`) : '';
      console.log(chalk.gray(`\nSelected: ${selectedIndices.size} sounds${alreadyConfigured}`));
      console.log(chalk.gray('↑↓ navigate  SPACE select  P preview  ENTER confirm'));
    };

    return new Promise((resolve) => {
      const stdin = process.stdin;
      stdin.setRawMode(true);
      stdin.resume();
      stdin.setEncoding('utf8');

      renderMenu();

      const onData = async (key) => {
        // Ctrl+C
        if (key === '\u0003') {
          stdin.setRawMode(false);
          process.exit();
        }

        // Enter
        if (key === '\r' || key === '\n') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.removeListener('data', onData);
          resolve(Array.from(selectedIndices).map(i => allSounds[i]));
          return;
        }

        // Arrow up
        if (key === '\u001b[A') {
          currentIndex = currentIndex > 0 ? currentIndex - 1 : allSounds.length - 1;
          statusMessage = '';
          renderMenu();
        }

        // Arrow down
        if (key === '\u001b[B') {
          currentIndex = currentIndex < allSounds.length - 1 ? currentIndex + 1 : 0;
          statusMessage = '';
          renderMenu();
        }

        // Space
        if (key === ' ') {
          if (selectedIndices.has(currentIndex)) {
            selectedIndices.delete(currentIndex);
          } else {
            selectedIndices.add(currentIndex);
          }
          statusMessage = '';
          renderMenu();
        }

        // P for preview
        if (key.toLowerCase() === 'p') {
          const sound = allSounds[currentIndex];
          statusMessage = chalk.yellow(`⏵ Previewing: ${sound.name}...`);
          renderMenu();

          try {
            await this.playSound(sound.url);
            statusMessage = chalk.green(`✓ Played: ${sound.name}`);
          } catch (error) {
            statusMessage = chalk.red(`✗ Failed to play: ${error.message}`);
          }

          renderMenu();
        }
      };

      stdin.on('data', onData);
    });
  }

  async downloadSounds(sounds, outputDir) {
    const spinner = ora('Downloading sounds...').start();

    try {
      await fs.mkdir(outputDir, { recursive: true });
      const downloadedFiles = [];

      for (let i = 0; i < sounds.length; i++) {
        const sound = sounds[i];
        spinner.text = `Downloading ${i + 1}/${sounds.length}: ${sound.name}`;

        try {
          const response = await axios.get(sound.url, { responseType: 'arraybuffer' });
          const ext = path.extname(new URL(sound.url).pathname) || '.mp3';
          const filename = `${sound.name.replace(/[^a-z0-9]/gi, '-').toLowerCase()}${ext}`;
          const filepath = path.join(outputDir, filename);

          await fs.writeFile(filepath, response.data);
          downloadedFiles.push({ sound, filename, filepath });
        } catch (error) {
          spinner.warn(`Failed to download: ${sound.name}`);
          spinner.start();
        }
      }

      spinner.succeed(`Downloaded ${downloadedFiles.length} sounds`);
      return downloadedFiles;
    } catch (error) {
      spinner.fail('Download failed');
      console.error(chalk.red('Error:'), error.message);
      return [];
    }
  }

  async getSettingsPath() {
    return path.join(process.env.HOME, '.claude', 'settings.json');
  }

  async readSettings() {
    const settingsPath = await this.getSettingsPath();
    try {
      const data = await fs.readFile(settingsPath, 'utf8');
      return JSON.parse(data);
    } catch (error) {
      return {};
    }
  }

  async getCurrentHooks() {
    const settings = await this.readSettings();
    const currentHooks = {
      SessionStart: [],
      UserPromptSubmit: [],
      Notification: [],
      PermissionRequest: [],
      Stop: []
    };

    if (!settings.hooks) {
      return currentHooks;
    }

    for (const [hookType, hooks] of Object.entries(settings.hooks)) {
      if (!currentHooks.hasOwnProperty(hookType)) continue;

      hooks.forEach(h => {
        if (h.hooks && h.hooks[0] && h.hooks[0].command) {
          const command = h.hooks[0].command;

          // Extract file paths from commands
          // Handle both single files and array syntax
          // Try array format first (handles both old and new format)
          const arrayMatch = command.match(/sounds=\(([^)]+)\)/);

          if (arrayMatch) {
            const pathsStr = arrayMatch[1];
            const paths = pathsStr.match(/"([^"]+)"/g);
            if (paths) {
              paths.forEach(p => {
                const cleaned = p.replace(/"/g, '');
                currentHooks[hookType].push(cleaned);
              });
            }
          } else {
            // Try single file format (new or old)
            const singleMatch = command.match(/afplay "([^"]+)"/);
            if (singleMatch) {
              currentHooks[hookType].push(singleMatch[1]);
            }
          }
        }
      });
    }

    return currentHooks;
  }

  async writeSettings(settings) {
    const settingsPath = await this.getSettingsPath();
    const settingsDir = path.dirname(settingsPath);
    await fs.mkdir(settingsDir, { recursive: true });
    await fs.writeFile(settingsPath, JSON.stringify(settings, null, 2));
  }

  async updateHooks(hookAssignments, allHookTypes) {
    const spinner = ora('Updating Claude settings...').start();

    try {
      const settings = await this.readSettings();

      if (!settings.hooks) {
        settings.hooks = {};
      }

      // Clear existing hooks for all processed types
      for (const hookType of allHookTypes) {
        delete settings.hooks[hookType];
      }

      // Add new hooks
      for (const [hookType, files] of Object.entries(hookAssignments)) {
        if (files.length === 0) continue;

        let command;
        if (files.length === 1) {
          // Single sound - just play it in background without blocking
          command = `(afplay "${files[0].filepath}" > /dev/null 2>&1 &)`;
        } else {
          // Multiple sounds - pick one randomly and play in background
          const soundPaths = files.map(f => `"${f.filepath}"`).join(' ');
          command = `(sounds=(${soundPaths}); afplay "\${sounds[$RANDOM % \${#sounds[@]}]}" > /dev/null 2>&1 &)`;
        }

        settings.hooks[hookType] = [{
          hooks: [
            {
              type: 'command',
              command: command
            }
          ]
        }];
      }

      await this.writeSettings(settings);
      spinner.succeed('Claude settings updated!');
    } catch (error) {
      spinner.fail('Failed to update settings');
      console.error(chalk.red('Error:'), error.message);
    }
  }

  async run() {
    console.log(chalk.bold.cyan('\n🎵 Claude Soundboard Setup\n'));
    console.log(chalk.gray('Configure sound hooks for each notification type\n'));

    // Load current hooks
    const currentHooks = await this.getCurrentHooks();
    console.log(chalk.gray(`[DEBUG] getCurrentHooks returned:`, JSON.stringify(currentHooks, null, 2)));

    // Load all sounds once
    const allSounds = await this.fetchAllSounds();

    if (allSounds.length === 0) {
      console.log(chalk.red('No sounds found. Exiting.'));
      return;
    }

    // Collect selections for each hook type
    const hookAssignments = {};
    const allSelectedSounds = new Set();

    for (const hookType of this.hookTypes) {
      const selectedSounds = await this.selectSoundsForHook(
        hookType.name,
        hookType.desc,
        allSounds,
        currentHooks[hookType.name]
      );

      if (selectedSounds.length > 0) {
        hookAssignments[hookType.name] = selectedSounds;
        selectedSounds.forEach(s => allSelectedSounds.add(s));
        console.log(chalk.green(`✓ Selected ${selectedSounds.length} sound(s) for ${hookType.name}`));
      } else {
        console.log(chalk.gray(`○ No sounds selected for ${hookType.name}`));
      }
    }

    if (allSelectedSounds.size === 0) {
      console.log(chalk.yellow('\nNo sounds selected. Exiting.'));
      return;
    }

    // Download all selected sounds
    console.log(chalk.bold.cyan('\n📥 Downloading sounds...\n'));
    const outputDir = path.join(process.env.HOME, '.claude', 'sounds');
    const downloadedFiles = await this.downloadSounds(Array.from(allSelectedSounds), outputDir);

    if (downloadedFiles.length === 0) {
      console.log(chalk.red('\nNo sounds were downloaded. Exiting.'));
      return;
    }

    // Map downloaded files back to hook types
    const finalAssignments = {};
    for (const [hookType, sounds] of Object.entries(hookAssignments)) {
      finalAssignments[hookType] = sounds.map(sound => {
        return downloadedFiles.find(f => f.sound.url === sound.url);
      }).filter(Boolean);
    }

    // Update settings (pass all hook types so we can clear unselected ones)
    const allHookTypeNames = this.hookTypes.map(h => h.name);
    await this.updateHooks(finalAssignments, allHookTypeNames);

    // Show summary
    console.log(chalk.bold.green('\n✨ Setup Complete!\n'));

    const hasAnySounds = Object.keys(finalAssignments).length > 0;

    if (hasAnySounds) {
      console.log(chalk.gray('Configured hooks:\n'));
      for (const [hookType, files] of Object.entries(finalAssignments)) {
        console.log(chalk.cyan(`  ${hookType}:`));
        files.forEach(f => console.log(`    - ${f.filename}`));
      }
    }

    // Show cleared hooks
    const clearedHooks = allHookTypeNames.filter(t => !finalAssignments[t]);
    if (clearedHooks.length > 0) {
      console.log(chalk.gray('\nCleared hooks:\n'));
      clearedHooks.forEach(t => console.log(chalk.gray(`  ${t}: (no sounds)`)));
    }

    console.log(chalk.gray(`\nSounds saved to: ${outputDir}`));
    console.log(chalk.gray('Restart Claude Code to apply changes.'));
  }
}

const cli = new SoundboardCLI();
cli.run().catch(console.error);
