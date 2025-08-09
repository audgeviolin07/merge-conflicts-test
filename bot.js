const express = require('express');
const { Octokit } = require('@octokit/rest');
const { createAppAuth } = require('@octokit/auth-app');
const Anthropic = require('@anthropic-ai/sdk');
const crypto = require('crypto');
const fs = require('fs');
require('dotenv').config({ path: './simple.env' });

const app = express();
app.use(express.json());

// Initialize services
const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

// GitHub App authentication
function getOctokit(installationId) {
  return new Octokit({
    authStrategy: createAppAuth,
    auth: {
      appId: process.env.GITHUB_APP_ID,
      privateKey: fs.readFileSync(process.env.GITHUB_PRIVATE_KEY_PATH, 'utf8'),
      installationId,
    },
  });
}

// Verify webhook signature
function verifySignature(payload, signature) {
  const expectedSignature = crypto
    .createHmac('sha256', process.env.GITHUB_WEBHOOK_SECRET)
    .update(JSON.stringify(payload))
    .digest('hex');
  
  return crypto.timingSafeEqual(
    Buffer.from(signature.replace('sha256=', '')),
    Buffer.from(expectedSignature)
  );
}

// Detect conflicts in file content
function hasConflictMarkers(content) {
  return content.includes('<<<<<<<') && 
         content.includes('=======') && 
         content.includes('>>>>>>>');
}

// Extract conflict sections
function parseConflicts(content) {
  const lines = content.split('\n');
  const conflicts = [];
  let inConflict = false;
  let conflictStart = -1;
  let middleLine = -1;
  let ourChanges = [];
  let theirChanges = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.startsWith('<<<<<<<')) {
      inConflict = true;
      conflictStart = i;
      ourChanges = [];
      theirChanges = [];
    } else if (inConflict && line.startsWith('=======')) {
      middleLine = i;
    } else if (inConflict && line.startsWith('>>>>>>>')) {
      conflicts.push({
        startLine: conflictStart,
        endLine: i,
        ourChanges: ourChanges.join('\\n'),
        theirChanges: theirChanges.join('\\n'),
      });
      inConflict = false;
    } else if (inConflict) {
      if (middleLine === -1) {
        ourChanges.push(line);
      } else {
        theirChanges.push(line);
      }
    }
  }

  return conflicts;
}

// Resolve conflict using Anthropic
async function resolveConflict(conflict, context, fileName) {
  const prompt = `You are resolving a merge conflict. Provide ONLY the resolved code without any conflict markers or explanations.

File: ${fileName}

Context around conflict:
${context}

Current branch changes:
${conflict.ourChanges}

Incoming branch changes:
${conflict.theirChanges}

Provide the best resolution that combines both changes intelligently:`;

  try {
    const response = await anthropic.messages.create({
      model: 'claude-3-5-sonnet-20241022',
      max_tokens: 2048,
      temperature: 0.1,
      messages: [{ role: 'user', content: prompt }],
    });

    return response.content[0].text.trim();
  } catch (error) {
    console.error('Anthropic API error:', error);
    throw error;
  }
}

// Apply resolution to file content
function applyResolution(content, conflict, resolution) {
  const lines = content.split('\\n');
  const resolutionLines = resolution.split('\\n');
  
  // Replace conflict section with resolution
  lines.splice(
    conflict.startLine,
    conflict.endLine - conflict.startLine + 1,
    ...resolutionLines
  );
  
  return lines.join('\\n');
}

// Main conflict resolution function
async function resolveFileConflicts(octokit, owner, repo, path, branch) {
  try {
    console.log(`Checking file: ${path}`);
    
    // Get file content
    const { data } = await octokit.rest.repos.getContent({
      owner,
      repo,
      path,
      ref: branch,
    });

    if (data.type !== 'file') return null;

    const content = Buffer.from(data.content, 'base64').toString('utf8');
    
    if (!hasConflictMarkers(content)) {
      console.log(`No conflict markers in ${path}`);
      return null;
    }

    console.log(`Found conflicts in ${path}, resolving...`);
    
    const conflicts = parseConflicts(content);
    let resolvedContent = content;

    // Resolve each conflict (working backwards to maintain line numbers)
    for (let i = conflicts.length - 1; i >= 0; i--) {
      const conflict = conflicts[i];
      
      // Get context around conflict
      const lines = resolvedContent.split('\\n');
      const contextStart = Math.max(0, conflict.startLine - 3);
      const contextEnd = Math.min(lines.length - 1, conflict.endLine + 3);
      const context = lines.slice(contextStart, contextEnd).join('\\n');

      const resolution = await resolveConflict(conflict, context, path);
      resolvedContent = applyResolution(resolvedContent, conflict, resolution);
    }

    // Update file with resolution
    await octokit.rest.repos.createOrUpdateFileContents({
      owner,
      repo,
      path,
      message: `🤖 Resolve merge conflicts in ${path}\\n\\nAutomatically resolved using AI`,
      content: Buffer.from(resolvedContent).toString('base64'),
      branch,
      sha: data.sha,
    });

    console.log(`✅ Resolved conflicts in ${path}`);
    return path;
  } catch (error) {
    console.error(`❌ Error resolving ${path}:`, error.message);
    return null;
  }
}

