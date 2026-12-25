import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const distDir = path.join(projectRoot, 'dist');
const distIndexPath = path.join(distDir, 'index.html');

const APP_ID = 'math-viz-studio';
const HEALTH_PATH = '/__math_viz_health';
const HOST = '127.0.0.1';
const DEFAULT_PORT = 4179;
const MAX_PORT_SCAN = 50;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
};

function parseArgs(argv) {
  let port = Number.parseInt(process.env.MATHVIZ_PORT ?? '', 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    port = DEFAULT_PORT;
  }
  let noOpen = process.env.MATHVIZ_NO_OPEN === '1';

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--no-open') {
      noOpen = true;
    } else if (arg === '--port' && i + 1 < argv.length) {
      const parsed = Number.parseInt(argv[i + 1], 10);
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535) {
        port = parsed;
      }
      i += 1;
    }
  }

  return { port, noOpen };
}

function ensureDistBuilt() {
  if (fs.existsSync(distIndexPath)) return;

  console.log('未检测到 dist/index.html，正在自动执行本地构建 (npm run build)...');
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const result = spawnSync(npmCmd, ['run', 'build'], {
    cwd: projectRoot,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });

  if (result.status !== 0 || !fs.existsSync(distIndexPath)) {
    throw new Error(`自动构建失败（退出码 ${result.status ?? '未知'}），请先排查构建错误。`);
  }
}

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      const child = spawn('cmd.exe', ['/c', 'start', '""', url], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      child.unref();
    } else if (process.platform === 'darwin') {
      const child = spawn('open', [url], { detached: true, stdio: 'ignore' });
      child.unref();
    } else {
      const child = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
      child.unref();
    }
  } catch (err) {
    console.warn(`自动打开浏览器失败，请手动访问: ${url}`, err instanceof Error ? err.message : err);
  }
}

function checkHealth(port) {
  return new Promise((resolve) => {
    const req = http.get(
      {
        hostname: HOST,
        port,
        path: HEALTH_PATH,
        timeout: 500,
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          resolve(false);
          return;
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(body);
            resolve(parsed && parsed.ok === true && parsed.app === APP_ID);
          } catch {
            resolve(false);
          }
        });
      },
    );

    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.on('error', () => {
      resolve(false);
    });
  });
}

function resolveSafeStaticPath(requestPathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(requestPathname);
  } catch {
    return null;
  }

  const normalized = path.posix.normalize(decoded);
  const relative = normalized.replace(/^\/+/, '');
  const resolved = path.resolve(distDir, relative);
  const distPrefix = distDir.endsWith(path.sep) ? distDir : `${distDir}${path.sep}`;

  if (resolved !== distDir && !resolved.startsWith(distPrefix)) {
    return null;
  }
  return resolved;
}

function createStaticServer(getActivePort) {
  return http.createServer((req, res) => {
    const method = req.method ?? 'GET';
    const rawUrl = req.url ?? '/';
    const url = new URL(rawUrl, `http://${HOST}`);
    const pathname = url.pathname;

    if (pathname === HEALTH_PATH) {
      const payload = JSON.stringify({
        ok: true,
        app: APP_ID,
        port: getActivePort(),
        pid: process.pid,
      });
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Length': Buffer.byteLength(payload),
      });
      if (method === 'HEAD') {
        res.end();
      } else {
        res.end(payload);
      }
      return;
    }

    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    const safeTarget = resolveSafeStaticPath(pathname);
    if (!safeTarget) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    let filePath = safeTarget;
    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    const isFileReady = fs.existsSync(filePath) && fs.statSync(filePath).isFile();

    if (!isFileReady) {
      // Static assets with known extensions must return 404 rather than HTML fallback
      if (ext && ext !== '.html') {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      filePath = distIndexPath;
    }

    const finalExt = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[finalExt] ?? 'application/octet-stream';
    const isHtml = finalExt === '.html';
    const isHashedAsset = pathname.startsWith('/assets/') && !isHtml;

    try {
      const stat = fs.statSync(filePath);
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': stat.size,
        'Cache-Control': isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      });
      if (method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(filePath);
      stream.on('error', () => {
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        }
        res.end('Internal Server Error');
      });
      stream.pipe(res);
    } catch {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal Server Error');
    }
  });
}

function tryListen(server, port) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, HOST);
  });
}

async function main() {
  const { port: startPort, noOpen } = parseArgs(process.argv.slice(2));
  ensureDistBuilt();

  let activePort = startPort;
  const server = createStaticServer(() => activePort);

  let bound = false;
  for (let offset = 0; offset <= MAX_PORT_SCAN; offset++) {
    const candidatePort = startPort + offset;
    try {
      await tryListen(server, candidatePort);
      activePort = candidatePort;
      bound = true;
      break;
    } catch (err) {
      const code = err && typeof err === 'object' ? err.code : undefined;
      if (code !== 'EADDRINUSE' && code !== 'EACCES') {
        throw err;
      }
      const isOurs = await checkHealth(candidatePort);
      if (isOurs) {
        const runningUrl = `http://${HOST}:${candidatePort}`;
        console.log(`检测到 MathViz Studio 已在 ${runningUrl} 运行，正在直接打开浏览器...`);
        if (!noOpen) {
          openBrowser(runningUrl);
        }
        return;
      }
      console.log(`端口 ${candidatePort} 已被其他程序占用，正在尝试顺延至 ${candidatePort + 1}...`);
    }
  }

  if (!bound) {
    throw new Error(`在端口 ${startPort} ~ ${startPort + MAX_PORT_SCAN} 范围内未找到可用端口。`);
  }

  const appUrl = `http://${HOST}:${activePort}`;
  console.log('======================================================');
  console.log('  MathViz Studio 全学段数学交互可视化平台（离线模式）');
  console.log(`  服务地址: ${appUrl}`);
  console.log(`  健康检查: ${appUrl}${HEALTH_PATH}`);
  console.log('  关闭此窗口即可安全停止本地服务。');
  console.log('======================================================');

  if (!noOpen) {
    openBrowser(appUrl);
  }

  const shutdown = () => {
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[MathViz 启动失败]', err instanceof Error ? err.message : err);
  process.exit(1);
});
