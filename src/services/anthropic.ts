import Anthropic from '@anthropic-ai/sdk';
import { config } from '../config';
import { ConflictMarker } from '../types';
import logger from '../utils/logger';

export class AnthropicService {
  private client: Anthropic;

  constructor() {
    this.client = new Anthropic({
      apiKey: config.anthropic.apiKey,
    });
  }

  async analyzeConflict(
    conflict: ConflictMarker,
    context: string,
    prDescription: string,
    fileName: string
  ): Promise<string> {
    const prompt = this.buildConflictAnalysisPrompt(conflict, context, prDescription, fileName);

    try {
      const response = await this.client.messages.create({
        model: 'claude-3-5-sonnet-20241022',
        max_tokens: 2048,
        temperature: 0.2,
        messages: [
          {
            role: 'user',
            content: prompt,
          },
        ],
      });

      const content = response.content[0];
      if (content.type === 'text') {
        return this.extractCodeFromResponse(content.text);
      }

      throw new Error('Unexpected response format from Anthropic API');
    } catch (error) {
      logger.error('Error analyzing conflict with Anthropic:', error);
      throw error;
    }
  }

  private buildConflictAnalysisPrompt(
    conflict: ConflictMarker,
    context: string,
    prDescription: string,
    fileName: string
  ): string {
    return `You are a code merge conflict resolver. Analyze the following merge conflict and provide the best resolution.

File: ${fileName}

Pull Request Description:
${prDescription}

Conflict Context:
${context}

Current Branch Changes (ours):
${conflict.ourChanges}

Incoming Branch Changes (theirs):
${conflict.theirChanges}

Please analyze both versions and provide a resolution that:
1. Preserves the intent of both changes when possible
2. Maintains code correctness and consistency
3. Follows the existing code style
4. Resolves any semantic conflicts

Return ONLY the resolved code without any conflict markers, explanations, or markdown formatting.`;
  }

  private extractCodeFromResponse(response: string): string {
    const codeBlockRegex = /```[\w]*\n([\s\S]*?)\n```/;
    const match = response.match(codeBlockRegex);
    
    if (match) {
      return match[1].trim();
    }
    
    return response.trim();
  }

  async generateCommitMessage(resolvedFiles: string[]): Promise<string> {
    const prompt = `Generate a concise commit message for automatically resolving merge conflicts in the following files:
${resolvedFiles.map(f => `- ${f}`).join('\n')}

The commit message should:
1. Start with a conventional commit type (fix, feat, etc.)
2. Be clear and descriptive
3. Mention that conflicts were automatically resolved

Return only the commit message, no explanations.`;

    try {
      const response = await this.client.messages.create({
        model: 'claude-3-5-sonnet-20241022',
        max_tokens: 256,
        temperature: 0.3,
        messages: [
          {
            role: 'user',
            content: prompt,
          },
        ],
      });

      const content = response.content[0];
      if (content.type === 'text') {
        return content.text.trim();
      }

      return 'fix: automatically resolve merge conflicts';
    } catch (error) {
      logger.error('Error generating commit message:', error);
      return 'fix: automatically resolve merge conflicts';
    }
  }
}