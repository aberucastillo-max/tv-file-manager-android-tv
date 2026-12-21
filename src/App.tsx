import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  AppState,
  BackHandler,
  Modal,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {Sidebar} from './components/Sidebar';
import {AdbGrantHint} from './components/AdbGrantHint';
import {TVFocusable} from './components/TVFocusable';
import {FileManagerAPI, WifiTransferAPI} from './native/fileManager';
import {ApkManagerScreen} from './screens/ApkManagerScreen';
import {CategoryScreen} from './screens/CategoryScreen';
import {ExplorerScreen} from './screens/ExplorerScreen';
import {FavoritesScreen} from './screens/FavoritesScreen';
import {StorageScreen} from './screens/StorageScreen';
import {VideoLibraryScreen} from './screens/VideoLibraryScreen';
import {VideoPlayerScreen} from './screens/VideoPlayerScreen';
import {WifiReceiveScreen} from './screens/WifiReceiveScreen';
import {theme} from './theme';
import type {
  BrowseCategory,
  ClipboardState,
  NavSection,
  PlayerSession,
  ReceivedFile,
  StorageAccessInfo,
  StorageVolume,
  VideoItem,
  WifiServerInfo,
} from './types';

class AppErrorBoundary extends React.Component<
  {children: React.ReactNode},
  {error: Error | null}
> {
  constructor(props: {children: React.ReactNode}) {
    super(props);
    this.state = {error: null};
  }

  static getDerivedStateFromError(error: Error) {
    return {error};
  }

  render() {
    if (this.state.error) {
      return (
        <SafeAreaView style={styles.root}>
          <View style={{flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32}}>
            <Text style={{color: theme.accent, fontSize: 22, fontWeight: '800', marginBottom: 12}}>
              Error en TV File Manager
            </Text>
            <Text style={{color: theme.text, fontSize: 14, textAlign: 'center', marginBottom: 20}}>
              {this.state.error.message}
            </Text>
            <TVFocusable
              hasTVPreferredFocus
              onPress={() => this.setState({error: null})}
              style={styles.usbPrimaryBtn}>
              <Text style={[styles.usbPrimaryText, {paddingHorizontal: 24}]}>
                Reintentar
              </Text>
            </TVFocusable>
          </View>
        </SafeAreaView>
      );
    }
    return this.props.children;
  }
}

