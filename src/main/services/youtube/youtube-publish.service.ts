import http from 'http';
import https from 'https';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { EventEmitter } from 'events';
import { app, shell } from 'electron';
import {
  YouTubeChannelInfo,
  YouTubePlaylistInfo,
  YouTubePublishRequest,
  YouTubeUploadRecord,
} from '../../../shared/types';
import { DatabaseService } from '../storage/database.service';
import { SettingsService } from '../storage/settings.service';
import { ExportQueueService } from '../export/export-queue.service';

type StoredOAuthTokens = {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  scope: string;
};

const YOUTUBE_SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/youtube.force-ssl',
].join(' ');

export class YouTubePublishService extends EventEmitter {
  private tokenPath: string;
  private tokens: StoredOAuthTokens | null = null;

  constructor(
    private settingsService: SettingsService,
    private dbService: DatabaseService,
    private exportQueueService: ExportQueueService,
    customTokenPath?: string
  ) {
    super();
    if (customTokenPath) {
      this.tokenPath = customTokenPath;
    } else {
      const userDataDir = app ? app.getPath('userData') : path.join(process.cwd(), '.data');
      fs.mkdirSync(userDataDir, { recursive: true });
      this.tokenPath = path.join(userDataDir, 'youtube_oauth_tokens.json');
    }
    this.loadTokens();
  }

  private loadTokens(): void {
    try {
      if (fs.existsSync(this.tokenPath)) {
        this.tokens = JSON.parse(fs.readFileSync(this.tokenPath, 'utf-8'));
      }
    } catch {
      this.tokens = null;
    }
  }

  private saveTokens(tokens: StoredOAuthTokens | null): void {
    this.tokens = tokens;
    try {
      if (tokens) {
        fs.writeFileSync(this.tokenPath, JSON.stringify(tokens, null, 2), 'utf-8');
      } else if (fs.existsSync(this.tokenPath)) {
        fs.unlinkSync(this.tokenPath);
      }
    } catch (err) {
      console.error('[YouTubePublish] Failed persisting OAuth tokens:', err);
    }
  }

  private getOAuthCredentials(): { clientId: string; clientSecret: string } {
    const settings = this.settingsService.getSettings();
    const clientId =
      settings.youtubeOAuth?.clientId?.trim() || process.env.YOUTUBE_OAUTH_CLIENT_ID || '';
    const clientSecret =
      settings.youtubeOAuth?.clientSecret?.trim() || process.env.YOUTUBE_OAUTH_CLIENT_SECRET || '';
    return { clientId, clientSecret };
  }

  async getStatus(): Promise<{
    connected: boolean;
    clientIdConfigured: boolean;
    channels: YouTubeChannelInfo[];
  }> {
    const { clientId } = this.getOAuthCredentials();
    const channels = await this.dbService.getYouTubeChannels();
    return {
      connected: Boolean(this.tokens?.accessToken),
      clientIdConfigured: Boolean(clientId),
      channels,
    };
  }

