import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  ActivityIndicator,
  FlatList,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {MediaThumbnail} from '../components/MediaThumbnail';
import {TVFocusable} from '../components/TVFocusable';
import {FileManagerAPI, formatBytes} from '../native/fileManager';
import {theme} from '../theme';
import type {StorageVolume, VideoItem} from '../types';

interface VideoLibraryScreenProps {
  volumes: StorageVolume[];
  initialVolumeId?: string | null;
  onPlayVideos: (
    videos: VideoItem[],
    startIndex: number,
    sourceLabel: string,
    isEntireDisk: boolean,
  ) => void;
}

/**
 * Ephemeral Video Library:
 * Scans the selected USB drive or internal storage purely in RAM.
 * No video metadata, history, or thumbnails are ever written to disk.
 */
export const VideoLibraryScreen: React.FC<VideoLibraryScreenProps> = ({
  volumes,
  initialVolumeId,
  onPlayVideos,
}) => {
  const usbFirstVolumes = useMemo(
    () => [...volumes].sort((a, b) => Number(b.isRemovable) - Number(a.isRemovable)),
    [volumes],
  );

  const [selectedVolId, setSelectedVolId] = useState<string | null>(
    initialVolumeId || usbFirstVolumes[0]?.id || null,
  );
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [selectedFolder, setSelectedFolder] = useState<string>('ALL');
  const [includeHidden, setIncludeHidden] = useState(true);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (initialVolumeId) {
      setSelectedVolId(initialVolumeId);
    } else if (!selectedVolId && usbFirstVolumes.length > 0) {
      setSelectedVolId(usbFirstVolumes[0].id);
    }
  }, [initialVolumeId, usbFirstVolumes, selectedVolId]);

  const activeVolume = useMemo(
    () => usbFirstVolumes.find(v => v.id === selectedVolId) || usbFirstVolumes[0],
    [usbFirstVolumes, selectedVolId],
  );

  const scanVolume = useCallback(async () => {
    if (!activeVolume) {
      setVideos([]);
      return;
    }
    setLoading(true);
    setSelectedFolder('ALL');
    try {
      const found = await FileManagerAPI.scanVideosInPath(
        activeVolume.path,
        includeHidden,
      );
      setVideos(found);
    } catch {
      setVideos([]);
    } finally {
      setLoading(false);
    }
  }, [activeVolume, includeHidden]);

  useEffect(() => {
    scanVolume();
  }, [scanVolume]);

  const folders = useMemo(() => {
    const map = new Map<string, number>();
    for (const v of videos) {
      const key = v.folderName || 'Raíz';
      map.set(key, (map.get(key) || 0) + 1);
    }
    return Array.from(map.entries()).map(([name, count]) => ({name, count}));
  }, [videos]);

  const filteredVideos = useMemo(() => {
    if (selectedFolder === 'ALL') {
      return videos;
    }
    return videos.filter(v => (v.folderName || 'Raíz') === selectedFolder);
  }, [videos, selectedFolder]);

  const handlePlayEntireDisk = (shuffle = false) => {
    if (videos.length === 0) {
      return;
    }
    const list = shuffle
      ? [...videos].sort(() => Math.random() - 0.5)
      : videos;
    onPlayVideos(
      list,
      0,
      `${activeVolume?.label || 'Disco'} (Todo el disco)`,
      true,
    );
  };

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.headerRow}>
        <View style={{flex: 1}}>
          <View style={styles.titleRow}>
            <Text style={styles.title}>Biblioteca de Videos</Text>
            <View style={styles.ramPill}>
              <Text style={styles.ramPillText}>Sin guardar datos · Solo RAM</Text>
            </View>
          </View>
          <Text style={styles.subtitle}>
            Explora miniaturas en tiempo real y reproduce todo el disco USB de forma continua
          </Text>
        </View>

        <View style={styles.headerActions}>
          <TVFocusable
            disabled={videos.length === 0}
            onPress={() => handlePlayEntireDisk(false)}
            style={styles.playAllBtn}>
            <Text style={styles.playAllText}>
              ▶ Reproducir todo el disco ({videos.length})
            </Text>
          </TVFocusable>
          <TVFocusable
            disabled={videos.length === 0}
            onPress={() => handlePlayEntireDisk(true)}
            style={styles.toolBtn}>
            <Text style={styles.toolBtnText}>🔀 Aleatorio</Text>
          </TVFocusable>
          <TVFocusable
            onPress={() => setIncludeHidden(h => !h)}
            style={styles.toolBtn}>
            <Text style={styles.toolBtnText}>
              {includeHidden ? '👁 Ocultos: SÍ' : '🙈 Ocultos: NO'}
            </Text>
          </TVFocusable>
          <TVFocusable onPress={scanVolume} style={styles.toolBtn}>
            <Text style={styles.toolBtnText}>↻ Re-escanear</Text>
          </TVFocusable>
        </View>
      </View>

      {/* Drive Selector */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipRowWrap}
        contentContainerStyle={styles.chipRow}>
        {usbFirstVolumes.map((vol, idx) => {
          const active = activeVolume?.id === vol.id;
          return (
            <TVFocusable
              key={vol.id}
              hasTVPreferredFocus={idx === 0}
              onPress={() => setSelectedVolId(vol.id)}
              style={[styles.driveChip, active && styles.driveChipActive]}>
              <Text style={[styles.driveChipText, active && styles.driveChipTextActive]}>
                {vol.isRemovable ? '💽 ' : '📺 '}
                {vol.label}
              </Text>
            </TVFocusable>
          );
        })}
      </ScrollView>

      {/* Folder Filter Chips */}
      {folders.length > 1 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.folderRowWrap}
          contentContainerStyle={styles.chipRow}>
          <TVFocusable
            onPress={() => setSelectedFolder('ALL')}
            style={[
              styles.folderChip,
              selectedFolder === 'ALL' && styles.folderChipActive,
            ]}>
            <Text
              style={[
                styles.folderChipText,
                selectedFolder === 'ALL' && styles.folderChipTextActive,
              ]}>
              Todos ({videos.length})
            </Text>
          </TVFocusable>
          {folders.map(f => {
            const active = selectedFolder === f.name;
            return (
              <TVFocusable
                key={f.name}
                onPress={() => setSelectedFolder(f.name)}
                style={[styles.folderChip, active && styles.folderChipActive]}>
                <Text
                  style={[
                    styles.folderChipText,
                    active && styles.folderChipTextActive,
                  ]}>
                  📁 {f.name} ({f.count})
                </Text>
              </TVFocusable>
            );
          })}
        </ScrollView>
      )}

      {/* Video Grid */}
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.accent} />
          <Text style={styles.emptyText}>
            Escaneando videos en {activeVolume?.label}...
          </Text>
        </View>
      ) : filteredVideos.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.emptyIcon}>🎬</Text>
          <Text style={styles.emptyText}>
            No se encontraron videos en {activeVolume?.label || 'este disco'}
          </Text>
          <Text style={styles.emptySub}>
            Conecta un disco USB con archivos MP4, MKV, AVI, MOV o WEBM.
          </Text>
        </View>
      ) : (
        <FlatList
          data={filteredVideos}
          keyExtractor={item => item.path}
          numColumns={4}
          columnWrapperStyle={styles.gridRow}
          contentContainerStyle={styles.gridContent}
          initialNumToRender={8}
          maxToRenderPerBatch={6}
          windowSize={3}
          removeClippedSubviews
          renderItem={({item, index}) => (
            <TVFocusable
              onPress={() =>
                onPlayVideos(
                  filteredVideos,
                  index,
                  selectedFolder === 'ALL'
                    ? activeVolume?.label || 'Biblioteca'
                    : selectedFolder,
                  selectedFolder === 'ALL',
                )
              }
              style={styles.videoCard}>
              <MediaThumbnail
                filePath={item.path}
                category="video"
                width={186}
                height={108}
                borderRadius={8}
              />
              <Text style={styles.videoTitle} numberOfLines={2}>
                {item.name}
              </Text>
              <Text style={styles.videoMeta} numberOfLines={1}>
                📁 {item.folderName || 'Raíz'} · {formatBytes(item.size)}
              </Text>
            </TVFocusable>
          )}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.bg,
    padding: 24,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    marginBottom: 14,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  title: {
    color: theme.text,
    fontSize: 25,
    fontWeight: '800',
  },
  ramPill: {
    backgroundColor: theme.blueSoft,
    borderWidth: 1,
    borderColor: theme.blue,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  ramPillText: {
    color: '#93C5FD',
    fontSize: 11,
    fontWeight: '700',
  },
  subtitle: {
    color: theme.textSecondary,
    fontSize: 13,
    marginTop: 4,
  },
  headerActions: {
    flexDirection: 'row',
    gap: 8,
  },
  playAllBtn: {
    backgroundColor: theme.accent,
    borderWidth: 2,
    borderColor: theme.accent,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  playAllText: {
    color: theme.accentText,
    fontSize: 14,
    fontWeight: '800',
  },
  toolBtn: {
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  toolBtnText: {
    color: theme.text,
    fontSize: 13,
    fontWeight: '700',
  },
  chipRowWrap: {
    maxHeight: 48,
    marginBottom: 10,
  },
  folderRowWrap: {
    maxHeight: 40,
    marginBottom: 12,
  },
  chipRow: {
    gap: 8,
    alignItems: 'center',
  },
  driveChip: {
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusMd,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  driveChipActive: {
    backgroundColor: theme.accentSoft,
    borderColor: theme.accent,
  },
  driveChipText: {
    color: theme.textSecondary,
    fontSize: 14,
    fontWeight: '700',
  },
  driveChipTextActive: {
    color: theme.accent,
  },
  folderChip: {
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  folderChipActive: {
    backgroundColor: theme.surfaceElevated,
    borderColor: theme.accent,
  },
  folderChipText: {
    color: theme.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  folderChipTextActive: {
    color: theme.text,
    fontWeight: '700',
  },
  gridContent: {
    paddingBottom: 32,
  },
  gridRow: {
    gap: 12,
    marginBottom: 12,
  },
  videoCard: {
    width: 204,
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusMd,
    padding: 8,
  },
  videoTitle: {
    color: theme.text,
    fontSize: 13,
    fontWeight: '700',
    marginTop: 8,
    minHeight: 34,
  },
  videoMeta: {
    color: theme.textMuted,
    fontSize: 11,
    marginTop: 4,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  emptyIcon: {
    fontSize: 44,
  },
  emptyText: {
    color: theme.textSecondary,
    fontSize: 15,
    fontWeight: '600',
  },
  emptySub: {
    color: theme.textMuted,
    fontSize: 13,
  },
});
