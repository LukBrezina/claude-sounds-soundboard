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
    this.importedConfig = null; // Stores imported sound configuration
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

  async selectSoundsForHook(hookType, description, allSounds, existingSoundPaths, importedSoundNames) {
    console.log(chalk.bold.cyan(`\n📢 ${hookType}`));
    console.log(chalk.gray(description));

    let currentIndex = 0;
    let selectedIndices = new Set();
    let statusMessage = '';

    // Build list of sound names to pre-select (from existing config or imported config)
    const soundNamesToSelect = [];

    // Add existing configured sounds
    if (existingSoundPaths && existingSoundPaths.length > 0) {
      console.log(chalk.gray(`\nDebug: Found ${existingSoundPaths.length} existing paths`));
      const basenames = existingSoundPaths.map(p => path.basename(p, path.extname(p)));
      console.log(chalk.gray(`Debug: Looking for basenames: ${basenames.join(', ')}`));
      soundNamesToSelect.push(...basenames);
    }

    // Add imported sound names
    if (importedSoundNames && importedSoundNames.length > 0) {
      console.log(chalk.gray(`\nDebug: Found ${importedSoundNames.length} imported sounds`));
      console.log(chalk.gray(`Debug: Looking for: ${importedSoundNames.join(', ')}`));
      soundNamesToSelect.push(...importedSoundNames);
    }

    // Pre-select sounds based on the combined list
    if (soundNamesToSelect.length > 0) {
      allSounds.forEach((sound, index) => {
        const normalizedName = sound.name.replace(/[^a-z0-9]/gi, '-').toLowerCase();

        // Check if this sound matches any of the names to select
        const matched = soundNamesToSelect.some(name => {
          const matches = name === normalizedName;
          if (matches) {
            console.log(chalk.gray(`Debug: MATCH! "${sound.name}" -> "${normalizedName}" == "${name}"`));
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

  async exportToGist() {
    console.log(chalk.bold.cyan('\n📤 Export Configuration to GitHub Gist\n'));

    let spinner = ora('Checking GitHub CLI...').start();

    try {
      // Check if gh CLI is installed and authenticated
      try {
        await execAsync('gh --version');
        await execAsync('gh auth status');
      } catch (error) {
        spinner.fail('GitHub CLI not found or not authenticated');
        console.log(chalk.red('\nPlease install and authenticate with GitHub CLI:'));
        console.log(chalk.gray('  Install: brew install gh'));
        console.log(chalk.gray('  Login: gh auth login\n'));
        return;
      }

      spinner.text = 'Reading current configuration...';

      const settings = await this.readSettings();
      const currentHooks = await this.getCurrentHooks();

      if (!settings.hooks || Object.keys(settings.hooks).length === 0) {
        spinner.fail('No hooks configured to export');
        console.log(chalk.yellow('\nConfigure some soundboard hooks first before exporting.'));
        return;
      }

      spinner.succeed('Configuration loaded');

      // Extract just the sound names (not full paths) for each hook type
      const hookSounds = {};
      for (const [hookType, paths] of Object.entries(currentHooks)) {
        if (paths && paths.length > 0) {
          // Extract just the filename without extension
          hookSounds[hookType] = paths.map(p => {
            const filename = path.basename(p, path.extname(p));
            return filename;
          });
        }
      }

      // Prepare export data (only hook types and sound names, no user paths)
      const exportData = {
        version: '2.0.0',
        exportedAt: new Date().toISOString(),
        hookSounds: hookSounds
      };

      // Ask for visibility
      const { isPublic } = await inquirer.prompt([
        {
          type: 'confirm',
          name: 'isPublic',
          message: 'Create a public gist?',
          default: true
        }
      ]);

      // Write to temp file with the exact filename we want in the gist
      const tempDir = path.join('/tmp', `claude-soundboard-${Date.now()}`);
      await fs.mkdir(tempDir, { recursive: true });
      const tempFile = path.join(tempDir, 'claude-soundboard-config.json');
      await fs.writeFile(tempFile, JSON.stringify(exportData, null, 2));

      spinner = ora('Creating gist...').start();

      const visibility = isPublic ? '--public' : '';
      const { stdout } = await execAsync(
        `gh gist create "${tempFile}" --desc "Claude Code Soundboard Configuration" ${visibility}`
      );

      // Clean up temp file and directory
      await fs.unlink(tempFile);
      await fs.rmdir(tempDir);

      const gistUrl = stdout.trim();
      spinner.succeed('Gist created successfully!');

      console.log(chalk.bold.green('\n✨ Export Complete!\n'));
      console.log(chalk.cyan('Gist URL: ') + chalk.bold(gistUrl));
      console.log(chalk.gray('\nShare this URL to let others import your configuration.'));

    } catch (error) {
      spinner.fail('Export failed');
      console.error(chalk.red('Error:'), error.message);
    }
  }

  async importFromGist() {
    console.log(chalk.bold.cyan('\n📥 Import Configuration from GitHub Gist\n'));

    const { gistInput } = await inquirer.prompt([
      {
        type: 'input',
        name: 'gistInput',
        message: 'Enter Gist URL or ID:',
        validate: (input) => input.trim().length > 0 || 'Please enter a valid Gist URL or ID'
      }
    ]);

    // Extract Gist ID from URL or use as-is
    let gistId = gistInput.trim();
    const urlMatch = gistInput.match(/gist\.github\.com\/[^\/]+\/([a-f0-9]+)/);
    if (urlMatch) {
      gistId = urlMatch[1];
    }

    let spinner = ora('Checking GitHub CLI...').start();

    try {
      // Check if gh CLI is installed
      try {
        await execAsync('gh --version');
      } catch (error) {
        spinner.fail('GitHub CLI not found');
        console.log(chalk.red('\nPlease install GitHub CLI:'));
        console.log(chalk.gray('  Install: brew install gh\n'));
        return;
      }

      spinner.text = 'Fetching gist...';

      // Fetch gist content using gh CLI
      const { stdout } = await execAsync(`gh gist view ${gistId} --raw --filename "claude-soundboard-config.json"`);

      if (!stdout || stdout.trim().length === 0) {
        spinner.fail('Invalid gist - config file not found');
        console.log(chalk.red('\nThis gist does not contain "claude-soundboard-config.json".'));
        return;
      }

      const importData = JSON.parse(stdout);

      if (!importData.hookSounds || Object.keys(importData.hookSounds).length === 0) {
        spinner.fail('Invalid configuration format');
        console.log(chalk.red('\nExpected "hookSounds" field in the configuration.'));
        return;
      }

      const hookSounds = importData.hookSounds;

      const soundsDir = path.join(process.env.HOME, '.claude', 'sounds');

      // Collect all unique sound names from the config
      const allSoundNames = new Set();
      for (const sounds of Object.values(hookSounds)) {
        sounds.forEach(name => allSoundNames.add(name));
      }

      // Check which sound files are missing
      spinner.text = 'Checking for missing sound files...';
      const missingSounds = [];
      for (const soundName of allSoundNames) {
        const filePath = path.join(soundsDir, `${soundName}.mp3`);
        try {
          await fs.access(filePath);
        } catch {
          missingSounds.push(soundName);
        }
      }

      // Download missing sounds
      if (missingSounds.length > 0) {
        spinner.text = 'Loading available sounds...';
        const allSounds = await this.fetchAllSounds();

        if (allSounds.length === 0) {
          spinner.fail('Failed to load sounds from soundboard');
          return;
        }

        // Find and download missing sounds
        const soundsToDownload = [];
        for (const soundName of missingSounds) {
          const sound = allSounds.find(s => {
            const normalized = s.name.replace(/[^a-z0-9]/gi, '-').toLowerCase();
            return normalized === soundName;
          });

          if (sound) {
            soundsToDownload.push(sound);
          } else {
            console.log(chalk.yellow(`\n⚠️  Could not find sound: ${soundName}`));
          }
        }

        if (soundsToDownload.length > 0) {
          spinner.text = `Downloading ${soundsToDownload.length} missing sound(s)...`;
          await this.downloadSounds(soundsToDownload, soundsDir);
        }
      }

      spinner.text = 'Applying configuration...';

      const settings = await this.readSettings();
      if (!settings.hooks) {
        settings.hooks = {};
      }

      const allHookTypeNames = this.hookTypes.map(h => h.name);

      // Clear all existing hooks
      for (const hookType of allHookTypeNames) {
        delete settings.hooks[hookType];
      }

      // Create new hooks based on imported config
      for (const [hookType, soundNames] of Object.entries(hookSounds)) {
        if (!soundNames || soundNames.length === 0) continue;

        const filePaths = soundNames.map(name => path.join(soundsDir, `${name}.mp3`));

        let command;
        if (filePaths.length === 1) {
          command = `(afplay "${filePaths[0]}" > /dev/null 2>&1 &)`;
        } else {
          const pathsStr = filePaths.map(p => `"${p}"`).join(' ');
          command = `(sounds=(${pathsStr}); afplay "\${sounds[$RANDOM % \${#sounds[@]}]}" > /dev/null 2>&1 &)`;
        }

        settings.hooks[hookType] = [{
          hooks: [{
            type: 'command',
            command: command
          }]
        }];
      }

      await this.writeSettings(settings);

      spinner.succeed('Configuration imported!');

      console.log(chalk.bold.green('\n✨ Import Complete!\n'));
      console.log(chalk.gray('Restart Claude Code to apply changes.'));

    } catch (error) {
      spinner.fail('Import failed');
      console.error(chalk.red('Error:'), error.message);
    }
  }

  async showMainMenu() {
    console.log(chalk.bold.cyan('\n🎵 Claude Soundboard CLI\n'));

    const { action } = await inquirer.prompt([
      {
        type: 'list',
        name: 'action',
        message: 'What would you like to do?',
        choices: [
          { name: '🎨 Configure soundboard hooks', value: 'configure' },
          { name: '📤 Export config to GitHub Gist', value: 'export' },
          { name: '📥 Import config from GitHub Gist', value: 'import' },
          { name: '❌ Exit', value: 'exit' }
        ]
      }
    ]);

    return action;
  }

  async runConfigureMode() {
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
      // Get imported sound names for this hook type (if any)
      const importedSoundNames = this.importedConfig?.[hookType.name] || null;

      const selectedSounds = await this.selectSoundsForHook(
        hookType.name,
        hookType.desc,
        allSounds,
        currentHooks[hookType.name],
        importedSoundNames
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

    // Clear imported config after use
    this.importedConfig = null;
  }

  async run() {
    const action = await this.showMainMenu();

    if (action === 'exit') {
      console.log(chalk.gray('\nGoodbye! 👋\n'));
      return;
    }

    if (action === 'export') {
      await this.exportToGist();
      return;
    }

    if (action === 'import') {
      await this.importFromGist();
      return;
    }

    // Configure mode
    await this.runConfigureMode();
  }
}

const cli = new SoundboardCLI();
cli.run().catch(console.error);
