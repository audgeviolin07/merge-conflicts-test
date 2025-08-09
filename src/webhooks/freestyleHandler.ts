import { Request, Response } from 'express';
import crypto from 'crypto';
import { FreestyleService } from '../services/freestyle';
import { FreestyleConflictResolver } from '../services/freestyleConflictResolver';
import { config } from '../config';
import logger from '../utils/logger';

export interface FreestyleWebhookEvent {
  type: string;
  repository: {
    id: string;
    name: string;
    githubRepoName?: string;
  };
  sync?: {
    status: 'started' | 'completed' | 'failed';
    conflicts?: Array<{
      branch: string;
      files: string[];
    }>;
  };
  conflict?: {
    branch: string;
    files: string[];
    type: 'merge' | 'sync';
  };
}

export class FreestyleWebhookHandler {
  private freestyleService: FreestyleService;

  constructor() {
    this.freestyleService = new FreestyleService();
  }

  async handleWebhook(req: Request, res: Response): Promise<void> {
    try {
      const signature = req.headers['x-freestyle-signature'] as string;
      
      if (!this.verifySignature(req.body, signature)) {
        res.status(401).json({ error: 'Invalid signature' });
        return;
      }

      const event: FreestyleWebhookEvent = req.body;
      logger.info(`Received Freestyle webhook: ${event.type} for repo ${event.repository.id}`);

      await this.processEvent(event);
      res.status(200).json({ status: 'processed' });
    } catch (error) {
      logger.error('Error processing Freestyle webhook:', error);
      res.status(500).json({ error: 'Processing failed' });
    }
  }

  private verifySignature(payload: any, signature: string): boolean {
    if (!signature || !config.freestyle.webhookSecret) {
      return false;
    }

    const expectedSignature = crypto
      .createHmac('sha256', config.freestyle.webhookSecret)
      .update(JSON.stringify(payload))
      .digest('hex');

    return crypto.timingSafeEqual(
      Buffer.from(signature.replace('sha256=', '')),
      Buffer.from(expectedSignature)
    );
  }

  private async processEvent(event: FreestyleWebhookEvent): Promise<void> {
    switch (event.type) {
      case 'sync.conflicts_detected':
        await this.handleConflictsDetected(event);
        break;
      
      case 'sync.completed':
        await this.handleSyncCompleted(event);
        break;
      
      case 'sync.failed':
        await this.handleSyncFailed(event);
        break;
      
      case 'repository.sync_enabled':
        await this.handleSyncEnabled(event);
        break;
      
      case 'conflict.manual_resolution_requested':
        await this.handleManualResolutionRequest(event);
        break;
      
      default:
        logger.warn(`Unknown Freestyle webhook event type: ${event.type}`);
    }
  }

  private async handleConflictsDetected(event: FreestyleWebhookEvent): Promise<void> {
    const { repository, sync } = event;
    
    if (!sync?.conflicts || sync.conflicts.length === 0) {
      logger.warn(`No conflicts in conflicts_detected event for ${repository.id}`);
      return;
    }

    logger.info(`Conflicts detected in ${repository.id}, attempting automatic resolution`);
    
    try {
      await this.freestyleService.updateConflictStatus(repository.id, 'resolving', {
        conflicts: sync.conflicts,
        startedAt: new Date().toISOString(),
      });

      const resolver = new FreestyleConflictResolver(this.freestyleService);
      
      for (const conflict of sync.conflicts) {
        await resolver.resolveConflict(
          repository.id,
          conflict.branch,
          conflict.files
        );
      }

      await this.freestyleService.updateConflictStatus(repository.id, 'resolved', {
        resolvedAt: new Date().toISOString(),
        method: 'automatic',
      });

      logger.info(`Successfully resolved conflicts in ${repository.id}`);
    } catch (error) {
      logger.error(`Failed to resolve conflicts in ${repository.id}:`, error);
      
      await this.freestyleService.updateConflictStatus(repository.id, 'error', {
        error: error.message,
        failedAt: new Date().toISOString(),
      });
    }
  }

  private async handleSyncCompleted(event: FreestyleWebhookEvent): Promise<void> {
    const { repository } = event;
    logger.info(`Sync completed successfully for ${repository.id}`);
    
    try {
      await this.freestyleService.updateConflictStatus(repository.id, 'none');
    } catch (error) {
      logger.error(`Error updating status after sync completion for ${repository.id}:`, error);
    }
  }

  private async handleSyncFailed(event: FreestyleWebhookEvent): Promise<void> {
    const { repository, sync } = event;
    logger.warn(`Sync failed for ${repository.id}`);
    
    if (sync?.conflicts && sync.conflicts.length > 0) {
      logger.info(`Attempting to resolve conflicts that caused sync failure in ${repository.id}`);
      await this.handleConflictsDetected(event);
    }
  }

  private async handleSyncEnabled(event: FreestyleWebhookEvent): Promise<void> {
    const { repository } = event;
    logger.info(`GitHub sync enabled for repository ${repository.id}`);
    
    try {
      const syncStatus = await this.freestyleService.getSyncStatus(repository.id);
      
      if (syncStatus.status === 'conflicts') {
        logger.info(`Found existing conflicts in newly synced repo ${repository.id}, resolving...`);
        
        const resolver = new FreestyleConflictResolver(this.freestyleService);
        const conflicts = await this.freestyleService.getConflicts(repository.id);
        
        for (const conflict of conflicts) {
          await resolver.resolveConflict(
            repository.id,
            conflict.branch,
            conflict.files
          );
        }
      }
    } catch (error) {
      logger.error(`Error handling sync enabled for ${repository.id}:`, error);
    }
  }

  private async handleManualResolutionRequest(event: FreestyleWebhookEvent): Promise<void> {
    const { repository, conflict } = event;
    
    if (!conflict) {
      logger.warn(`No conflict data in manual resolution request for ${repository.id}`);
      return;
    }

    logger.info(`Manual conflict resolution requested for ${repository.id}/${conflict.branch}`);
    
    try {
      const resolver = new FreestyleConflictResolver(this.freestyleService);
      await resolver.resolveConflict(
        repository.id,
        conflict.branch,
        conflict.files
      );
      
      logger.info(`Manual conflict resolution completed for ${repository.id}/${conflict.branch}`);
    } catch (error) {
      logger.error(`Manual conflict resolution failed for ${repository.id}/${conflict.branch}:`, error);
    }
  }
}