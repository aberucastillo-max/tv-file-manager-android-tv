export type FileCategory =
  | 'folder'
  | 'video'
  | 'image'
  | 'audio'
  | 'apk'
  | 'archive'
  | 'document'
  | 'other';

export interface StorageVolume {
  id: string;
  label: string;
  path: string;
  isRemovable: boolean;
  isPrimary: boolean;
  totalBytes: number;
  freeBytes: number;
  usedBytes: number;
}

export interface FileItem {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  lastModified: number;
  extension: string;
  category: FileCategory;
  /** content:// address when the file was listed through a drive access grant */
  uri?: string;
}

export interface VolumeAccessState {
  fullAccess: boolean;
  granted: boolean;
  isRemovable: boolean;
  pickerAvailable: boolean;
  volumePath: string;
}

export interface VideoItem extends FileItem {
  folderName: string;
  folderPath: string;
}

export interface ApkItem extends FileItem {
  packageName?: string;
  versionName?: string;
}

export type ViewMode = 'grid' | 'list' | 'details';
export type SortKey = 'name' | 'date' | 'size' | 'type';

export type NavSection =
  | 'storage'
  | 'explorer'
  | 'videos'
  | 'wifi'
  | 'apks'
  | 'favorites'
  | 'category';

export type BrowseCategory = 'image' | 'audio' | 'document' | 'archive';

export interface ClipboardState {
  mode: 'copy' | 'move';
  item: FileItem;
}

export interface WifiServerInfo {
  ip: string;
  port: number;
  url: string;
  targetDir: string;
}

export interface ReceivedFile {
  name: string;
  path: string;
  size: number;
  extension: string;
  timestamp: number;
}

export interface PlayerSession {
  playlist: VideoItem[];
  currentIndex: number;
  sourceLabel: string;
  isEntireDiskMode: boolean;
}

export interface StorageAccessInfo {
  sdkInt: number;
  androidVersion: string;
  packageName: string;
  allFilesAccess: boolean;
  readGranted: boolean;
  legacyMode: boolean;
  allFilesScreenAvailable: boolean;
  fullAccess: boolean;
}
