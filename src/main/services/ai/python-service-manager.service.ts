import { spawn, ChildProcess } from 'child_process';
import http from 'http';
import net from 'net';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { app } from 'electron';
import { EventEmitter } from 'events';
import {
  AiServiceHealth,
  AnalysisProgressEvent,
  AppSettings,
} from '../../../shared/types';
import { SettingsService } from '../storage/settings.service';

export class PythonServiceManager extends EventEmitter {
  private child: ChildProcess | null = null;
  private port: number;
  private authToken: string;
  private startingPromise: Promise<boolean> | null = null;
  private lastError: string | undefined;
  private activeStreams = new Map<string, http.ClientRequest>();

  constructor(
    private settingsService: SettingsService,
    private ytdlpPath: string
  ) {
    super();
    this.port = settingsService.getSettings().localAi?.servicePort || 8765;
    this.authToken = crypto.randomBytes(24).toString('hex');
  }

  getBaseUrl(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  getAuthToken(): string {
    return this.authToken;
  }

  resolvePythonExecutable(settings: AppSettings): string {
    const configured = settings.localAi?.pythonExecutable?.trim();
    if (configured && fs.existsSync(configured)) {
      return configured;
    }

    const serviceRoot = this.resolveServiceRoot();
    const candidates = [
      path.join(serviceRoot, '.venv', 'Scripts', 'python.exe'),
      path.join(process.cwd(), 'python_service', '.venv', 'Scripts', 'python.exe'),
      'C:\\Users\\Jyot\\AppData\\Local\\Programs\\Python\\Python310\\python.exe',
      'C:\\Users\\Jyot\\AppData\\Local\\Programs\\Python\\Python312\\python.exe',
      'python',
    ];
    for (const c of candidates) {
      if (c === 'python' || fs.existsSync(c)) {
        return c;
      }
    }
    return 'python';
  }

  resolveServiceRoot(): string {
    const candidates = [
      path.join(process.cwd(), 'python_service'),
      path.resolve(__dirname, '../../../../python_service'),
      path.join(process.resourcesPath || '', 'python_service'),
    ];
    for (const c of candidates) {
      if (fs.existsSync(path.join(c, 'app', 'main.py'))) {
        return c;
      }
    }
    return path.join(process.cwd(), 'python_service');
  }

  async checkHealth(): Promise<AiServiceHealth> {
    const settings = this.settingsService.getSettings();
    const ollamaUrl = settings.localAi?.ollamaBaseUrl || 'http://127.0.0.1:11434';
    const comfyUrl = settings.thumbnailGen?.comfyuiEndpoint || 'http://127.0.0.1:8188';

    try {
      const pyHealth = await this.requestJson<any>('GET', '/health', undefined, 6000);
      return {
        pythonServiceRunning: true,
        pythonPort: this.port,
        capabilities: pyHealth.capabilities,
        ollama: pyHealth.ollama,
        comfyui: pyHealth.comfyui,
      };
    } catch (err: any) {
      // Even if Python service isn't running yet, probe Ollama & ComfyUI directly
      const ollama = await this.probeSimpleHttp(`${ollamaUrl.replace(/\/$/, '')}/api/tags`, 'ollama', ollamaUrl);
      const comfyui = await this.probeSimpleHttp(`${comfyUrl.replace(/\/$/, '')}/system_stats`, 'comfyui', comfyUrl);
      return {
        pythonServiceRunning: false,
        pythonPort: this.port,
        pythonError: this.lastError || err?.message || 'Python AI service is not running.',
        ollama: { available: ollama.available, base_url: ollama.base_url || ollamaUrl, models: ollama.models, error: ollama.error },
        comfyui: { available: comfyui.available, url: comfyui.url || comfyUrl, models: comfyui.models, error: comfyui.error },
      };
    }
  }

  private async probeSimpleHttp(
    url: string,
    kind: 'ollama' | 'comfyui',
    baseTarget: string
  ): Promise<{ available: boolean; base_url?: string; url?: string; models: string[]; error?: string | null }> {
    return new Promise((resolve) => {
      try {
        const req = http.get(url, { timeout: 2500 }, (res) => {
          let body = '';
          res.on('data', (d) => (body += d.toString()));
          res.on('end', () => {
            try {
              const parsed = JSON.parse(body);
              if (kind === 'ollama') {
                const models = Array.isArray(parsed.models) ? parsed.models.map((m: any) => m.name) : [];
                resolve({ available: true, base_url: baseTarget, models, error: null });
              } else {
                resolve({ available: true, url: baseTarget, models: [], error: null });
              }
            } catch {
              resolve({ available: res.statusCode === 200, base_url: baseTarget, url: baseTarget, models: [], error: null });
            }
          });
        });
        req.on('error', (e) => {
          resolve({
            available: false,
            base_url: baseTarget,
            url: baseTarget,
            models: [],
            error: `${kind === 'ollama' ? 'Ollama' : 'ComfyUI'} unreachable: ${e.message}`,
          });
        });
        req.on('timeout', () => {
          req.destroy();
          resolve({ available: false, base_url: baseTarget, url: baseTarget, models: [], error: 'Connection timed out' });
        });
      } catch (e: any) {
        resolve({ available: false, base_url: baseTarget, url: baseTarget, models: [], error: e.message });
      }
    });
  }

  private isPortFree(port: number): Promise<boolean> {
    return new Promise((resolve) => {
      const srv = net.createServer();
      srv.once('error', () => resolve(false));
      srv.once('listening', () => {
        srv.close(() => resolve(true));
      });
      srv.listen(port, '127.0.0.1');
    });
  }

  private async pickAvailablePort(preferredPort: number): Promise<number> {
    if (await this.isPortFree(preferredPort)) {
      return preferredPort;
    }
    return new Promise((resolve, reject) => {
      const srv = net.createServer();
      srv.once('error', reject);
      srv.listen(0, '127.0.0.1', () => {
        const addr = srv.address() as net.AddressInfo;
        const freePort = addr.port;
        srv.close(() => resolve(freePort));
      });
    });
  }

  async ensureStarted(): Promise<boolean> {
    if (this.startingPromise) return this.startingPromise;

    if (this.child) {
      try {
        await this.requestJson('GET', '/ping', undefined, 3000);
        return true;
      } catch {
        // Child died or stopped responding; clean it up before respawning
        try {
          this.child.kill('SIGTERM');
        } catch {}
        this.child = null;
      }
    }

    this.startingPromise = (async () => {
      const settings = this.settingsService.getSettings();
      const preferredPort = settings.localAi?.servicePort || 8765;
      this.port = await this.pickAvailablePort(preferredPort);
      const pythonExe = this.resolvePythonExecutable(settings);
      const serviceRoot = this.resolveServiceRoot();
      const userDataDir = app ? app.getPath('userData') : path.join(process.cwd(), '.data');
      const aiDataDir = path.join(userDataDir, 'ai_workspace');
      fs.mkdirSync(aiDataDir, { recursive: true });

      const env: NodeJS.ProcessEnv = {
        ...process.env,
        YT_AI_PORT: String(this.port),
        YT_AI_DATA_DIR: aiDataDir,
        YT_AI_AUTH_TOKEN: this.authToken,
        YTDLP_PATH: this.ytdlpPath,
        FFMPEG_PATH: 'ffmpeg',
        FFPROBE_PATH: 'ffprobe',
        OLLAMA_BASE_URL: settings.localAi?.ollamaBaseUrl || 'http://127.0.0.1:11434',
        COMFYUI_URL: settings.thumbnailGen?.comfyuiEndpoint || 'http://127.0.0.1:8188',
        PRIMARY_LLM_MODEL: settings.localAi?.primaryReasoningModel || 'qwen3.5:35b-a3b',
        SECONDARY_LLM_MODEL: settings.localAi?.secondaryReasoningModel || 'qwen3:14b',
        EMBEDDING_MODEL: settings.localAi?.embeddingModel || 'nomic-embed-text:latest',
        PYTHONUNBUFFERED: '1',
      };

      this.lastError = undefined;
      this.child = spawn(
        pythonExe,
        ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', String(this.port)],
        { cwd: serviceRoot, env }
      );

      this.child.stdout?.on('data', (d) => {
        console.log(`[PythonAI] ${d.toString().trim()}`);
      });
      this.child.stderr?.on('data', (d) => {
        const msg = d.toString().trim();
        console.warn(`[PythonAI stderr] ${msg}`);
        if (msg.includes('No module named')) {
          this.lastError = `${msg}. Install dependencies via: pip install -r python_service/requirements.txt`;
        } else if (msg.includes('Errno 10048') || msg.includes('address already in use')) {
          this.lastError = `Port ${this.port} is already in use by another process.`;
        }
      });
      this.child.on('exit', (code) => {
        console.log(`[PythonAI] exited with code ${code}`);
        this.child = null;
      });

      // Wait up to 20 seconds for fast /ping endpoint
      const deadline = Date.now() + 20000;
      while (Date.now() < deadline) {
        if (!this.child) break;
        try {
          await this.requestJson('GET', '/ping', undefined, 1500);
          this.startingPromise = null;
          return true;
        } catch {
          await new Promise((r) => setTimeout(r, 300));
        }
      }
      this.startingPromise = null;
      if (!this.lastError) {
        this.lastError =
          'Local Python AI service failed to start. Ensure uvicorn and python_service/requirements.txt are installed.';
      }
      return false;
    })();

    return this.startingPromise;
  }

  stop(): void {
    for (const req of this.activeStreams.values()) {
      try {
        req.destroy();
      } catch {}
    }
    this.activeStreams.clear();
    if (this.child) {
      try {
        this.child.kill('SIGTERM');
      } catch {}
      this.child = null;
    }
  }

  requestJson<T = any>(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    apiPath: string,
    body?: any,
    timeoutMs = 30000
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const payload = body !== undefined ? JSON.stringify(body) : undefined;
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: this.port,
          path: apiPath,
          method,
          timeout: timeoutMs,
          headers: {
            'Content-Type': 'application/json',
            'x-ai-token': this.authToken,
            ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
          },
        },
        (res) => {
          let raw = '';
          res.on('data', (chunk) => (raw += chunk.toString()));
          res.on('end', () => {
            if ((res.statusCode || 500) >= 400) {
              try {
                const errObj = JSON.parse(raw);
                return reject(new Error(errObj.detail || errObj.error || `HTTP ${res.statusCode}`));
              } catch {
                return reject(new Error(raw || `HTTP ${res.statusCode}`));
              }
            }
            try {
              resolve(raw ? JSON.parse(raw) : ({} as T));
            } catch (e: any) {
              reject(new Error(`Invalid JSON from Python AI service: ${e.message}`));
            }
          });
        }
      );

