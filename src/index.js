import http from 'node:http';
import { connectWhatsApp, getStatus, logoutWhatsApp, shutdownWhatsApp } from './whatsapp.js';

const serviceName = 'whatsapp-data-service';
const nodeEnv = process.env.NODE_ENV ?? 'development';
const port = Number(process.env.PORT ?? 3001);

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

const sendJson = (res, statusCode, payload) => {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    ...corsHeaders,
  });
  res.end(JSON.stringify(payload));
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${port}`);
  const { pathname } = url;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders);
    res.end();
    return;
  }

  if (req.method === 'GET' && (pathname === '/' || pathname === '/health')) {
    sendJson(res, 200, {
      service: serviceName,
      status: 'ok',
      env: nodeEnv,
      path: pathname,
    });
    return;
  }

  if (req.method === 'GET' && pathname === '/api/whatsapp/status') {
    sendJson(res, 200, getStatus());
    return;
  }

  if (req.method === 'POST' && pathname === '/api/whatsapp/connect') {
    const state = await connectWhatsApp();
    const httpCode = state.status === 'error' ? 500 : 200;
    sendJson(res, httpCode, state);
    return;
  }

  if (req.method === 'POST' && pathname === '/api/whatsapp/logout') {
    const state = await logoutWhatsApp();
    const httpCode = state.status === 'error' ? 500 : 200;
    sendJson(res, httpCode, state);
    return;
  }

  sendJson(res, 404, {
    error: 'Not found',
    path: pathname,
  });
});

server.listen(port, () => {
  console.log(`${serviceName} running in ${nodeEnv} mode at http://localhost:${port}`);
  console.log('Press Ctrl+C to exit.');
});

const shutdown = async (signal) => {
  console.log(`\nReceived ${signal}, shutting down...`);
  await shutdownWhatsApp();
  server.close(() => {
    console.log('Server closed.');
    process.exit(0);
  });
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