// Handle pull request events
async function handlePullRequest(payload) {
  const { pull_request, repository, installation } = payload;
  
  if (!installation?.id) return;
  
  console.log(`Processing PR #${pull_request.number} in ${repository.full_name}`);
  
  const octokit = getOctokit(installation.id);
  
  // Check if PR has conflicts
  if (pull_request.mergeable === false && pull_request.mergeable_state === 'dirty') {
    console.log('🔍 Conflicts detected, attempting resolution...');
    
    try {
      // Get list of changed files
      const { data: files } = await octokit.rest.pulls.listFiles({
        owner: repository.owner.login,
        repo: repository.name,
        pull_number: pull_request.number,
      });

      const resolvedFiles = [];
      
      // Try to resolve conflicts in each file
      for (const file of files) {
        if (file.status === 'modified') {
          const resolved = await resolveFileConflicts(
            octokit,
            repository.owner.login,
            repository.name,
            file.filename,
            pull_request.head.ref
          );
          
          if (resolved) {
            resolvedFiles.push(resolved);
          }
        }
      }

      // Comment on PR with results
      if (resolvedFiles.length > 0) {
        await octokit.rest.issues.createComment({
          owner: repository.owner.login,
          repo: repository.name,
          issue_number: pull_request.number,
          body: `## 🤖 Merge Conflicts Resolved!

I've automatically resolved merge conflicts in the following files:

${resolvedFiles.map(f => `- \`${f}\``).join('\\n')}

The conflicts have been intelligently merged using AI. Please review the changes to ensure they meet your requirements.

---
*Resolved by AI Merge Conflict Bot*`,
        });

        console.log(`✅ Resolved ${resolvedFiles.length} files with conflicts`);
      } else {
        console.log('❌ No conflicts could be resolved automatically');
      }
    } catch (error) {
      console.error('❌ Error resolving conflicts:', error);
    }
  } else {
    console.log('✅ No conflicts detected');
  }
}

// Handle manual trigger comments
async function handleIssueComment(payload) {
  const { comment, issue, repository, installation } = payload;
  
  if (!issue.pull_request || !installation?.id) return;
  
  const commentBody = comment.body.toLowerCase().trim();
  
  if (commentBody === '/resolve-conflicts' || commentBody === '/fix-conflicts') {
    console.log(`Manual conflict resolution triggered for PR #${issue.number}`);
    
    const octokit = getOctokit(installation.id);
    
    // Get PR details
    const { data: pullRequest } = await octokit.rest.pulls.get({
      owner: repository.owner.login,
      repo: repository.name,
      pull_number: issue.number,
    });

    // Trigger conflict resolution
    await handlePullRequest({
      pull_request: pullRequest,
      repository,
      installation,
    });
  }
}

// Webhook endpoint
app.post('/webhook', async (req, res) => {
  const signature = req.headers['x-hub-signature-256'];
  
  if (!signature || !verifySignature(req.body, signature)) {
    return res.status(401).send('Unauthorized');
  }

  const event = req.headers['x-github-event'];
  const payload = req.body;

  console.log(`📨 Received ${event} event`);

  try {
    if (event === 'pull_request') {
      if (['opened', 'synchronize', 'reopened'].includes(payload.action)) {
        await handlePullRequest(payload);
      }
    } else if (event === 'issue_comment') {
      if (payload.action === 'created') {
        await handleIssueComment(payload);
      }
    }

    res.status(200).send('OK');
  } catch (error) {
    console.error('Webhook error:', error);
    res.status(500).send('Error');
  }
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'healthy', timestamp: new Date().toISOString() });
});

// Start server
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🤖 GitHub Conflict Bot running on port ${PORT}`);
  console.log(`📡 Webhook URL: http://localhost:${PORT}/webhook`);
  console.log(`🏥 Health check: http://localhost:${PORT}/health`);
});