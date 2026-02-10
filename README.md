# Claude Soundboard CLI 🎵

Simple terminal UI to configure sound hooks for Claude Code using sounds from [soundboardio.com](https://soundboardio.com/).

## Quick Start

```bash
npm install
node index.js
```

## How It Works

Super simple - just 4 steps, one for each notification type:

1. **Step 1: SessionStart** - Select sounds that play when Claude starts
2. **Step 2: UserPromptSubmit** - Select sounds when you send a message
3. **Step 3: Notification** - Select sounds for notifications
4. **Step 4: Stop** - Select sounds when Claude stops

For each step:
- Use `↑↓` to navigate
- `Space` to select multiple sounds
- `Enter` to confirm and move to next step

That's it! The CLI will:
- Download all selected sounds to `~/.claude/sounds/`
- Auto-configure `~/.claude/settings.json`
- Show you a summary of what was configured

## Features

- ✅ All sounds from all boards shown in one list
- ✅ Select multiple sounds per notification type
- ✅ **Shows existing configured sounds as pre-selected**
- ✅ Deselect to remove sounds from hooks
- ✅ Auto-downloads and configures everything
- ✅ No complicated menus or multiple steps per hook
- ✅ **Export/Import configurations via GitHub Gist**
- ✅ Share your soundboard setup with others

## Export/Import Configurations

Share your soundboard configurations with others using GitHub Gists!

### Prerequisites

Install and authenticate with GitHub CLI:
```bash
brew install gh
gh auth login
```

### Export to Gist

1. Run the CLI and select **"Export config to GitHub Gist"**
2. Choose whether to create a public or private gist
3. Get a shareable Gist URL

### Import from Gist

1. Run the CLI and select **"Import config from GitHub Gist"**
2. Enter the Gist URL or ID
3. Preview the configuration before importing
4. Confirm to apply the configuration

**Note**: Only hook configurations are exported/imported, not the actual sound files. After importing, you may need to run the configure step to download the sound files.

## File Locations

- **Sounds**: `~/.claude/sounds/`
- **Settings**: `~/.claude/settings.json` *(automatically updated)*

## Example Configuration

The CLI automatically creates this in your `~/.claude/settings.json`:

```json
{
  "hooks": {
    "SessionStart": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "afplay /Users/username/.claude/sounds/zasrane-zamrdane.mp3"
          }
        ]
      }
    ],
    "UserPromptSubmit": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "afplay /Users/username/.claude/sounds/kurva.mp3"
          }
        ]
      }
    ]
  }
}
```

## Setup & Publishing to GitHub

### 1. Initialize Git Repository

```bash
cd claude-soundboard-cli
git init
git add .
git commit -m "Initial commit: Claude soundboard CLI"
```

### 2. Create GitHub Repository

1. Go to https://github.com/new
2. Name it `claude-soundboard-cli`
3. Don't initialize with README (we already have one)
4. Create repository

### 3. Push to GitHub

```bash
git remote add origin git@github.com:<your-username>/claude-soundboard-cli.git
git branch -M main
git push -u origin main
```

### 4. Run with npx

Once pushed, anyone can run:

```bash
npx github:<your-username>/claude-soundboard-cli
```

## Troubleshooting

### Site structure changed?

If the CLI can't find sounds automatically, you can:
1. Use the "Enter URL directly" option
2. Inspect the soundboard page to find audio URLs
3. Update the scraping selectors in `index.js`

### Preview not working?

The preview feature uses `afplay` (macOS only). On Linux, you may need to install and use `mpg123` or `ffplay`.

## License

MIT