      req.on('error', (err) => reject(err));
      req.on('timeout', () => {
        req.destroy();
        reject(new Error(`Python AI service request timed out (${apiPath})`));
      });
      if (payload) req.write(payload);
      req.end();
    });
  }

  subscribeJobEvents(
    jobId: string,
    onProgress: (ev: AnalysisProgressEvent) => void,
    onDone?: () => void
  ): void {
    const existing = this.activeStreams.get(jobId);
    if (existing) {
      try {
        existing.destroy();
      } catch {}
    }

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: this.port,
        path: `/jobs/${encodeURIComponent(jobId)}/events`,
        method: 'GET',
        headers: {
          Accept: 'text/event-stream',
          'x-ai-token': this.authToken,
        },
      },
      (res) => {
        let buffer = '';
        res.on('data', (chunk) => {
          buffer += chunk.toString();
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';
          for (const frame of frames) {
            for (const line of frame.split('\n')) {
              if (line.startsWith('data:')) {
                const jsonStr = line.slice(5).trim();
                if (!jsonStr) continue;
                try {
                  const ev = JSON.parse(jsonStr) as AnalysisProgressEvent;
                  onProgress(ev);
                } catch {}
              }
            }
          }
        });
        res.on('end', () => {
          this.activeStreams.delete(jobId);
          onDone?.();
        });
      }
    );

    req.on('error', () => {
      this.activeStreams.delete(jobId);
    });
    req.end();
    this.activeStreams.set(jobId, req);
  }
}
