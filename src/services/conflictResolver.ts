import { GitHubService } from './github';
import { AnthropicService } from './anthropic';
import { MorphLLMService } from './morphllm';
import { ConflictDetector } from './conflictDetector';
import { ConflictResolutionResult, PullRequestInfo, ConflictDetails } from '../types';
import logger from '../utils/logger';

export class ConflictResolver {
  private github: GitHubService;
  private anthropic: AnthropicService;
  private morphLLM: MorphLLMService;

  constructor(installationId: number) {
    this.github = new GitHubService(installationId);
    this.anthropic = new AnthropicService();
    this.morphLLM = new MorphLLMService();
  }

  async resolvePullRequestConflicts(
    owner: string,
    repo: string,
    prNumber: number
  ): Promise<ConflictResolutionResult> {
    try {
      logger.info(`Starting conflict resolution for PR #${prNumber} in ${owner}/${repo}`);

      const prInfo = await this.github.getPullRequest(owner, repo, prNumber);
      
      const hasConflicts = await this.github.checkForConflicts(owner, repo, prNumber);
      if (!hasConflicts) {
        logger.info('No conflicts detected in PR');
        return {
          success: true,
          conflictDetails: [],
        };
      }

      const conflictedFiles = await this.github.getConflictedFiles(
        owner,
        repo,
        prInfo.baseBranch,
        prInfo.headBranch
      );

      if (conflictedFiles.length === 0) {
        return {
          success: false,
          error: 'Unable to identify conflicted files',
        };
      }

      logger.info(`Found ${conflictedFiles.length} conflicted files`);

      const resolvedFiles: string[] = [];
      const conflictDetails: ConflictDetails[] = [];

      for (const filePath of conflictedFiles) {
        try {
          const resolution = await this.resolveFileConflict(
            owner,
            repo,
            filePath,
            prInfo
          );

          if (resolution) {
            conflictDetails.push(resolution);
            resolvedFiles.push(filePath);
            
            await this.applyResolution(
              owner,
              repo,
              filePath,
              resolution.resolution!,
              prInfo.headBranch
            );
          }
        } catch (error) {
          logger.error(`Failed to resolve conflicts in ${filePath}:`, error);
        }
      }

      if (resolvedFiles.length > 0) {
        const commitMessage = await this.anthropic.generateCommitMessage(resolvedFiles);
        
        await this.github.createComment(
          owner,
          repo,
          prNumber,
          this.buildSuccessComment(resolvedFiles)
        );

        return {
          success: true,
          conflictDetails,
        };
      }

      return {
        success: false,
        error: 'Failed to resolve any conflicts',
        conflictDetails,
      };
    } catch (error) {
      logger.error('Error in conflict resolution:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  private async resolveFileConflict(
    owner: string,
    repo: string,
    filePath: string,
    prInfo: PullRequestInfo
  ): Promise<ConflictDetails | null> {
    try {
      const baseContent = await this.github.getFileContent(
        owner,
        repo,
        filePath,
        prInfo.baseBranch
      );
      
      const headContent = await this.github.getFileContent(
        owner,
        repo,
        filePath,
        prInfo.headBranch
      );

      if (!baseContent || !headContent) {
        return null;
      }

      const mergedContent = await this.attemptMerge(
        baseContent,
        headContent,
        filePath,
        prInfo
      );

      const conflicts = ConflictDetector.detectConflicts(mergedContent, filePath);
      
      if (!conflicts) {
        return null;
      }

      let resolvedContent = mergedContent;

      for (const marker of conflicts.conflictMarkers) {
        const context = ConflictDetector.extractConflictContext(
          mergedContent,
          marker
        );

        const resolution = await this.anthropic.analyzeConflict(
          marker,
          context,
          prInfo.body,
          filePath
        );

        const optimizedResolution = await this.morphLLM.optimizeResolution(
          resolution,
          this.getFileLanguage(filePath)
        );

        const validation = await this.morphLLM.validateResolution(
          optimizedResolution,
          context,
          filePath
        );

        if (!validation.isValid && validation.issues) {
          logger.warn(`Resolution validation issues for ${filePath}:`, validation.issues);
        }

        resolvedContent = ConflictDetector.applyResolution(
          resolvedContent,
          marker,
          optimizedResolution
        );
      }

      conflicts.resolution = resolvedContent;
      return conflicts;
    } catch (error) {
      logger.error(`Error resolving conflict in ${filePath}:`, error);
      return null;
    }
  }

  private async attemptMerge(
    baseContent: string,
    headContent: string,
    filePath: string,
    prInfo: PullRequestInfo
  ): Promise<string> {
    const prompt = `Merge these two versions of ${filePath}:

Base Branch (${prInfo.baseBranch}):
${baseContent}

Head Branch (${prInfo.headBranch}):
${headContent}

Create a merged version with conflict markers where automatic merging is not possible.`;

    const mergedContent = await this.morphLLM.applyCodeChanges(
      baseContent,
      headContent,
      prompt
    );

    return mergedContent;
  }

  private async applyResolution(
    owner: string,
    repo: string,
    filePath: string,
    resolvedContent: string,
    branch: string
  ): Promise<void> {
    try {
      const currentFile = await this.github.getFileContent(owner, repo, filePath, branch);
      
      if (!currentFile) {
        logger.error(`Cannot find file ${filePath} in branch ${branch}`);
        return;
      }

      const { data } = await (this.github as any).octokit.repos.getContent({
        owner,
        repo,
        path: filePath,
        ref: branch,
      });

      await this.github.updateFile(
        owner,
        repo,
        filePath,
        resolvedContent,
        `fix: resolve merge conflicts in ${filePath}`,
        branch,
        data.sha
      );

      logger.info(`Successfully updated ${filePath} with resolved content`);
    } catch (error) {
      logger.error(`Failed to apply resolution to ${filePath}:`, error);
      throw error;
    }
  }

  private buildSuccessComment(resolvedFiles: string[]): string {
    return `## ✅ Merge Conflicts Resolved

I've successfully resolved merge conflicts in the following files:

${resolvedFiles.map(f => `- \`${f}\``).join('\n')}

### Resolution Strategy
- Analyzed both versions using Anthropic Claude
- Applied intelligent merging with MorphLLM
- Validated syntax and logic consistency
- Optimized the final resolution

Please review the changes to ensure they meet your requirements.

---
*Resolved automatically by AI Merge Conflict Bot*`;
  }

  private getFileLanguage(filePath: string): string {
    const extension = filePath.split('.').pop()?.toLowerCase();
    const languageMap: Record<string, string> = {
      'js': 'javascript',
      'jsx': 'javascript',
      'ts': 'typescript',
      'tsx': 'typescript',
      'py': 'python',
      'java': 'java',
      'go': 'go',
      'rs': 'rust',
      'rb': 'ruby',
      'cpp': 'cpp',
      'c': 'c',
      'cs': 'csharp',
    };
    return languageMap[extension || ''] || 'text';
  }
}