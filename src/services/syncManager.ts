import cron from 'node-cron';
import { FreestyleService } from './freestyle';
import { FreestyleConflictResolver } from './freestyleConflictResolver';
import logger from '../utils/logger';

export class SyncManager {
  private freestyle: FreestyleService;
  private conflictResolver: FreestyleConflictResolver;
  private cronJobs: Map<string, cron.ScheduledTask> = new Map();

  constructor() {
    this.freestyle = new FreestyleService();
    this.conflictResolver = new FreestyleConflictResolver(this.freestyle);
  }

  async initialize(): Promise<void> {
    logger.info('Initializing Sync Manager...');
    
    try {
      // Schedule periodic conflict checks
      this.scheduleConflictChecks();
      
      // Check for existing conflicts on startup
      await this.performInitialConflictScan();
      
      logger.info('Sync Manager initialized successfully');
    } catch (error) {
      logger.error('Failed to initialize Sync Manager:', error);
      throw error;
    }
  }

  private scheduleConflictChecks(): void {
    // Check for conflicts every 15 minutes
    const conflictCheckJob = cron.schedule('*/15 * * * *', async () => {
      await this.performScheduledConflictCheck();
    }, {
      scheduled: false,
      timezone: 'UTC'
    });

    this.cronJobs.set('conflict-check', conflictCheckJob);
    conflictCheckJob.start();
    
    logger.info('Scheduled conflict checks every 15 minutes');
  }

  private async performInitialConflictScan(): Promise<void> {
    try {
      logger.info('Performing initial conflict scan...');
      
      const repositories = await this.freestyle.getRepositories();
      const syncedRepos = repositories.filter(repo => repo.syncEnabled && repo.githubRepoName);
      
      logger.info(`Found ${syncedRepos.length} synced repositories to check`);

      for (const repo of syncedRepos) {
        try {
          const syncStatus = await this.freestyle.getSyncStatus(repo.id);
          
          if (syncStatus.status === 'conflicts') {
            logger.info(`Found existing conflicts in ${repo.id}, resolving...`);
            await this.conflictResolver.scheduledConflictCheck(repo.id);
          }
        } catch (error) {
          logger.error(`Error checking repository ${repo.id}:`, error);
        }
      }

      logger.info('Initial conflict scan completed');
    } catch (error) {
      logger.error('Error during initial conflict scan:', error);
    }
  }

  private async performScheduledConflictCheck(): Promise<void> {
    try {
      logger.debug('Performing scheduled conflict check...');
      
      const repositories = await this.freestyle.getRepositories();
      const syncedRepos = repositories.filter(repo => repo.syncEnabled && repo.githubRepoName);
      
      const conflictPromises = syncedRepos.map(async (repo) => {
        try {
          await this.conflictResolver.scheduledConflictCheck(repo.id);
        } catch (error) {
          logger.error(`Scheduled conflict check failed for ${repo.id}:`, error);
        }
      });

      await Promise.allSettled(conflictPromises);
      logger.debug('Scheduled conflict check completed');
    } catch (error) {
      logger.error('Error during scheduled conflict check:', error);
    }
  }

  async handleSyncConflict(repoId: string, branch: string, files: string[]): Promise<void> {
    try {
      logger.info(`Handling sync conflict for ${repoId}/${branch}`);
      
      await this.freestyle.updateConflictStatus(repoId, 'resolving', {
        branch,
        files,
        triggeredBy: 'sync_conflict',
        startedAt: new Date().toISOString(),
      });

      const result = await this.conflictResolver.resolveConflict(repoId, branch, files);
      
      if (result.success) {
        logger.info(`Successfully resolved sync conflict for ${repoId}/${branch}`);
        
        // Trigger a sync after successful resolution
        setTimeout(async () => {
          try {
            await this.freestyle.triggerSync(repoId, branch);
            logger.info(`Triggered sync after conflict resolution for ${repoId}/${branch}`);
          } catch (error) {
            logger.error(`Failed to trigger sync after resolution for ${repoId}/${branch}:`, error);
          }
        }, 5000); // Wait 5 seconds before triggering sync
      } else {
        logger.error(`Failed to resolve sync conflict for ${repoId}/${branch}: ${result.error}`);
        
        await this.freestyle.updateConflictStatus(repoId, 'error', {
          error: result.error,
          failedAt: new Date().toISOString(),
        });
      }
    } catch (error) {
      logger.error(`Error handling sync conflict for ${repoId}/${branch}:`, error);
    }
  }

  async monitorRepository(repoId: string): Promise<void> {
    try {
      const repo = await this.freestyle.getRepository(repoId);
      
      if (!repo.syncEnabled || !repo.githubRepoName) {
        logger.warn(`Repository ${repoId} is not configured for sync monitoring`);
        return;
      }

      logger.info(`Starting monitoring for repository ${repoId} (${repo.githubRepoName})`);

      // Immediate conflict check
      await this.conflictResolver.scheduledConflictCheck(repoId);
      
      // Set up periodic monitoring (if not already scheduled)
      const jobKey = `monitor-${repoId}`;
      
      if (!this.cronJobs.has(jobKey)) {
        const monitorJob = cron.schedule('*/5 * * * *', async () => {
          try {
            await this.conflictResolver.scheduledConflictCheck(repoId);
          } catch (error) {
            logger.error(`Monitor job failed for ${repoId}:`, error);
          }
        }, {
          scheduled: false,
          timezone: 'UTC'
        });

        this.cronJobs.set(jobKey, monitorJob);
        monitorJob.start();
        
        logger.info(`Set up monitoring job for ${repoId} (every 5 minutes)`);
      }
    } catch (error) {
      logger.error(`Error setting up monitoring for ${repoId}:`, error);
    }
  }

  async stopMonitoring(repoId: string): Promise<void> {
    const jobKey = `monitor-${repoId}`;
    const job = this.cronJobs.get(jobKey);
    
    if (job) {
      job.destroy();
      this.cronJobs.delete(jobKey);
      logger.info(`Stopped monitoring for repository ${repoId}`);
    }
  }

  async handleRepositorySyncEnabled(repoId: string, githubRepoName: string): Promise<void> {
    try {
      logger.info(`Repository sync enabled: ${repoId} -> ${githubRepoName}`);
      
      // Immediate conflict check for newly synced repository
      await this.conflictResolver.scheduledConflictCheck(repoId);
      
      // Start monitoring
      await this.monitorRepository(repoId);
    } catch (error) {
      logger.error(`Error handling sync enabled for ${repoId}:`, error);
    }
  }

  async handleRepositorySyncDisabled(repoId: string): Promise<void> {
    try {
      logger.info(`Repository sync disabled: ${repoId}`);
      
      // Stop monitoring
      await this.stopMonitoring(repoId);
      
      // Clear conflict status
      await this.freestyle.updateConflictStatus(repoId, 'none');
    } catch (error) {
      logger.error(`Error handling sync disabled for ${repoId}:`, error);
    }
  }

  getActiveMonitoringJobs(): string[] {
    return Array.from(this.cronJobs.keys());
  }

  async shutdown(): Promise<void> {
    logger.info('Shutting down Sync Manager...');
    
    // Stop all cron jobs
    for (const [jobKey, job] of this.cronJobs) {
      job.destroy();
      logger.debug(`Stopped job: ${jobKey}`);
    }
    
    this.cronJobs.clear();
    logger.info('Sync Manager shutdown complete');
  }
}