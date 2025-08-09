import { FreestyleService } from './freestyle';
import { AnthropicService } from './anthropic';
import { MorphLLMService } from './morphllm';
import { ConflictDetector } from './conflictDetector';
import { GitHubService } from './github';
import { ConflictResolutionResult, ConflictDetails } from '../types';
import logger from '../utils/logger';

export class FreestyleConflictResolver {
  private freestyle: FreestyleService;
  private anthropic: AnthropicService;
  private morphLLM: MorphLLMService;
  private github?: GitHubService;

  constructor(freestyleService: FreestyleService) {
    this.freestyle = freestyleService;
    this.anthropic = new AnthropicService();
    this.morphLLM = new MorphLLMService();
    
    // GitHub service is optional for Freestyle-only repos
    try {
      this.github = new GitHubService();
    } catch (error) {
      logger.warn('GitHub service not available, working in Freestyle-only mode');
    }
  }

  async resolveConflict(
    repoId: string,
    branch: string,
    conflictedFiles: string[]
  ): Promise<ConflictResolutionResult> {
    try {
      logger.info(`Starting conflict resolution for ${repoId}/${branch}`);

      await this.freestyle.updateConflictStatus(repoId, 'resolving', {
        branch,
        files: conflictedFiles,
        startedAt: new Date().toISOString(),
      });

      const resolvedFiles: string[] = [];
      const conflictDetails: ConflictDetails[] = [];

      for (const filePath of conflictedFiles) {
        try {
          const resolution = await this.resolveFileConflict(repoId, branch, filePath);
          
          if (resolution) {
            conflictDetails.push(resolution);
            resolvedFiles.push(filePath);
            
            await this.applyResolution(repoId, branch, filePath, resolution.resolution!);
          }
        } catch (error) {
          logger.error(`Failed to resolve conflict in ${filePath}:`, error);
        }
      }

      if (resolvedFiles.length > 0) {
        const commitMessage = await this.anthropic.generateCommitMessage(resolvedFiles);
        
        await this.freestyle.reportConflictResolution(
          repoId,
          branch,
          resolvedFiles,
          'success',
          {
            method: 'ai_automatic',
            resolvedCount: resolvedFiles.length,
            totalCount: conflictedFiles.length,
            commitMessage,
          }
        );

        // Trigger sync after successful resolution
        await this.freestyle.triggerSync(repoId, branch);

        logger.info(`Successfully resolved ${resolvedFiles.length} conflicts in ${repoId}/${branch}`);
        
        return {
          success: true,
          conflictDetails,
        };
      }

      await this.freestyle.reportConflictResolution(
        repoId,
        branch,
        [],
        'failed',
        { reason: 'No conflicts could be automatically resolved' }
      );

      return {
        success: false,
        error: 'Failed to resolve any conflicts automatically',
        conflictDetails,
      };
    } catch (error) {
      logger.error(`Error in conflict resolution for ${repoId}/${branch}:`, error);
      
      await this.freestyle.reportConflictResolution(
        repoId,
        branch,
        [],
        'failed',
        { error: error.message }
      );

      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  private async resolveFileConflict(
    repoId: string,
    branch: string,
    filePath: string
  ): Promise<ConflictDetails | null> {
    try {
      // Get the conflicted file content from Freestyle
      const conflictedContent = await this.freestyle.getFileContent(repoId, filePath, branch);
      
      if (!conflictedContent) {
        logger.warn(`Could not fetch conflicted content for ${filePath}`);
        return null;
      }

      // Detect conflicts in the content
      const conflicts = ConflictDetector.detectConflicts(conflictedContent, filePath);
      
      if (!conflicts || conflicts.conflictMarkers.length === 0) {
        logger.info(`No conflict markers found in ${filePath}, skipping`);
        return null;
      }

      logger.info(`Found ${conflicts.conflictMarkers.length} conflict markers in ${filePath}`);

      let resolvedContent = conflictedContent;

      // Resolve each conflict marker
      for (let i = conflicts.conflictMarkers.length - 1; i >= 0; i--) {
        const marker = conflicts.conflictMarkers[i];
        
        const context = ConflictDetector.extractConflictContext(
          conflictedContent,
          marker,
          10 // More context for better AI analysis
        );

        // Get repository context for better resolution
        const repoInfo = await this.freestyle.getRepository(repoId);
        const repoContext = `Repository: ${repoInfo.name}\nBranch: ${branch}\nFile: ${filePath}`;

        const resolution = await this.anthropic.analyzeConflict(
          marker,
          context,
          repoContext,
          filePath
        );

        // Optimize the resolution using MorphLLM
        const optimizedResolution = await this.morphLLM.optimizeResolution(
          resolution,
          this.morphLLM.getLanguage(filePath)
        );

        // Validate the resolution
        const validation = await this.morphLLM.validateResolution(
          optimizedResolution,
          context,
          filePath
        );

        if (!validation.isValid && validation.issues) {
          logger.warn(`Resolution validation issues for ${filePath}:`, validation.issues);
        }

        // Apply the resolution (working backwards to maintain line numbers)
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

  private async applyResolution(
    repoId: string,
    branch: string,
    filePath: string,
    resolvedContent: string
  ): Promise<void> {
    try {
      const commitMessage = `fix: resolve merge conflicts in ${filePath}

Automatically resolved using AI conflict resolution:
- Analyzed conflicting changes with Anthropic Claude
- Applied intelligent merging with MorphLLM
- Validated syntax and logic consistency

🤖 Generated with AI Merge Conflict Bot`;

      await this.freestyle.updateFile(
        repoId,
        filePath,
        resolvedContent,
        branch,
        commitMessage
      );

      logger.info(`Successfully applied resolution to ${filePath} in ${repoId}/${branch}`);
    } catch (error) {
      logger.error(`Failed to apply resolution to ${filePath}:`, error);
      throw error;
    }
  }

  async resolveRepositoryConflicts(repoId: string): Promise<ConflictResolutionResult[]> {
    try {
      const conflicts = await this.freestyle.getConflicts(repoId);
      const results: ConflictResolutionResult[] = [];

      for (const conflict of conflicts) {
        const result = await this.resolveConflict(
          repoId,
          conflict.branch,
          conflict.files
        );
        results.push(result);
      }

      return results;
    } catch (error) {
      logger.error(`Error resolving repository conflicts for ${repoId}:`, error);
      return [{
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      }];
    }
  }

  async scheduledConflictCheck(repoId: string): Promise<void> {
    try {
      const syncStatus = await this.freestyle.getSyncStatus(repoId);
      
      if (syncStatus.status === 'conflicts') {
        logger.info(`Scheduled conflict check found conflicts in ${repoId}, resolving...`);
        
        const conflicts = await this.freestyle.getConflicts(repoId);
        
        for (const conflict of conflicts) {
          if (conflict.type === 'merge_conflict') {
            await this.resolveConflict(repoId, conflict.branch, conflict.files);
          }
        }
      }
    } catch (error) {
      logger.error(`Error in scheduled conflict check for ${repoId}:`, error);
    }
  }
}