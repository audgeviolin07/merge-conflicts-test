import axios, { AxiosInstance } from 'axios';
import { config } from '../config';
import logger from '../utils/logger';

export interface FreestyleRepository {
  id: string;
  name: string;
  githubRepoName?: string;
  syncEnabled: boolean;
  lastSyncAt?: string;
  conflictStatus?: 'none' | 'detected' | 'resolving' | 'resolved';
}

export interface FreestyleSyncStatus {
  repoId: string;
  githubRepoName: string;
  status: 'synced' | 'conflicts' | 'syncing' | 'error';
  conflicts?: FreestyleConflict[];
  lastSync?: string;
}

export interface FreestyleConflict {
  branch: string;
  files: string[];
  type: 'diverged' | 'merge_conflict';
  severity: 'low' | 'medium' | 'high';
}

export class FreestyleService {
  private client: AxiosInstance;

  constructor() {
    this.client = axios.create({
      baseURL: config.freestyle.baseUrl,
      headers: {
        'Authorization': `Bearer ${config.freestyle.apiKey}`,
        'Content-Type': 'application/json',
      },
      timeout: 30000,
    });

    this.client.interceptors.response.use(
      (response) => response,
      (error) => {
        logger.error('Freestyle API error:', error.response?.data || error.message);
        throw error;
      }
    );
  }

  async getRepositories(): Promise<FreestyleRepository[]> {
    try {
      const response = await this.client.get('/api/v1/repositories');
      return response.data.repositories || [];
    } catch (error) {
      logger.error('Error fetching Freestyle repositories:', error);
      throw error;
    }
  }

  async getRepository(repoId: string): Promise<FreestyleRepository> {
    try {
      const response = await this.client.get(`/api/v1/repositories/${repoId}`);
      return response.data;
    } catch (error) {
      logger.error(`Error fetching repository ${repoId}:`, error);
      throw error;
    }
  }

  async getSyncStatus(repoId: string): Promise<FreestyleSyncStatus> {
    try {
      const response = await this.client.get(`/api/v1/repositories/${repoId}/sync-status`);
      return response.data;
    } catch (error) {
      logger.error(`Error getting sync status for ${repoId}:`, error);
      throw error;
    }
  }

  async configureGitHubSync(repoId: string, githubRepoName: string): Promise<void> {
    try {
      await this.client.post(`/api/v1/repositories/${repoId}/github-sync`, {
        githubRepoName,
        enabled: true,
      });
      logger.info(`Configured GitHub sync for ${repoId} -> ${githubRepoName}`);
    } catch (error) {
      logger.error(`Error configuring GitHub sync for ${repoId}:`, error);
      throw error;
    }
  }

  async triggerSync(repoId: string, branch?: string): Promise<void> {
    try {
      const payload: any = { force: false };
      if (branch) {
        payload.branch = branch;
      }

      await this.client.post(`/api/v1/repositories/${repoId}/sync`, payload);
      logger.info(`Triggered sync for repository ${repoId}${branch ? ` (branch: ${branch})` : ''}`);
    } catch (error) {
      logger.error(`Error triggering sync for ${repoId}:`, error);
      throw error;
    }
  }

  async updateConflictStatus(repoId: string, status: string, details?: any): Promise<void> {
    try {
      await this.client.patch(`/api/v1/repositories/${repoId}/conflict-status`, {
        status,
        details,
        updatedAt: new Date().toISOString(),
      });
    } catch (error) {
      logger.error(`Error updating conflict status for ${repoId}:`, error);
      throw error;
    }
  }

  async getFileContent(repoId: string, filePath: string, branch: string = 'main'): Promise<string | null> {
    try {
      const response = await this.client.get(`/api/v1/repositories/${repoId}/files/${encodeURIComponent(filePath)}`, {
        params: { branch },
      });
      return response.data.content;
    } catch (error) {
      if (error.response?.status === 404) {
        return null;
      }
      logger.error(`Error fetching file ${filePath} from ${repoId}:`, error);
      throw error;
    }
  }

  async updateFile(
    repoId: string,
    filePath: string,
    content: string,
    branch: string,
    message: string
  ): Promise<void> {
    try {
      await this.client.put(`/api/v1/repositories/${repoId}/files/${encodeURIComponent(filePath)}`, {
        content,
        branch,
        message,
        encoding: 'utf-8',
      });
      logger.info(`Updated file ${filePath} in ${repoId}/${branch}`);
    } catch (error) {
      logger.error(`Error updating file ${filePath} in ${repoId}:`, error);
      throw error;
    }
  }

  async createBranch(repoId: string, branchName: string, fromBranch: string = 'main'): Promise<void> {
    try {
      await this.client.post(`/api/v1/repositories/${repoId}/branches`, {
        name: branchName,
        from: fromBranch,
      });
      logger.info(`Created branch ${branchName} from ${fromBranch} in ${repoId}`);
    } catch (error) {
      logger.error(`Error creating branch ${branchName} in ${repoId}:`, error);
      throw error;
    }
  }

  async mergeBranch(
    repoId: string,
    sourceBranch: string,
    targetBranch: string,
    message?: string
  ): Promise<void> {
    try {
      await this.client.post(`/api/v1/repositories/${repoId}/merge`, {
        source: sourceBranch,
        target: targetBranch,
        message: message || `Merge ${sourceBranch} into ${targetBranch}`,
        strategy: 'merge',
      });
      logger.info(`Merged ${sourceBranch} into ${targetBranch} in ${repoId}`);
    } catch (error) {
      logger.error(`Error merging ${sourceBranch} into ${targetBranch} in ${repoId}:`, error);
      throw error;
    }
  }

  async getBranches(repoId: string): Promise<string[]> {
    try {
      const response = await this.client.get(`/api/v1/repositories/${repoId}/branches`);
      return response.data.branches.map((b: any) => b.name);
    } catch (error) {
      logger.error(`Error fetching branches for ${repoId}:`, error);
      throw error;
    }
  }

  async getConflicts(repoId: string): Promise<FreestyleConflict[]> {
    try {
      const response = await this.client.get(`/api/v1/repositories/${repoId}/conflicts`);
      return response.data.conflicts || [];
    } catch (error) {
      logger.error(`Error fetching conflicts for ${repoId}:`, error);
      return [];
    }
  }

  async reportConflictResolution(
    repoId: string,
    branch: string,
    files: string[],
    resolution: 'success' | 'failed',
    details?: any
  ): Promise<void> {
    try {
      await this.client.post(`/api/v1/repositories/${repoId}/conflict-resolution`, {
        branch,
        files,
        resolution,
        details,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      logger.error(`Error reporting conflict resolution for ${repoId}:`, error);
    }
  }
}