import dotenv from 'dotenv';
import { readFileSync, existsSync } from 'fs';

dotenv.config();

const loadPrivateKey = (): string => {
  const keyPath = process.env.GITHUB_PRIVATE_KEY_PATH;
  if (!keyPath) return '';
  
  if (existsSync(keyPath)) {
    return readFileSync(keyPath, 'utf8');
  }
  
  console.warn(`Private key file not found at ${keyPath}`);
  return '';
};

export const config = {
  freestyle: {
    apiKey: process.env.FREESTYLE_API_KEY || '',
    baseUrl: process.env.FREESTYLE_BASE_URL || 'https://api.freestyle.sh',
    webhookSecret: process.env.FREESTYLE_WEBHOOK_SECRET || '',
  },
  github: {
    appId: parseInt(process.env.GITHUB_APP_ID || '0'),
    privateKey: loadPrivateKey(),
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
    { key: 'FREESTYLE_API_KEY', value: config.freestyle.apiKey },
    { key: 'ANTHROPIC_API_KEY', value: config.anthropic.apiKey },
    { key: 'MORPHLLM_API_KEY', value: config.morphLLM.apiKey },
  ];

  const optional = [
    { key: 'GITHUB_APP_ID', value: config.github.appId },
    { key: 'GITHUB_PRIVATE_KEY', value: config.github.privateKey },
    { key: 'GITHUB_WEBHOOK_SECRET', value: config.github.webhookSecret },
  ];

  const missing = required.filter(r => !r.value);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.map(m => m.key).join(', ')}`);
  }

  const missingOptional = optional.filter(o => !o.value);
  if (missingOptional.length > 0) {
    console.warn(`Optional environment variables not set: ${missingOptional.map(m => m.key).join(', ')}`);
  }
}