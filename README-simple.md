# Simple GitHub Merge Conflict Bot

A straightforward GitHub bot that automatically resolves merge conflicts using Anthropic AI.

## Features

- 🤖 **Automatic Conflict Resolution**: Detects and resolves merge conflicts using AI
- 🎯 **Simple Setup**: Just one JavaScript file, minimal dependencies
- 💬 **Manual Triggers**: Comment `/resolve-conflicts` or `/fix-conflicts` on any PR
- ⚡ **Fast**: Lightweight and responsive

## Quick Setup

### 1. Install Dependencies

```bash
# Use the simple package.json
cp simple-package.json package.json
npm install
```

### 2. Configure Environment

```bash
# Copy the simple environment file
cp simple.env .env

# Edit .env with your credentials:
# - GITHUB_APP_ID: Your GitHub App ID
# - ANTHROPIC_API_KEY: Your Anthropic API key
# - GITHUB_WEBHOOK_SECRET: Your webhook secret
```

### 3. Add Your Private Key

Download your GitHub App private key and save it as `private-key.pem` in the project root.

### 4. Run the Bot

```bash
# Start the bot
npm start

# For development with ngrok
npm run dev
```

### 5. Set Up GitHub App

1. **Create GitHub App**: https://github.com/settings/apps/new
2. **Configure Permissions**:
   - Contents: Read & Write
   - Pull requests: Read & Write
   - Issues: Write
3. **Set Webhook URL**: `https://your-domain.com/webhook`
4. **Subscribe to Events**:
   - Pull requests
   - Issue comments

## How It Works

1. **Detects Conflicts**: Monitors PRs for merge conflicts
2. **AI Analysis**: Uses Anthropic Claude to understand conflicting code
3. **Smart Resolution**: Intelligently merges both sets of changes
4. **Auto-Commit**: Commits resolved code back to the PR branch
5. **PR Comment**: Notifies about successful resolution

## Usage

### Automatic
The bot automatically detects and resolves conflicts when:
- A PR is opened with conflicts
- New commits are pushed that create conflicts
- A PR is reopened with conflicts

### Manual
Comment on any PR:
- `/resolve-conflicts` - Triggers conflict resolution
- `/fix-conflicts` - Alternative trigger command

## Example

When the bot resolves conflicts, it will:

1. ✅ Detect conflict markers in files (`<<<<<<<`, `=======`, `>>>>>>>`)
2. 🤖 Send conflicting code to Anthropic for intelligent resolution
3. 📝 Apply the AI-generated resolution
4. 💾 Commit the resolved code with a clear message
5. 💬 Comment on the PR with details

## Local Testing

```bash
# Terminal 1: Start the bot
npm start

# Terminal 2: Expose with ngrok
ngrok http 3000

# Update your GitHub App webhook URL to:
# https://YOUR_NGROK_URL.ngrok.app/webhook
```

## Deployment

### Heroku
```bash
heroku create your-bot-name
heroku config:set GITHUB_APP_ID=xxx
heroku config:set ANTHROPIC_API_KEY=xxx
heroku config:set GITHUB_WEBHOOK_SECRET=xxx
git push heroku main
```

### Docker
```bash
docker build -t conflict-bot .
docker run -p 3000:3000 --env-file .env conflict-bot
```

## Configuration

| Environment Variable | Description |
|---------------------|-------------|
| `GITHUB_APP_ID` | Your GitHub App ID |
| `GITHUB_PRIVATE_KEY_PATH` | Path to private key file |
| `GITHUB_WEBHOOK_SECRET` | Webhook secret for security |
| `ANTHROPIC_API_KEY` | Your Anthropic API key |
| `PORT` | Server port (default: 3000) |

## Troubleshooting

**Bot not responding?**
- Check webhook deliveries in GitHub App settings
- Verify environment variables are set
- Check server logs

**Conflicts not resolving?**
- Ensure the bot has write permissions
- Check that files actually contain conflict markers
- Verify Anthropic API key is valid

**Permission errors?**
- Confirm GitHub App has Contents and Pull Requests permissions
- Make sure the app is installed on the repository

## API Limits

- **Anthropic**: Monitor usage in your dashboard
- **GitHub**: 5,000 requests/hour for GitHub Apps

## License

MIT License - feel free to modify and use for your projects!