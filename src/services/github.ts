import { Octokit } from '@octokit/rest';
import { createAppAuth } from '@octokit/auth-app';
import { config } from '../config';
import { PullRequestInfo } from '../types';
import logger from '../utils/logger';

export class GitHubService {
  private octokit: Octokit;

  constructor(installationId?: number) {
    if (installationId) {
      this.octokit = new Octokit({
        authStrategy: createAppAuth,
        auth: {
          appId: config.github.appId,
          privateKey: config.github.privateKey,
          installationId,
        },
      });
    } else {
      this.octokit = new Octokit();
    }
  }

  async getPullRequest(owner: string, repo: string, number: number): Promise<PullRequestInfo> {
    const { data } = await this.octokit.pulls.get({
      owner,
      repo,
      pull_number: number,
    });

    return {
      owner,
      repo,
      number,
      headBranch: data.head.ref,
      baseBranch: data.base.ref,
      title: data.title,
      body: data.body || '',
    };
  }

  async checkForConflicts(owner: string, repo: string, number: number): Promise<boolean> {
    try {
      const { data } = await this.octokit.pulls.get({
        owner,
        repo,
        pull_number: number,
      });

      return data.mergeable === false && data.mergeable_state === 'dirty';
    } catch (error) {
      logger.error('Error checking for conflicts:', error);
      throw error;
    }
  }

  async getConflictedFiles(owner: string, repo: string, baseBranch: string, headBranch: string): Promise<string[]> {
    try {
      const comparison = await this.octokit.repos.compareCommits({
        owner,
        repo,
        base: baseBranch,
        head: headBranch,
      });

      const conflictedFiles: string[] = [];
      
      for (const file of comparison.data.files || []) {
        if (file.status === 'modified' || file.status === 'added') {
          try {
            const baseContent = await this.getFileContent(owner, repo, file.filename, baseBranch);
            const headContent = await this.getFileContent(owner, repo, file.filename, headBranch);
            
            if (baseContent && headContent) {
              conflictedFiles.push(file.filename);
            }
          } catch (error) {
            logger.debug(`File ${file.filename} may have conflicts`);
          }
        }
      }

      return conflictedFiles;
    } catch (error) {
      logger.error('Error getting conflicted files:', error);
      throw error;
    }
  }

  async getFileContent(owner: string, repo: string, path: string, ref: string): Promise<string | null> {
    try {
      const { data } = await this.octokit.repos.getContent({
        owner,
        repo,
        path,
        ref,
      });

      if ('content' in data && typeof data.content === 'string') {
        return Buffer.from(data.content, 'base64').toString('utf-8');
      }

      return null;
    } catch (error) {
      if ((error as any).status === 404) {
        return null;
      }
      throw error;
    }
  }

  async updateFile(
    owner: string,
    repo: string,
    path: string,
    content: string,
    message: string,
    branch: string,
    sha: string
  ): Promise<void> {
    await this.octokit.repos.createOrUpdateFileContents({
      owner,
      repo,
      path,
      message,
      content: Buffer.from(content).toString('base64'),
      branch,
      sha,
    });
  }

  async createComment(owner: string, repo: string, number: number, body: string): Promise<void> {
    await this.octokit.issues.createComment({
      owner,
      repo,
      issue_number: number,
      body,
    });
  }

  async mergePullRequest(owner: string, repo: string, number: number): Promise<void> {
    await this.octokit.pulls.merge({
      owner,
      repo,
      pull_number: number,
      merge_method: 'merge',
    });
  }
}