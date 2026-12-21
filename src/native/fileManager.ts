import {DeviceEventEmitter, NativeEventEmitter, NativeModules} from 'react-native';
import type {
  ApkItem,
  FileItem,
  ReceivedFile,
  StorageAccessInfo,
  StorageVolume,
  VideoItem,
  VolumeAccessState,
  WifiServerInfo,
} from '../types';

const {TVFileManager: NativeFM, WifiTransfer: NativeWifi} = NativeModules;

const fmEmitter = NativeFM ? new NativeEventEmitter(NativeFM) : null;
const wifiEmitter = NativeWifi ? new NativeEventEmitter(NativeWifi) : null;

export const FileManagerAPI = {
  hasStoragePermission: (): Promise<boolean> =>
    NativeFM.hasStoragePermission(),

  getStorageAccessInfo: (): Promise<StorageAccessInfo> =>
    NativeFM.getStorageAccessInfo(),

  requestRuntimeMediaPermissions: (): Promise<boolean> =>
    NativeFM.requestRuntimeMediaPermissions(),

  openAppPermissionSettings: (): Promise<boolean> =>
    NativeFM.openAppPermissionSettings(),

  requestStoragePermission: (): Promise<boolean> =>
    NativeFM.requestStoragePermission(),

  getVolumeAccessState: (path: string): Promise<VolumeAccessState> =>
    NativeFM.getVolumeAccessState(path),

  requestVolumeAccess: (path: string): Promise<boolean> =>
    NativeFM.requestVolumeAccess(path),

  getStorageVolumes: (): Promise<StorageVolume[]> =>
    NativeFM.getStorageVolumes(),

  listDirectory: (dirPath: string, showHidden = true): Promise<FileItem[]> =>
    NativeFM.listDirectory(dirPath, showHidden),

  scanVideosInPath: (
    rootPath: string,
    includeHidden = true,
  ): Promise<VideoItem[]> => NativeFM.scanVideosInPath(rootPath, includeHidden),

  scanCategoryInPath: (
    rootPath: string,
    category: 'image' | 'audio' | 'document' | 'archive',
    includeHidden = true,
  ): Promise<VideoItem[]> =>
    NativeFM.scanCategoryInPath(rootPath, category, includeHidden),

  scanApksInPath: (rootPath: string): Promise<ApkItem[]> =>
    NativeFM.scanApksInPath(rootPath),

  getMediaThumbnail: (
    filePath: string,
    isVideo: boolean,
    maxWidth = 320,
    maxHeight = 180,
  ): Promise<string | null> =>
    NativeFM.getMediaThumbnail(filePath, isVideo, maxWidth, maxHeight),

  clearMemoryCache: (): Promise<boolean> => NativeFM.clearMemoryCache(),

  copyFile: (sourcePath: string, destDirPath: string): Promise<string> =>
    NativeFM.copyFile(sourcePath, destDirPath),

  moveFile: (sourcePath: string, destDirPath: string): Promise<string> =>
    NativeFM.moveFile(sourcePath, destDirPath),

  deleteFile: (targetPath: string): Promise<boolean> =>
    NativeFM.deleteFile(targetPath),

  renameFile: (targetPath: string, newName: string): Promise<string> =>
    NativeFM.renameFile(targetPath, newName),

  createFolder: (parentPath: string, folderName: string): Promise<string> =>
    NativeFM.createFolder(parentPath, folderName),

  extractZip: (zipPath: string, destDirPath: string): Promise<string> =>
    NativeFM.extractZip(zipPath, destDirPath),

  installApk: (apkPath: string): Promise<'INSTALLING' | 'PERMISSION_REQUIRED'> =>
    NativeFM.installApk(apkPath),

  openWithExternalPlayer: (filePath: string): Promise<boolean> =>
    NativeFM.openWithExternalPlayer(filePath),

  onStorageChanged: (
    callback: (event: {action: string; path: string; timestamp: number}) => void,
  ) => {
    if (!fmEmitter) {
      return {remove: () => {}};
    }
    return fmEmitter.addListener('onStorageChanged', callback);
  },

  onTVKeyDown: (
    callback: (event: {keyCode: number; repeatCount: number}) => void,
  ) => {
    return DeviceEventEmitter.addListener('onTVKeyDown', callback);
  },
};

export const WifiTransferAPI = {
  startServer: (
    targetDirPath: string | null,
    port = 8080,
  ): Promise<WifiServerInfo> => NativeWifi.startServer(targetDirPath, port),

  stopServer: (): Promise<boolean> => NativeWifi.stopServer(),

  onFileReceived: (callback: (file: ReceivedFile) => void) => {
    if (!wifiEmitter) {
      return {remove: () => {}};
    }
    return wifiEmitter.addListener('onFileReceived', callback);
  },
};

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  const val = bytes / Math.pow(1024, exp);
  return `${val >= 100 ? val.toFixed(0) : val.toFixed(1)} ${units[exp]}`;
}

export function formatDate(ms: number): string {
  if (!ms) {
    return '—';
  }
  const d = new Date(ms);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
}

export function formatDuration(seconds: number): string {
  if (!seconds || !isFinite(seconds) || seconds < 0) {
    return '00:00';
  }
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
