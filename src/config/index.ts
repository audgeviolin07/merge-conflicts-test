import dotenv from 'dotenv';
import { readFileSync } from 'fs';

dotenv.config();

export const config = {
  github: {
    appId: parseInt(process.env.GITHUB_APP_ID || '0'),
    privateKey: process.env.GITHUB_PRIVATE_KEY_PATH 
      ? readFileSync(process.env.GITHUB_PRIVATE_KEY_PATH, 'utf8')
      : '',
    webhookSecret: process.env.GITHUB_WEBHOOK_SECRET || '',
  },
  anthropic: {
    apiKey: process.env.ANTHROPIC_API_KEY || '',
  },
  morphLLM: {
    apiKey: process.env.MORPHLLM_API_KEY || '',
    baseUrl: process.env.MORPHLLM_BASE_URL || 'https://api.morphllm.com/v1',
  },
  server: {
    port: parseInt(process.env.PORT || '3000'),
    nodeEnv: process.env.NODE_ENV || 'development',
  },
  logging: {
    level: process.env.LOG_LEVEL || 'info',
  },
};

export function validateConfig(): void {
  const required = [
    { key: 'GITHUB_APP_ID', value: config.github.appId },
    { key: 'GITHUB_PRIVATE_KEY', value: config.github.privateKey },
    { key: 'GITHUB_WEBHOOK_SECRET', value: config.github.webhookSecret },
    { key: 'ANTHROPIC_API_KEY', value: config.anthropic.apiKey },
    { key: 'MORPHLLM_API_KEY', value: config.morphLLM.apiKey },
  ];

  const missing = required.filter(r => !r.value);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.map(m => m.key).join(', ')}`);
  }
}