  async connectOAuth(overrideClientId?: string, overrideClientSecret?: string): Promise<{
    connected: boolean;
    channels: YouTubeChannelInfo[];
  }> {
    const settings = this.settingsService.getSettings();
    if (overrideClientId !== undefined || overrideClientSecret !== undefined) {
      this.settingsService.updateSettings({
        youtubeOAuth: {
          clientId: overrideClientId ?? settings.youtubeOAuth?.clientId ?? '',
          clientSecret: overrideClientSecret ?? settings.youtubeOAuth?.clientSecret ?? '',
        },
      });
    }

    const { clientId, clientSecret } = this.getOAuthCredentials();
    if (!clientId) {
      throw new Error(
        'YouTube OAuth Client ID is not configured. Add your Desktop OAuth Client ID in Settings > YouTube Publishing.'
      );
    }

    const codeVerifier = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = crypto
      .createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');
    const state = crypto.randomBytes(16).toString('hex');

    const code = await new Promise<string>((resolve, reject) => {
      const server = http.createServer((req, res) => {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        if (reqUrl.pathname !== '/oauth2callback') {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const errParam = reqUrl.searchParams.get('error');
        const authCode = reqUrl.searchParams.get('code');
        const retState = reqUrl.searchParams.get('state');

        if (errParam) {
          res.writeHead(400, { 'Content-Type': 'text/html' });
          res.end('<h3>YouTube Authorization Declined</h3><p>You may close this tab.</p>');
          server.close();
          reject(new Error(`OAuth failed: ${errParam}`));
          return;
        }
        if (!authCode || retState !== state) {
          res.writeHead(400, { 'Content-Type': 'text/html' });
          res.end('<h3>Invalid OAuth Callback</h3>');
          server.close();
          reject(new Error('Invalid OAuth state or missing code'));
          return;
        }

        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(
          '<h3>YouTube Connected!</h3><p>Authorization complete. You can close this window and return to YouTube Clips Cutter.</p>'
        );
        server.close();
        resolve(authCode);
      });

      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        const redirectUri = `http://127.0.0.1:${addr.port}/oauth2callback`;
        const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        authUrl.searchParams.set('client_id', clientId);
        authUrl.searchParams.set('redirect_uri', redirectUri);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('scope', YOUTUBE_SCOPES);
        authUrl.searchParams.set('access_type', 'offline');
        authUrl.searchParams.set('prompt', 'consent');
        authUrl.searchParams.set('state', state);
        authUrl.searchParams.set('code_challenge', codeChallenge);
        authUrl.searchParams.set('code_challenge_method', 'S256');

        // Store redirectUri on server instance for token exchange
        (server as any).__redirectUri = redirectUri;
        shell.openExternal(authUrl.toString()).catch((e) => {
          server.close();
          reject(e);
        });
      });

      const timer = setTimeout(() => {
        server.close();
        reject(new Error('YouTube OAuth sign-in timed out after 3 minutes.'));
      }, 180000);
      server.on('close', () => clearTimeout(timer));

      // Attach redirectUri getter
      server.on('request', (req) => {
        if (req.url?.startsWith('/oauth2callback')) {
          (this as any).__lastRedirectUri = (server as any).__redirectUri;
        }
      });
    });

    const redirectUri = (this as any).__lastRedirectUri as string;
    const tokenParams = new URLSearchParams({
      code,
      client_id: clientId,
      ...(clientSecret ? { client_secret: clientSecret } : {}),
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: codeVerifier,
    });

    const tokenRes = await this.httpRequest<any>(
      'POST',
      'https://oauth2.googleapis.com/token',
      { 'Content-Type': 'application/x-www-form-urlencoded' },
      tokenParams.toString()
    );

    this.saveTokens({
      accessToken: tokenRes.access_token,
      refreshToken: tokenRes.refresh_token,
      expiresAt: Date.now() + (Number(tokenRes.expires_in) || 3600) * 1000,
      scope: tokenRes.scope || YOUTUBE_SCOPES,
    });

