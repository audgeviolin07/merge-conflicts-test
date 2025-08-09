import express from 'express';
import { config, validateConfig } from './config';
import { WebhookHandler } from './webhooks/handler';
import logger from './utils/logger';

async function startServer() {
  try {
    validateConfig();
    
    const app = express();
    const webhookHandler = new WebhookHandler(config.github.webhookSecret);

    app.use(express.json());
    
    app.get('/health', (_, res) => {
      res.json({ status: 'healthy', timestamp: new Date().toISOString() });
    });

    app.post('/webhook', async (req, res) => {
      const signature = req.headers['x-hub-signature-256'] as string;
      
      if (!signature) {
        logger.warn('Webhook request without signature');
        res.status(401).json({ error: 'Missing signature' });
        return;
      }

      try {
        await webhookHandler.verifyAndHandle(signature, JSON.stringify(req.body));
        res.status(200).json({ status: 'success' });
      } catch (error) {
        logger.error('Webhook handling error:', error);
        res.status(400).json({ error: 'Webhook processing failed' });
      }
    });

    app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      logger.error('Unhandled error:', err);
      res.status(500).json({ error: 'Internal server error' });
    });

    const server = app.listen(config.server.port, () => {
      logger.info(`GitHub Merge Conflict Bot running on port ${config.server.port}`);
      logger.info(`Webhook endpoint: http://localhost:${config.server.port}/webhook`);
      logger.info(`Health check: http://localhost:${config.server.port}/health`);
    });

    process.on('SIGTERM', () => {
      logger.info('SIGTERM received, shutting down gracefully');
      server.close(() => {
        logger.info('Server closed');
        process.exit(0);
      });
    });

    process.on('SIGINT', () => {
      logger.info('SIGINT received, shutting down gracefully');
      server.close(() => {
        logger.info('Server closed');
        process.exit(0);
      });
    });

  } catch (error) {
    logger.error('Failed to start server:', error);
    process.exit(1);
  }
}

startServer().catch((error) => {
  logger.error('Startup error:', error);
  process.exit(1);
});