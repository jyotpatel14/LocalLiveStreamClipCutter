import initSqlJs, { Database, SqlJsStatic } from 'sql.js';
import path from 'path';
import fs from 'fs';
import { app } from 'electron';
import { ExportHistoryItem } from '../../../shared/types';

export class DatabaseService {
  private db: Database | null = null;
  private dbPath: string;
  private SQL: SqlJsStatic | null = null;

  constructor(customPath?: string) {
    if (customPath) {
      this.dbPath = customPath;
    } else {
      const userDataDir = app ? app.getPath('userData') : path.join(process.cwd(), '.data');
      if (!fs.existsSync(userDataDir)) {
        fs.mkdirSync(userDataDir, { recursive: true });
      }
      this.dbPath = path.join(userDataDir, 'youtube_cutter.sqlite');
    }
  }

  async init(): Promise<void> {
    if (this.db) return;

    this.SQL = await initSqlJs({
      locateFile: (file: string) => {
        const candidates = [
          path.join(__dirname, file),
          path.join(process.cwd(), 'node_modules/sql.js/dist', file),
          path.join(process.resourcesPath || '', 'app.asar.unpacked/node_modules/sql.js/dist', file),
          path.join(process.resourcesPath || '', 'app.asar/node_modules/sql.js/dist', file),
        ];
        for (const candidate of candidates) {
          if (fs.existsSync(candidate)) {
            return candidate;
          }
        }
        return file;
      },
    });

    if (fs.existsSync(this.dbPath)) {
      try {
        const fileBuffer = fs.readFileSync(this.dbPath);
        this.db = new this.SQL.Database(fileBuffer);
      } catch (e) {
        console.warn('Failed to load existing SQLite database, creating new one:', e);
        this.db = new this.SQL.Database();
      }
    } else {
      this.db = new this.SQL.Database();
    }

    this.createTables();
    this.save();
  }

  private createTables(): void {
    if (!this.db) return;
    this.db.run(`
      CREATE TABLE IF NOT EXISTS export_history (
        id TEXT PRIMARY KEY,
        videoId TEXT NOT NULL,
        title TEXT NOT NULL,
        videoUrl TEXT NOT NULL,
        startTime REAL NOT NULL,
        endTime REAL NOT NULL,
        duration REAL NOT NULL,
        resolution TEXT NOT NULL,
        fps REAL NOT NULL,
        container TEXT NOT NULL,
        mode TEXT NOT NULL,
        encoderUsed TEXT NOT NULL,
        filePath TEXT NOT NULL,
        fileSize INTEGER NOT NULL,
        createdAt TEXT NOT NULL,
        status TEXT NOT NULL,
        thumbnailUrl TEXT
      );
    `);
  }

  private save(): void {
    if (!this.db) return;
    try {
      const binary = this.db.export();
      fs.writeFileSync(this.dbPath, Buffer.from(binary));
    } catch (e) {
      console.error('Failed to persist SQLite database to disk:', e);
    }
  }

  async addHistory(item: ExportHistoryItem): Promise<void> {
    await this.init();
    if (!this.db) return;

    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO export_history (
        id, videoId, title, videoUrl, startTime, endTime, duration,
        resolution, fps, container, mode, encoderUsed, filePath,
        fileSize, createdAt, status, thumbnailUrl
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
    `);

    stmt.run([
      item.id,
      item.videoId,
      item.title,
      item.videoUrl,
      item.startTime,
      item.endTime,
      item.duration,
      item.resolution,
      item.fps,
      item.container,
      item.mode,
      item.encoderUsed,
      item.filePath,
      item.fileSize,
      item.createdAt,
      item.status,
      item.thumbnailUrl || '',
    ]);
    stmt.free();
    this.save();
  }

  async getHistory(): Promise<ExportHistoryItem[]> {
    await this.init();
    if (!this.db) return [];

    const res = this.db.exec(
      'SELECT * FROM export_history ORDER BY datetime(createdAt) DESC LIMIT 100;'
    );
    if (res.length === 0) return [];

    const { columns, values } = res[0];
    return values.map((row) => {
      const item: any = {};
      columns.forEach((col, idx) => {
        item[col] = row[idx];
      });
      return item as ExportHistoryItem;
    });
  }

  async deleteHistory(id: string): Promise<void> {
    await this.init();
    if (!this.db) return;
    this.db.run('DELETE FROM export_history WHERE id = ?;', [id]);
    this.save();
  }

  async clearHistory(): Promise<void> {
    await this.init();
    if (!this.db) return;
    this.db.run('DELETE FROM export_history;');
    this.save();
  }
}
