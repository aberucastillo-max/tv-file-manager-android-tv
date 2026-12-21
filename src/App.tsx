import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  Modal,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {Sidebar} from './components/Sidebar';
import {TVFocusable} from './components/TVFocusable';
import {FileManagerAPI, WifiTransferAPI} from './native/fileManager';
import {ApkManagerScreen} from './screens/ApkManagerScreen';
import {ExplorerScreen} from './screens/ExplorerScreen';
import {FavoritesScreen} from './screens/FavoritesScreen';
import {StorageScreen} from './screens/StorageScreen';
import {VideoLibraryScreen} from './screens/VideoLibraryScreen';
import {VideoPlayerScreen} from './screens/VideoPlayerScreen';
import {WifiReceiveScreen} from './screens/WifiReceiveScreen';
import {theme} from './theme';
import type {
  ClipboardState,
  NavSection,
  PlayerSession,
  ReceivedFile,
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
  const [volumes, setVolumes] = useState<StorageVolume[]>([]);
  const [hasPermission, setHasPermission] = useState(true);
  const [currentPath, setCurrentPath] = useState<string>('/storage/emulated/0');
  const [clipboard, setClipboard] = useState<ClipboardState | null>(null);
  const [favorites, setFavorites] = useState<Array<{label: string; path: string}>>([]);

  // Video Library & Built-in Player (strictly in-memory — no saved video data)
  const [videoLibVolumeId, setVideoLibVolumeId] = useState<string | null>(null);
  const [playerSession, setPlayerSession] = useState<PlayerSession | null>(null);

  // Auto-detected USB prompt when plugging a drive into the TV
  const [newlyConnectedUsb, setNewlyConnectedUsb] = useState<StorageVolume | null>(null);
  const knownUsbIdsRef = useRef<Set<string>>(new Set());

  // Wi-Fi receive from phone
  const [wifiServer, setWifiServer] = useState<WifiServerInfo | null>(null);
  const [receivedFiles, setReceivedFiles] = useState<ReceivedFile[]>([]);

  const refreshVolumes = useCallback(async (notifyNewUsb = false) => {
    try {
      const granted = await FileManagerAPI.hasStoragePermission();
      setHasPermission(granted);
      const vols = await FileManagerAPI.getStorageVolumes();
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
    refreshVolumes(false);

    const storageSub = FileManagerAPI.onStorageChanged(() => {
      // Give Android TV 1.2s to finish mounting the USB partition
      setTimeout(() => refreshVolumes(true), 1200);
    });

    const wifiSub = WifiTransferAPI.onFileReceived(file => {
      setReceivedFiles(prev => [file, ...prev]);
    });

    return () => {
      storageSub.remove();
      wifiSub.remove();
    };
  }, [refreshVolumes]);

  const handlePlayEntireDisk = useCallback(async (volume: StorageVolume) => {
    setNewlyConnectedUsb(null);
    try {
      const videos = await FileManagerAPI.scanVideosInPath(volume.path);
      if (videos.length === 0) {
        setVideoLibVolumeId(volume.id);
        setSection('videos');
        return;
      }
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
    try {
      const info = await WifiTransferAPI.startServer(targetDir, 8080);
      setWifiServer(info);
    } catch {
      // Handled silently
    }
  };

  const handleStopWifi = async () => {
    await WifiTransferAPI.stopServer();
    setWifiServer(null);
  };

  // Full-screen Video Player takes over the TV display
  if (playerSession) {
    return (
      <VideoPlayerScreen
        session={playerSession}
        onClose={() => setPlayerSession(null)}
      />
    );
  }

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
              onRequestPermission={async () => {
                await FileManagerAPI.requestStoragePermission();
                setTimeout(() => refreshVolumes(false), 1500);
              }}
              onRefreshVolumes={() => refreshVolumes(false)}
              onOpenPath={path => {
                setCurrentPath(path);
                setSection('explorer');
              }}
              onPlayEntireDisk={handlePlayEntireDisk}
              onOpenVideoLibrary={vol => {
                setVideoLibVolumeId(vol?.id || null);
                setSection('videos');
              }}
              favorites={favorites}
            />
          )}

          {section === 'explorer' && (
            <ExplorerScreen
              currentPath={currentPath}
              onNavigate={setCurrentPath}
              onBackToStorage={() => setSection('storage')}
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
              onOpenFolder={path => {
                setCurrentPath(path);
                setSection('explorer');
              }}
              onPlayVideo={video =>
                handlePlayVideos([video], 0, 'Recibido del teléfono', false)
              }
            />
          )}

          {section === 'apks' && <ApkManagerScreen volumes={volumes} />}

          {section === 'favorites' && (
            <FavoritesScreen
              favorites={favorites}
              onOpenPath={path => {
                setCurrentPath(path);
                setSection('explorer');
              }}
              onRemoveFavorite={path =>
                setFavorites(prev => prev.filter(f => f.path !== path))
              }
            />
          )}
        </View>
      </View>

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
                    setCurrentPath(vol.path);
                    setSection('explorer');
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
    backgroundColor: theme.bg,
  },
  usbModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.78)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  usbModalCard: {
    width: 480,
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.accent,
    borderRadius: theme.radiusLg,
    padding: 26,
    alignItems: 'center',
  },
  usbModalIcon: {
    fontSize: 44,
    marginBottom: 8,
  },
  usbModalTitle: {
    color: theme.text,
    fontSize: 22,
    fontWeight: '900',
  },
  usbModalSub: {
    color: theme.accent,
    fontSize: 13,
    fontWeight: '700',
    marginTop: 4,
  },
  usbModalDesc: {
    color: theme.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 20,
  },
  usbModalActions: {
    width: '100%',
    gap: 10,
  },
  usbPrimaryBtn: {
    backgroundColor: theme.accent,
    borderWidth: 2,
    borderColor: theme.accent,
    borderRadius: theme.radiusSm,
    paddingVertical: 13,
    alignItems: 'center',
  },
  usbPrimaryText: {
    color: theme.accentText,
    fontSize: 15,
    fontWeight: '900',
  },
  usbSecondaryBtn: {
    backgroundColor: theme.surfaceElevated,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    paddingVertical: 11,
    alignItems: 'center',
  },
  usbSecondaryText: {
    color: theme.text,
    fontSize: 14,
    fontWeight: '700',
  },
});
