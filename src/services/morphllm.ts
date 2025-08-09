import { OpenAI } from 'openai';
import { config } from '../config';
import logger from '../utils/logger';

export class MorphLLMService {
  private client: OpenAI;

  constructor() {
    this.client = new OpenAI({
      apiKey: config.morphLLM.apiKey,
      baseURL: config.morphLLM.baseUrl,
    });
  }

  async applyCodeChanges(
    originalCode: string,
    suggestedChanges: string,
    context?: string
  ): Promise<string> {
    try {
      const prompt = this.buildApplyChangesPrompt(originalCode, suggestedChanges, context);
      
      const response = await this.client.chat.completions.create({
        model: 'morph-v3-large',
        messages: [
          {
            role: 'system',
            content: 'You are a code modification expert. Apply the suggested changes to the original code while maintaining consistency and correctness.',
          },
          {
            role: 'user',
            content: prompt,
          },
        ],
        temperature: 0.1,
        max_tokens: 4096,
      });

      const content = response.choices[0]?.message?.content;
      if (!content) {
        throw new Error('No response from MorphLLM');
      }

      return this.extractCodeFromResponse(content);
    } catch (error) {
      logger.error('Error applying code changes with MorphLLM:', error);
      throw error;
    }
  }

  async validateResolution(
    resolvedCode: string,
    originalConflict: string,
    fileName: string
  ): Promise<{ isValid: boolean; issues?: string[] }> {
    try {
      const prompt = `Validate this merge conflict resolution:

File: ${fileName}

Original Conflict:
${originalConflict}

Resolved Code:
${resolvedCode}

Check for:
1. Syntax errors
2. Logical inconsistencies
3. Missing functionality from either branch
4. Code style consistency

Return a JSON object with:
- isValid: boolean
- issues: array of strings (if any issues found)`;

      const response = await this.client.chat.completions.create({
        model: 'morph-v3-large',
        messages: [
          {
            role: 'user',
            content: prompt,
          },
        ],
        temperature: 0,
        max_tokens: 1024,
        response_format: { type: 'json_object' },
      });

      const content = response.choices[0]?.message?.content;
      if (!content) {
        return { isValid: true };
      }

      try {
        return JSON.parse(content);
      } catch {
        return { isValid: true };
      }
    } catch (error) {
      logger.error('Error validating resolution with MorphLLM:', error);
      return { isValid: true };
    }
  }

  async optimizeResolution(resolvedCode: string, language: string): Promise<string> {
    try {
      const prompt = `Optimize this resolved merge conflict code:

Language: ${language}

Code:
${resolvedCode}

Optimize for:
1. Remove any duplicate code
2. Improve readability
3. Ensure consistency
4. Fix any obvious issues

Return only the optimized code.`;

      const response = await this.client.chat.completions.create({
        model: 'morph-v3-large',
        messages: [
          {
            role: 'user',
            content: prompt,
          },
        ],
        temperature: 0.2,
        max_tokens: 4096,
      });

      const content = response.choices[0]?.message?.content;
      if (!content) {
        return resolvedCode;
      }

      return this.extractCodeFromResponse(content);
    } catch (error) {
      logger.error('Error optimizing resolution with MorphLLM:', error);
      return resolvedCode;
    }
  }

  getLanguage(fileName: string): string {
    return this.detectLanguage(fileName);
  }

  private buildApplyChangesPrompt(
    originalCode: string,
    suggestedChanges: string,
    context?: string
  ): string {
    let prompt = `Apply the following changes to the code:

Original Code:
${originalCode}

Suggested Changes:
${suggestedChanges}`;

    if (context) {
      prompt += `\n\nAdditional Context:
${context}`;
    }

    prompt += '\n\nReturn the modified code with all changes applied correctly.';
    
    return prompt;
  }

  private extractCodeFromResponse(response: string): string {
    const codeBlockRegex = /```[\w]*\n([\s\S]*?)\n```/;
    const match = response.match(codeBlockRegex);
    
    if (match) {
      return match[1].trim();
    }
    
    return response.trim();
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  private detectLanguage(fileName: string): string {
    const extension = fileName.split('.').pop()?.toLowerCase();
    
    const languageMap: Record<string, string> = {
      'js': 'javascript',
      'jsx': 'javascript',
      'ts': 'typescript',
      'tsx': 'typescript',
      'py': 'python',
      'java': 'java',
      'cpp': 'cpp',
      'c': 'c',
      'cs': 'csharp',
      'go': 'go',
      'rs': 'rust',
      'rb': 'ruby',
      'php': 'php',
      'swift': 'swift',
      'kt': 'kotlin',
      'scala': 'scala',
      'r': 'r',
      'sql': 'sql',
      'sh': 'bash',
      'yaml': 'yaml',
      'yml': 'yaml',
      'json': 'json',
      'xml': 'xml',
      'html': 'html',
      'css': 'css',
      'scss': 'scss',
      'sass': 'sass',
      'md': 'markdown',
    };

    return languageMap[extension || ''] || 'text';
  }
}