function TVFileManagerMain() {
  const [section, setSection] = useState<NavSection>('storage');
  const [browseCategory, setBrowseCategory] = useState<BrowseCategory>('image');
  const [volumes, setVolumes] = useState<StorageVolume[]>([]);
  const [hasPermission, setHasPermission] = useState(true);
  const [accessInfo, setAccessInfo] = useState<StorageAccessInfo | null>(null);
  const [showPermModal, setShowPermModal] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);

  const [currentPath, setCurrentPath] = useState<string>('/storage/emulated/0');
  const [activeRootPath, setActiveRootPath] = useState<string>('/storage/emulated/0');
  const [clipboard, setClipboard] = useState<ClipboardState | null>(null);
  const [favorites, setFavorites] = useState<Array<{label: string; path: string}>>([]);

  // Video Library & Built-in Player (with floating Mini-Player mode!)
  const [videoLibVolumeId, setVideoLibVolumeId] = useState<string | null>(null);
  const [playerSession, setPlayerSession] = useState<PlayerSession | null>(null);
  const [isPlayerMinimized, setIsPlayerMinimized] = useState(false);

  // Auto-detected USB prompt when plugging a drive into the TV
  const [newlyConnectedUsb, setNewlyConnectedUsb] = useState<StorageVolume | null>(null);
  const knownUsbIdsRef = useRef<Set<string>>(new Set());

  // Wi-Fi receive from phone
  const [wifiServer, setWifiServer] = useState<WifiServerInfo | null>(null);
  const [receivedFiles, setReceivedFiles] = useState<ReceivedFile[]>([]);

  const refreshVolumes = useCallback(async (notifyNewUsb = false, checkFirstPerm = false) => {
    try {
      // Both calls in parallel: the disk list no longer waits for the permission check
      const [info, vols] = await Promise.all([
        FileManagerAPI.getStorageAccessInfo(),
        FileManagerAPI.getStorageVolumes(),
      ]);
      const granted = info.fullAccess;
      setAccessInfo(info);
      setHasPermission(granted);
      if (checkFirstPerm && !granted) {
        setShowPermModal(true);
      }
      setVolumes(vols);

      const currentUsbIds = new Set(
        vols.filter(v => v.isRemovable).map(v => v.id),
      );
      if (notifyNewUsb) {
        for (const vol of vols) {
          if (vol.isRemovable && !knownUsbIdsRef.current.has(vol.id)) {
            setNewlyConnectedUsb(vol);
            break;
          }
        }
      }
      knownUsbIdsRef.current = currentUsbIds;
    } catch {
      // Ignore transient mount errors
    }
  }, []);

  useEffect(() => {
    // Request standard runtime media permissions automatically on startup
    FileManagerAPI.requestRuntimeMediaPermissions()
      .catch(() => {})
      .finally(() => {
        refreshVolumes(false, true);
      });

    const appStateSub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        refreshVolumes(false, false);
      }
    });

    // Refresh right away, then once more in case the drive was still mounting
    // (USB_DEVICE_ATTACHED arrives before the volume is mounted).
    let storageTimer: ReturnType<typeof setTimeout> | null = null;
    const storageSub = FileManagerAPI.onStorageChanged(() => {
      refreshVolumes(true, false);
      if (storageTimer) {
        clearTimeout(storageTimer);
      }
      storageTimer = setTimeout(() => refreshVolumes(true, false), 2500);
    });

    const wifiSub = WifiTransferAPI.onFileReceived(file => {
      setReceivedFiles(prev => [file, ...prev]);
    });

    return () => {
      appStateSub.remove();
      storageSub.remove();
      if (storageTimer) {
        clearTimeout(storageTimer);
      }
      wifiSub.remove();
    };
  }, [refreshVolumes]);

  const handleExplorerGoUp = useCallback(() => {
    const cleanCurrent = currentPath.replace(/\/+$/, '');
    const cleanRoot = activeRootPath.replace(/\/+$/, '');
    if (cleanCurrent === cleanRoot || cleanCurrent.split('/').length <= 2) {
      setSection('storage');
      return;
    }
    const parts = cleanCurrent.split('/');
    parts.pop();
    setCurrentPath(parts.join('/') || '/');
  }, [currentPath, activeRootPath]);

  // Global TV Remote Back button handler:
  // 1) Full-screen video -> minimize to floating Mini-Player so you can browse next video!
  // 2) Explorer subfolder -> go up one folder!
  // 3) Secondary section -> return to Storage!
  // 4) Storage -> ask confirmation before exiting app!
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (playerSession && !isPlayerMinimized) {
        setIsPlayerMinimized(true);
        return true;
      }
      if (section === 'explorer') {
        handleExplorerGoUp();
        return true;
      }
      if (section !== 'storage') {
        setSection('storage');
        return true;
      }
      setShowExitConfirm(true);
      return true;
    });
    return () => sub.remove();
  }, [playerSession, isPlayerMinimized, section, handleExplorerGoUp]);

  const openPathInExplorer = useCallback(
    (targetPath: string) => {
      // Find matching volume root so Back button knows where volume root stops
      const matchingVol = volumes.find(v => targetPath.startsWith(v.path));
      setActiveRootPath(matchingVol ? matchingVol.path : targetPath);
      setCurrentPath(targetPath);
      setSection('explorer');
    },
    [volumes],
  );

  const handlePlayEntireDisk = useCallback(async (volume: StorageVolume) => {
    setNewlyConnectedUsb(null);
    try {
      const videos = await FileManagerAPI.scanVideosInPath(volume.path, true);
      if (videos.length === 0) {
        setVideoLibVolumeId(volume.id);
        setSection('videos');
        return;
      }
      setIsPlayerMinimized(false);
      setPlayerSession({
        playlist: videos,
        currentIndex: 0,
        sourceLabel: `${volume.label} (Todo el disco)`,
        isEntireDiskMode: true,
      });
    } catch {
      setVideoLibVolumeId(volume.id);
      setSection('videos');
    }
  }, []);

  const handlePlayVideos = useCallback(
    (
      videos: VideoItem[],
      startIndex: number,
      sourceLabel: string,
      isEntireDiskMode = false,
    ) => {
      if (videos.length === 0) {
        return;
      }
      setIsPlayerMinimized(false);
      setPlayerSession({
        playlist: videos,
        currentIndex: startIndex,
        sourceLabel,
        isEntireDiskMode,
      });
    },
    [],
  );

  const handleToggleFavorite = (label: string, path: string) => {
    setFavorites(prev => {
      const exists = prev.some(f => f.path === path);
      if (exists) {
        return prev.filter(f => f.path !== path);
      }
      return [...prev, {label, path}];
    });
  };

  const handleStartWifi = async (targetDir: string | null) => {
    const info = await WifiTransferAPI.startServer(targetDir, 8899);
    setWifiServer(info);
    return info;
  };

  const handleStopWifi = async () => {
    await WifiTransferAPI.stopServer();
    setWifiServer(null);
  };

  const usbCount = volumes.filter(v => v.isRemovable).length;

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar hidden />
      <View style={styles.shell}>
        <Sidebar
          activeSection={section}
          onSelectSection={next => {
            if (next === 'videos') {
              setVideoLibVolumeId(null);
            }
            setSection(next);
          }}
          usbCount={usbCount}
          wifiRunning={!!wifiServer}
        />

        <View style={styles.main}>
          {section === 'storage' && (
            <StorageScreen
              volumes={volumes}
              hasPermission={hasPermission}
              onRequestPermission={() => setShowPermModal(true)}
              onRefreshVolumes={() => refreshVolumes(false, false)}
              onOpenPath={path => openPathInExplorer(path)}
              onPlayEntireDisk={handlePlayEntireDisk}
              onOpenVideoLibrary={vol => {
                setVideoLibVolumeId(vol?.id || null);
                setSection('videos');
              }}
              favorites={favorites}
              onOpenCategory={cat => {
                if (cat === 'video') {
                  setVideoLibVolumeId(null);
                  setSection('videos');
                } else if (cat === 'apk') {
                  setSection('apks');
                } else {
                  setBrowseCategory(cat);
                  setSection('category');
                }
              }}
            />
          )}

          {section === 'category' && (
            <CategoryScreen
              category={browseCategory}
              volumes={volumes}
              onOpenFolder={path => openPathInExplorer(path)}
            />
          )}

          {section === 'explorer' && (
            <ExplorerScreen
              currentPath={currentPath}
              hasPermission={hasPermission}
              accessInfo={accessInfo}
              onRequestPermission={async () => {
                await FileManagerAPI.requestStoragePermission();
              }}
              onOpenAppSettings={async () => {
                await FileManagerAPI.openAppPermissionSettings();
              }}
              onNavigate={setCurrentPath}
              onGoUp={handleExplorerGoUp}
              clipboard={clipboard}
              onSetClipboard={setClipboard}
              onPlayVideos={(vids, idx, label) =>
                handlePlayVideos(vids, idx, label, false)
              }
              onToggleFavorite={handleToggleFavorite}
              isFavorite={path => favorites.some(f => f.path === path)}
            />
          )}

          {section === 'videos' && (
            <VideoLibraryScreen
              volumes={volumes}
              hasPermission={hasPermission}
              onRequestPermission={() => setShowPermModal(true)}
              initialVolumeId={videoLibVolumeId}
              onPlayVideos={handlePlayVideos}
            />
          )}

          {section === 'wifi' && (
            <WifiReceiveScreen
              volumes={volumes}
              serverInfo={wifiServer}
              receivedFiles={receivedFiles}
              onStartServer={handleStartWifi}
              onStopServer={handleStopWifi}
              onOpenFolder={path => openPathInExplorer(path)}
              onPlayVideo={video =>
                handlePlayVideos([video], 0, 'Recibido del teléfono', false)
              }
            />
          )}

          {section === 'apks' && <ApkManagerScreen volumes={volumes} />}

          {section === 'favorites' && (
            <FavoritesScreen
              favorites={favorites}
              onOpenPath={path => openPathInExplorer(path)}
              onRemoveFavorite={path =>
                setFavorites(prev => prev.filter(f => f.path !== path))
              }
            />
          )}
        </View>
      </View>

      {/* Persistent Video Player (Full-Screen OR Minimized Corner PIP while browsing!) */}
      {playerSession && (
        <VideoPlayerScreen
          session={playerSession}
          minimized={isPlayerMinimized}
          onToggleMinimize={setIsPlayerMinimized}
          onClose={() => {
            setPlayerSession(null);
            setIsPlayerMinimized(false);
          }}
        />
      )}

      {/* Storage Full-Access Setup Modal (fixes hidden folders & empty folder listing on Android 11+) */}
      <Modal
        visible={showPermModal && !hasPermission}
        transparent
        animationType="none"
        onRequestClose={() => setShowPermModal(false)}>
        <View style={styles.usbModalBackdrop}>
          <View style={styles.usbModalCard}>
            <Text style={styles.usbModalIcon}>🔓</Text>
            <Text style={styles.usbModalTitle}>
              Permiso para ver todos los archivos y ocultos
            </Text>
            <Text style={styles.usbModalDesc}>
              Para que Android TV muestre el contenido de las carpetas, discos USB y carpetas ocultas (.carpetas), habilita "Permitir acceso a todos los archivos".
            </Text>
            {accessInfo && !accessInfo.allFilesScreenAvailable && (
              <AdbGrantHint info={accessInfo} />
            )}

            <View style={styles.usbModalActions}>
              <TVFocusable
                hasTVPreferredFocus
                onPress={async () => {
                  setShowPermModal(false);
                  await FileManagerAPI.requestStoragePermission();
                }}
                style={styles.usbPrimaryBtn}>
                <Text style={styles.usbPrimaryText}>
                  🔓 Activar "Acceso a todos los archivos"
                </Text>
              </TVFocusable>

              <TVFocusable
                onPress={async () => {
                  setShowPermModal(false);
                  await FileManagerAPI.openAppPermissionSettings();
                }}
                style={styles.usbSecondaryBtn}>
                <Text style={styles.usbSecondaryText}>
                  ⚙️ Abrir Permisos de la App (si tu TV no abre lo anterior)
                </Text>
              </TVFocusable>

              <TVFocusable
                onPress={() => setShowPermModal(false)}
                style={styles.usbSecondaryBtn}>
                <Text style={styles.usbSecondaryText}>Más tarde</Text>
              </TVFocusable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Exit App Confirmation Modal when pressing Back on Home */}
      <Modal
        visible={showExitConfirm}
        transparent
        animationType="none"
        onRequestClose={() => setShowExitConfirm(false)}>
        <View style={styles.usbModalBackdrop}>
          <View style={[styles.usbModalCard, {width: 400}]}>
            <Text style={styles.usbModalTitle}>¿Salir de TV File Manager?</Text>
            <Text style={styles.usbModalDesc}>
              ¿Seguro que deseas cerrar la aplicación?
            </Text>
            <View style={styles.usbModalActions}>
              <TVFocusable
                hasTVPreferredFocus
                onPress={() => setShowExitConfirm(false)}
                style={styles.usbPrimaryBtn}>
                <Text style={styles.usbPrimaryText}>Cancelar (Seguir aquí)</Text>
              </TVFocusable>
              <TVFocusable
                onPress={() => {
                  setShowExitConfirm(false);
                  BackHandler.exitApp();
                }}
                style={styles.usbSecondaryBtn}>
                <Text style={[styles.usbSecondaryText, {color: theme.red}]}>
                  Salir de la aplicación
                </Text>
              </TVFocusable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Auto-detect USB Drive Modal when plugged into TV */}
      <Modal
        visible={!!newlyConnectedUsb}
        transparent
        animationType="none"
        onRequestClose={() => setNewlyConnectedUsb(null)}>
        {newlyConnectedUsb && (
          <View style={styles.usbModalBackdrop}>
            <View style={styles.usbModalCard}>
              <Text style={styles.usbModalIcon}>💽</Text>
              <Text style={styles.usbModalTitle}>Disco USB detectado</Text>
              <Text style={styles.usbModalSub}>
                {newlyConnectedUsb.label} ({newlyConnectedUsb.path})
              </Text>
              <Text style={styles.usbModalDesc}>
                ¿Qué deseas hacer con este disco? (Sin guardar datos de video en la TV)
              </Text>

              <View style={styles.usbModalActions}>
                <TVFocusable
                  hasTVPreferredFocus
                  onPress={() => handlePlayEntireDisk(newlyConnectedUsb)}
                  style={styles.usbPrimaryBtn}>
                  <Text style={styles.usbPrimaryText}>
                    ▶ Reproducir todo el disco
                  </Text>
                </TVFocusable>

                <TVFocusable
                  onPress={() => {
                    const vol = newlyConnectedUsb;
                    setNewlyConnectedUsb(null);
                    setVideoLibVolumeId(vol.id);
                    setSection('videos');
                  }}
                  style={styles.usbSecondaryBtn}>
                  <Text style={styles.usbSecondaryText}>
                    🎬 Abrir biblioteca de videos
                  </Text>
                </TVFocusable>

                <TVFocusable
                  onPress={() => {
                    const vol = newlyConnectedUsb;
                    setNewlyConnectedUsb(null);
                    openPathInExplorer(vol.path);
                  }}
                  style={styles.usbSecondaryBtn}>
                  <Text style={styles.usbSecondaryText}>
                    📁 Explorar archivos
                  </Text>
                </TVFocusable>

                <TVFocusable
                  onPress={() => setNewlyConnectedUsb(null)}
                  style={styles.usbSecondaryBtn}>
                  <Text style={styles.usbSecondaryText}>Cerrar</Text>
                </TVFocusable>
              </View>
            </View>
          </View>
        )}
      </Modal>
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <TVFileManagerMain />
    </AppErrorBoundary>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: theme.bg,
  },
  shell: {
    flex: 1,
    flexDirection: 'row',
  },
  main: {
    flex: 1,
    minWidth: 0,
    backgroundColor: theme.bg,
  },
  usbModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.78)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  usbModalCard: {
    width: 470,
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.accent,
    borderRadius: theme.radiusLg,
    padding: 24,
    alignItems: 'center',
  },
  usbModalIcon: {
    fontSize: 40,
    marginBottom: 6,
  },
  usbModalTitle: {
    color: theme.text,
    fontSize: 20,
    fontWeight: '900',
    textAlign: 'center',
  },
  usbModalSub: {
    color: theme.accent,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 4,
  },
  usbModalDesc: {
    color: theme.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 18,
  },
  usbModalActions: {
    width: '100%',
    gap: 9,
  },
  usbPrimaryBtn: {
    backgroundColor: theme.accent,
    borderWidth: 2,
    borderColor: theme.accent,
    borderRadius: theme.radiusSm,
    paddingVertical: 12,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  usbPrimaryText: {
    color: theme.accentText,
    fontSize: 14,
    fontWeight: '900',
    textAlign: 'center',
  },
  usbSecondaryBtn: {
    backgroundColor: theme.surfaceElevated,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  usbSecondaryText: {
    color: theme.text,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
});
