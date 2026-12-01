import { electronAPI } from '../../preload/preload';

declare global {
  interface Window {
    electronAPI: typeof electronAPI;
  }
}
