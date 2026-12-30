import { createAppServer } from './app.js';
import { closeDatabase, initDatabase } from './config/database.js';
import { config } from './config/env.js';
import { shutdownWhatsApp } from './services/whatsapp.service.js';

const server = createAppServer();

async function startServer() {
  await initDatabase();

  server.listen(config.port, () => {
    console.log(
      `${config.serviceName} running in ${config.nodeEnv} mode at http://localhost:${config.port}`
    );
    console.log('Press Ctrl+C to exit.');
  });
}

const shutdown = async (signal) => {
  console.log(`\nReceived ${signal}, shutting down...`);
  await shutdownWhatsApp();
  await closeDatabase();
  server.close(() => {
    console.log('Server closed.');
    process.exit(0);
  });
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

startServer();