    const channels = await this.fetchChannels();
    return { connected: true, channels };
  }

  async disconnect(): Promise<boolean> {
    if (this.tokens?.accessToken) {
      try {
        await this.httpRequest(
          'POST',
          `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(this.tokens.accessToken)}`,
          { 'Content-Type': 'application/x-www-form-urlencoded' },
          ''
        );
      } catch {}
    }
    this.saveTokens(null);
    return true;
  }

  private async ensureAccessToken(): Promise<string> {
    if (!this.tokens?.accessToken) {
      throw new Error('Not authenticated with YouTube. Connect your YouTube account first.');
    }
    if (Date.now() < this.tokens.expiresAt - 60_000) {
      return this.tokens.accessToken;
    }
    if (!this.tokens.refreshToken) {
      throw new Error('YouTube session expired and no refresh token is stored. Please reconnect.');
    }

    const { clientId, clientSecret } = this.getOAuthCredentials();
    const params = new URLSearchParams({
      client_id: clientId,
      ...(clientSecret ? { client_secret: clientSecret } : {}),
      refresh_token: this.tokens.refreshToken,
      grant_type: 'refresh_token',
    });

    const refreshed = await this.httpRequest<any>(
      'POST',
      'https://oauth2.googleapis.com/token',
      { 'Content-Type': 'application/x-www-form-urlencoded' },
      params.toString()
    );

    this.saveTokens({
      ...this.tokens,
      accessToken: refreshed.access_token,
      expiresAt: Date.now() + (Number(refreshed.expires_in) || 3600) * 1000,
    });
    return refreshed.access_token;
  }

  async fetchChannels(): Promise<YouTubeChannelInfo[]> {
    const token = await this.ensureAccessToken();
    const data = await this.httpRequest<any>(
      'GET',
      'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true',
      { Authorization: `Bearer ${token}` }
    );
    const channels: YouTubeChannelInfo[] = (data.items || []).map((item: any) => ({
      id: item.id,
      title: item.snippet?.title || 'YouTube Channel',
      customUrl: item.snippet?.customUrl,
      thumbnailUrl: item.snippet?.thumbnails?.default?.url,
      subscriberCount: item.statistics?.subscriberCount,
    }));
    await this.dbService.saveYouTubeChannels(channels);
    return channels;
  }

  async fetchPlaylists(): Promise<YouTubePlaylistInfo[]> {
    const token = await this.ensureAccessToken();
    const data = await this.httpRequest<any>(
      'GET',
      'https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails&mine=true&maxResults=50',
      { Authorization: `Bearer ${token}` }
    );
    return (data.items || []).map((p: any) => ({
      id: p.id,
      title: p.snippet?.title || 'Untitled Playlist',
      itemCount: p.contentDetails?.itemCount,
    }));
  }

  async fetchChannelRecentThumbnails(channelId: string): Promise<{
    channelTitle: string;
    thumbnailUrls: string[];
  }> {
    const token = await this.ensureAccessToken();
    const chData = await this.httpRequest<any>(
      'GET',
      `https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails&id=${encodeURIComponent(channelId)}`,
      { Authorization: `Bearer ${token}` }
    );
    const channel = chData.items?.[0];
    if (!channel) return { channelTitle: '', thumbnailUrls: [] };

    const uploadsPlaylistId = channel.contentDetails?.relatedPlaylists?.uploads;
    if (!uploadsPlaylistId) {
      return { channelTitle: channel.snippet?.title || '', thumbnailUrls: [] };
    }

    const plData = await this.httpRequest<any>(
      'GET',
      `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&playlistId=${encodeURIComponent(uploadsPlaylistId)}&maxResults=8`,
      { Authorization: `Bearer ${token}` }
    );
    const urls: string[] = [];
    for (const item of plData.items || []) {
      const thumbs = item.snippet?.thumbnails;
      const best = thumbs?.maxres?.url || thumbs?.high?.url || thumbs?.medium?.url;
      if (best) urls.push(best);
    }
    return { channelTitle: channel.snippet?.title || '', thumbnailUrls: urls };
  }

  async publishClip(req: YouTubePublishRequest): Promise<YouTubeUploadRecord> {
    const items = await this.exportQueueService.listItems();
    const queueItem = items.find((i) => i.id === req.queueItemId);
    if (!queueItem || !queueItem.exportedFilePath || !fs.existsSync(queueItem.exportedFilePath)) {
      throw new Error('Clip must be exported before publishing to YouTube.');
    }

    const token = await this.ensureAccessToken();
    const filePath = queueItem.exportedFilePath;
    const totalBytes = fs.statSync(filePath).size;
    const existingUpload = await this.dbService.getYouTubeUploadByQueueItem(req.queueItemId);
    const uploadId = existingUpload?.id || `ytup_${Date.now()}`;

    const record: YouTubeUploadRecord = {
      id: uploadId,
      queueItemId: req.queueItemId,
      channelId: req.channelId,
      status: 'uploading',
      bytesUploaded: 0,
      totalBytes,
      percent: 0,
      resumableSessionUri: existingUpload?.resumableSessionUri,
      updatedAt: new Date().toISOString(),
    };
    await this.dbService.upsertYouTubeUpload(record);
    await this.exportQueueService.updateItem(req.queueItemId, {
      uploadStatus: 'uploading',
      uploadProgressPercent: 0,
    });
    this.emit('progress', record);

    try {
      // 1. Create or reuse resumable upload session URI
      let sessionUri = record.resumableSessionUri;
      if (!sessionUri) {
        const snippetBody = {
          snippet: {
            title: req.title.slice(0, 100),
            description: req.description,
            tags: req.tags,
            categoryId: req.categoryId || '20',
          },
          status: {
            privacyStatus: req.privacyStatus,
            selfDeclaredMadeForKids: req.madeForKids,
            embeddable: req.allowEmbedding,
            license: req.license,
            // Only mark altered/synthetic when user explicitly confirms synthetic visuals/audio
            containsSyntheticMedia: Boolean(req.containsSyntheticMedia),
          },
        };

        sessionUri = await this.initiateResumableSession(
          token,
          snippetBody,
          totalBytes,
          req.notifySubscribers
        );
        record.resumableSessionUri = sessionUri;
        await this.dbService.upsertYouTubeUpload(record);
      }

      // 2. Upload file in 8 MB resumable chunks
      const videoResponse = await this.uploadFileResumable(
        sessionUri,
        filePath,
        totalBytes,
        async (bytesUploaded) => {
          record.bytesUploaded = bytesUploaded;
          record.percent = Math.min(99, Math.round((bytesUploaded / totalBytes) * 100));
          record.updatedAt = new Date().toISOString();
          await this.dbService.upsertYouTubeUpload(record);
          await this.exportQueueService.updateItem(req.queueItemId, {
            uploadProgressPercent: record.percent,
          });
          this.emit('progress', { ...record });
        }
      );

      const youtubeVideoId = videoResponse?.id;
      if (!youtubeVideoId) {
        throw new Error('YouTube did not return a confirmed video ID after upload.');
      }

      // 3. Upload custom thumbnail if selected
      if (req.thumbnailPath && fs.existsSync(req.thumbnailPath)) {
        await this.uploadThumbnail(token, youtubeVideoId, req.thumbnailPath);
      }

      // 4. Add to playlist if selected
      if (req.playlistId) {
        await this.addToPlaylist(token, req.playlistId, youtubeVideoId);
      }

      const youtubeUrl = `https://www.youtube.com/watch?v=${youtubeVideoId}`;
      record.status = 'completed';
      record.youtubeVideoId = youtubeVideoId;
      record.youtubeUrl = youtubeUrl;
      record.bytesUploaded = totalBytes;
      record.percent = 100;
      record.updatedAt = new Date().toISOString();
      await this.dbService.upsertYouTubeUpload(record);

      await this.exportQueueService.updateItem(req.queueItemId, {
        status: 'Uploaded',
        youtubeVideoId,
        youtubeUrl,
        uploadStatus: 'completed',
        uploadProgressPercent: 100,
      });
      this.emit('progress', { ...record });
      return record;
    } catch (err: any) {
      record.status = 'failed';
      record.error = err.message || 'YouTube upload failed';
      record.updatedAt = new Date().toISOString();
      await this.dbService.upsertYouTubeUpload(record);
      await this.exportQueueService.updateItem(req.queueItemId, {
        uploadStatus: 'failed',
        error: record.error,
      });
      this.emit('progress', { ...record });
      throw err;
    }
  }

  private initiateResumableSession(
    token: string,
    metadataBody: any,
    totalBytes: number,
    notifySubscribers: boolean
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      const jsonStr = JSON.stringify(metadataBody);
      const url = `https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status&notifySubscribers=${notifySubscribers ? 'true' : 'false'}`;
      const parsed = new URL(url);
      const req = https.request(
        {
          hostname: parsed.hostname,
          path: parsed.pathname + parsed.search,
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json; charset=UTF-8',
            'Content-Length': Buffer.byteLength(jsonStr),
            'X-Upload-Content-Length': String(totalBytes),
            'X-Upload-Content-Type': 'video/*',
          },
        },
        (res) => {
          let body = '';
          res.on('data', (d) => (body += d.toString()));
          res.on('end', () => {
            const location = res.headers.location;
            if ((res.statusCode === 200 || res.statusCode === 201) && location) {
              resolve(location);
            } else {
              reject(new Error(`Failed to start resumable upload (${res.statusCode}): ${body}`));
            }
          });
        }
      );
      req.on('error', reject);
      req.write(jsonStr);
      req.end();
    });
  }

  private async uploadFileResumable(
    sessionUri: string,
    filePath: string,
    totalBytes: number,
    onProgress: (bytesUploaded: number) => Promise<void>
  ): Promise<any> {
    const chunkSize = 8 * 1024 * 1024; // 8 MB chunks
    let offset = 0;

    const fd = fs.openSync(filePath, 'r');
    try {
      while (offset < totalBytes) {
        const end = Math.min(totalBytes - 1, offset + chunkSize - 1);
        const len = end - offset + 1;
        const buf = Buffer.allocUnsafe(len);
        fs.readSync(fd, buf, 0, len, offset);

        const res = await this.sendChunk(sessionUri, buf, offset, end, totalBytes);
        if (res.statusCode === 200 || res.statusCode === 201) {
          await onProgress(totalBytes);
          return JSON.parse(res.body);
        }
        if (res.statusCode === 308) {
          offset = end + 1;
          await onProgress(offset);
          continue;
        }
        throw new Error(`YouTube chunk upload failed (HTTP ${res.statusCode}): ${res.body}`);
      }
    } finally {
      fs.closeSync(fd);
    }
    throw new Error('Upload loop ended without YouTube confirmation.');
  }

  private sendChunk(
    sessionUri: string,
    chunk: Buffer,
    start: number,
    end: number,
    total: number
  ): Promise<{ statusCode: number; body: string }> {
    return new Promise((resolve, reject) => {
      const parsed = new URL(sessionUri);
      const req = https.request(
        {
          hostname: parsed.hostname,
          path: parsed.pathname + parsed.search,
          method: 'PUT',
          headers: {
            'Content-Length': String(chunk.length),
            'Content-Range': `bytes ${start}-${end}/${total}`,
            'Content-Type': 'video/*',
          },
        },
        (res) => {
          let body = '';
          res.on('data', (d) => (body += d.toString()));
          res.on('end', () => resolve({ statusCode: res.statusCode || 500, body }));
        }
      );
      req.on('error', reject);
      req.write(chunk);
      req.end();
    });
  }

  private async uploadThumbnail(token: string, videoId: string, thumbnailPath: string): Promise<void> {
    const imgBuf = fs.readFileSync(thumbnailPath);
    const ext = path.extname(thumbnailPath).toLowerCase();
    const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png';
    await this.httpRequest(
      'POST',
      `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}`,
      {
        Authorization: `Bearer ${token}`,
        'Content-Type': mime,
        'Content-Length': String(imgBuf.length),
      },
      imgBuf
    );
  }

  private async addToPlaylist(token: string, playlistId: string, videoId: string): Promise<void> {
    const body = JSON.stringify({
      snippet: {
        playlistId,
        resourceId: {
          kind: 'youtube#video',
          videoId,
        },
      },
    });
    await this.httpRequest(
      'POST',
      'https://www.googleapis.com/youtube/v3/playlistItems?part=snippet',
      {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'Content-Length': String(Buffer.byteLength(body)),
      },
      body
    );
  }

  private httpRequest<T = any>(
    method: 'GET' | 'POST',
    url: string,
    headers: Record<string, string>,
    body?: string | Buffer
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const parsed = new URL(url);
      const req = https.request(
        {
          hostname: parsed.hostname,
          path: parsed.pathname + parsed.search,
          method,
          headers,
        },
        (res) => {
          let raw = '';
          res.on('data', (d) => (raw += d.toString()));
          res.on('end', () => {
            if ((res.statusCode || 500) >= 400) {
              return reject(new Error(`YouTube API error (${res.statusCode}): ${raw}`));
            }
            try {
              resolve(raw ? JSON.parse(raw) : ({} as T));
            } catch {
              resolve(raw as unknown as T);
            }
          });
        }
      );
      req.on('error', reject);
      if (body !== undefined) req.write(body);
      req.end();
    });
  }
}
