# Quick Start Guide 🚀

## Test it locally first

```bash
cd /Users/lukasbrezina/work/moje/claude-soundboard-cli

# Make sure you're using the right Node version
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
nvm use stable

# Run the CLI
node index.js
```

## Example: Using a specific soundboard

When prompted, you can enter URLs like:
- `https://www.soundboardio.com/the-office-soundboard/`
- `https://www.soundboardio.com/friday-soundboard/`
- Any other soundboardio.com board URL

## Controls

1. **Navigate**: Use arrow keys ↑/↓
2. **Preview**: Press `p` to hear the sound
3. **Select**: Press `space` to toggle selection
4. **Confirm**: Press `enter` to download selected sounds

## After downloading

Your sounds will be saved to `~/.claude/sounds/` by default.

Add them to your Claude hooks (`~/.claude/settings.json`):

```json
{
  "hooks": {
    "SessionStart": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "afplay ~/.claude/sounds/your-sound-name.mp3"
          }
        ]
      }
    ]
  }
}
```

## Publishing to GitHub

```bash
# Initialize and commit
git init
git add .
git commit -m "Initial commit"

# Create repo on GitHub, then:
git remote add origin git@github.com:YOUR_USERNAME/claude-soundboard-cli.git
git branch -M main
git push -u origin main
```

Then run from anywhere:
```bash
npx github:YOUR_USERNAME/claude-soundboard-cli
```
