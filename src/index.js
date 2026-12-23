import http from 'node:http';

const serviceName = 'whatsapp-data-service';
const nodeEnv = process.env.NODE_ENV ?? 'development';
const port = Number(process.env.PORT ?? 3000);

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(
    JSON.stringify({
      service: serviceName,
      status: 'ok',
      env: nodeEnv,
      path: req.url,
    })
  );
});

server.listen(port, () => {
  console.log(`${serviceName} running in ${nodeEnv} mode at http://localhost:${port}`);
  console.log('Press Ctrl+C to exit.');
});

const shutdown = (signal) => {
  console.log(`\nReceived ${signal}, shutting down...`);
  server.close(() => {
    console.log('Server closed.');
    process.exit(0);
  });
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
