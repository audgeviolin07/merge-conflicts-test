import { Webhooks } from '@octokit/webhooks';
import { ConflictResolver } from '../services/conflictResolver';
import logger from '../utils/logger';

export class WebhookHandler {
  private webhooks: Webhooks;

  constructor(secret: string) {
    this.webhooks = new Webhooks({
      secret,
    });

    this.setupHandlers();
  }

  private setupHandlers(): void {
    this.webhooks.on('pull_request.opened', async ({ payload }) => {
      logger.info(`PR opened: #${payload.pull_request.number} in ${payload.repository.full_name}`);
      await this.handlePullRequest(payload);
    });

    this.webhooks.on('pull_request.synchronize', async ({ payload }) => {
      logger.info(`PR synchronized: #${payload.pull_request.number} in ${payload.repository.full_name}`);
      await this.handlePullRequest(payload);
    });

    this.webhooks.on('pull_request.reopened', async ({ payload }) => {
      logger.info(`PR reopened: #${payload.pull_request.number} in ${payload.repository.full_name}`);
      await this.handlePullRequest(payload);
    });

    this.webhooks.on('check_suite.requested', async ({ payload }) => {
      logger.info(`Check suite requested for ${payload.repository.full_name}`);
      if (payload.check_suite.pull_requests.length > 0) {
        const pr = payload.check_suite.pull_requests[0];
        await this.handlePullRequestCheck(
          payload.repository.owner.login,
          payload.repository.name,
          pr.number,
          payload.installation?.id
        );
      }
    });

    this.webhooks.on('issue_comment.created', async ({ payload }) => {
      if (payload.issue.pull_request) {
        const comment = payload.comment.body.toLowerCase();
        if (comment.includes('/resolve-conflicts') || comment.includes('/merge-fix')) {
          logger.info(`Manual conflict resolution requested for PR #${payload.issue.number}`);
          await this.handlePullRequestCheck(
            payload.repository.owner.login,
            payload.repository.name,
            payload.issue.number,
            payload.installation?.id
          );
        }
      }
    });
  }

  private async handlePullRequest(payload: any): Promise<void> {
    try {
      const { repository, pull_request, installation } = payload;
      
      if (!installation?.id) {
        logger.warn('No installation ID found in webhook payload');
        return;
      }

      if (pull_request.mergeable_state === 'dirty' || pull_request.mergeable === false) {
        logger.info(`Conflicts detected in PR #${pull_request.number}`);
        
        const resolver = new ConflictResolver(installation.id);
        const result = await resolver.resolvePullRequestConflicts(
          repository.owner.login,
          repository.name,
          pull_request.number
        );

        if (result.success) {
          logger.info(`Successfully resolved conflicts in PR #${pull_request.number}`);
        } else {
          logger.error(`Failed to resolve conflicts: ${result.error}`);
        }
      }
    } catch (error) {
      logger.error('Error handling pull request:', error);
    }
  }

  private async handlePullRequestCheck(
    owner: string,
    repo: string,
    prNumber: number,
    installationId?: number
  ): Promise<void> {
    if (!installationId) {
      logger.warn('No installation ID provided for PR check');
      return;
    }

    try {
      const resolver = new ConflictResolver(installationId);
      const result = await resolver.resolvePullRequestConflicts(owner, repo, prNumber);

      if (result.success) {
        logger.info(`Successfully resolved conflicts in PR #${prNumber}`);
      } else {
        logger.error(`Failed to resolve conflicts: ${result.error}`);
      }
    } catch (error) {
      logger.error('Error handling PR check:', error);
    }
  }

  async verifyAndHandle(signature: string, body: string): Promise<void> {
    const verified = await this.webhooks.verify(body, signature);
    
    if (!verified) {
      throw new Error('Invalid webhook signature');
    }

    const payload = JSON.parse(body);
    await this.webhooks.receive({
      id: payload.id || '',
      name: payload.action ? `${payload.event}.${payload.action}` : payload.event,
      payload,
    });
  }

  getWebhooks(): Webhooks {
    return this.webhooks;
  }
}