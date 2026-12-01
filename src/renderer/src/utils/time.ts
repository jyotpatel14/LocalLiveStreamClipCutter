export function formatTime(seconds: number, includeMs = true): string {
  if (isNaN(seconds) || seconds < 0) seconds = 0;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 1000);

  const pad = (n: number, z = 2) => n.toString().padStart(z, '0');

  const base = `${pad(hours)}:${pad(minutes)}:${pad(secs)}`;
  return includeMs ? `${base}.${pad(ms, 3)}` : base;
}

export function parseTime(timeStr: string): number | null {
  if (!timeStr || !timeStr.trim()) return null;
  const str = timeStr.trim();

  // Pattern: HH:MM:SS.mmm or MM:SS.mmm or SS.mmm or raw seconds
  const parts = str.split(':');
  if (parts.length === 3) {
    const hours = parseFloat(parts[0]);
    const minutes = parseFloat(parts[1]);
    const secs = parseFloat(parts[2]);
    if (isNaN(hours) || isNaN(minutes) || isNaN(secs)) return null;
    return hours * 3600 + minutes * 60 + secs;
  } else if (parts.length === 2) {
    const minutes = parseFloat(parts[0]);
    const secs = parseFloat(parts[1]);
    if (isNaN(minutes) || isNaN(secs)) return null;
    return minutes * 60 + secs;
  } else if (parts.length === 1) {
    const val = parseFloat(parts[0]);
    return isNaN(val) ? null : val;
  }
  return null;
}

export function formatBytes(bytes: number, decimals = 2): string {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}
