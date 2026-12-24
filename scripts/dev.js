import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const nodemonBin = path.join(rootDir, 'node_modules', 'nodemon', 'bin', 'nodemon.js');

const phpPort = process.env.PHP_PORT ?? '8000';
const children = [];
let shuttingDown = false;

function prefixStream(stream, label, target) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.length > 0) {
        target.write(`[${label}] ${line}\n`);
      }
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) {
      target.write(`[${label}] ${buffer}\n`);
    }
  });
}

function stopAll(exitCode = 0) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;

  for (const child of children) {
    if (child.exitCode === null && !child.killed) {
      child.kill('SIGTERM');
    }
  }

  setTimeout(() => process.exit(exitCode), 300).unref();
}

function startProcess(label, command, args) {
  const child = spawn(command, args, {
    cwd: rootDir,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  children.push(child);
  prefixStream(child.stdout, label, process.stdout);
  prefixStream(child.stderr, label, process.stderr);

  child.on('error', (err) => {
    process.stderr.write(`[${label}] Failed to start: ${err.message}\n`);
    stopAll(1);
  });

  child.on('exit', (code) => {
    if (!shuttingDown) {
      process.stdout.write(`[${label}] Exited with code ${code ?? 0}\n`);
      stopAll(code ?? 0);
    }
  });
}

process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));

startProcess('api', process.execPath, [nodemonBin]);
startProcess('php', 'php', ['-S', `localhost:${phpPort}`, '-t', 'public']);

