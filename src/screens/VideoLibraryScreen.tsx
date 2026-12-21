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
  hasPermission: boolean;
  onRequestPermission: () => void;
  initialVolumeId?: string | null;
  onPlayVideos: (
    videos: VideoItem[],
    startIndex: number,
    sourceLabel: string,
    isEntireDisk: boolean,
  ) => void;
}

export const VideoLibraryScreen: React.FC<VideoLibraryScreenProps> = ({
  volumes,
  hasPermission,
  onRequestPermission,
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
  const [listWidth, setListWidth] = useState<number>(680);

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
  }, [scanVolume, hasPermission]);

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

  const numCols = listWidth >= 840 ? 4 : 3;
  const gridGap = 10;
  const cardWidth = Math.max(
    160,
    Math.floor((listWidth - gridGap * (numCols - 1) - 6) / numCols),
  );
  const thumbWidth = cardWidth - 16;
  const thumbHeight = Math.round(thumbWidth * 0.56);

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={{flex: 1, flexShrink: 1, minWidth: 0}}>
          <View style={styles.titleRow}>
            <Text style={styles.title}>Biblioteca de Videos</Text>
            <View style={styles.ramPill}>
              <Text style={styles.ramPillText}>Solo RAM</Text>
            </View>
          </View>
          <Text style={styles.subtitle} numberOfLines={1}>
            Miniaturas en RAM · Reproduce todo el disco USB de corrido
          </Text>
        </View>

        <View style={styles.headerActions}>
          <TVFocusable
            disabled={videos.length === 0}
            onPress={() => handlePlayEntireDisk(false)}
            style={styles.playAllBtn}>
            <Text style={styles.playAllText}>
              ▶ Todo el disco ({videos.length})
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
            <Text style={styles.toolBtnText}>↻</Text>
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
      <View
        style={{flex: 1, width: '100%'}}
        onLayout={e => {
          const w = Math.floor(e.nativeEvent.layout.width);
          if (w > 100 && Math.abs(w - listWidth) > 4) {
            setListWidth(w);
          }
        }}>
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
            {!hasPermission && (
              <TVFocusable onPress={onRequestPermission} style={styles.playAllBtn}>
                <Text style={styles.playAllText}>
                  🔓 Conceder permiso de almacenamiento
                </Text>
              </TVFocusable>
            )}
          </View>
        ) : (
          <FlatList
            key={`vgrid-${numCols}`}
            data={filteredVideos}
            keyExtractor={item => item.path}
            numColumns={numCols}
            columnWrapperStyle={{gap: gridGap, marginBottom: gridGap}}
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
                style={[styles.videoCard, {width: cardWidth}]}>
                <MediaThumbnail
                  filePath={item.uri || item.path}
                  category="video"
                  width={thumbWidth}
                  height={thumbHeight}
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
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.bg,
    paddingTop: 18,
    paddingBottom: 16,
    paddingLeft: 16,
    paddingRight: 28,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 12,
    flexWrap: 'wrap',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  title: {
    color: theme.text,
    fontSize: 21,
    fontWeight: '800',
  },
  ramPill: {
    backgroundColor: theme.blueSoft,
    borderWidth: 1,
    borderColor: theme.blue,
    borderRadius: 20,
    paddingHorizontal: 9,
    paddingVertical: 2,
  },
  ramPillText: {
    color: '#93C5FD',
    fontSize: 10,
    fontWeight: '700',
  },
  subtitle: {
    color: theme.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  headerActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  playAllBtn: {
    backgroundColor: theme.accent,
    borderWidth: 2,
    borderColor: theme.accent,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  playAllText: {
    color: theme.accentText,
    fontSize: 12,
    fontWeight: '800',
  },
  toolBtn: {
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  toolBtnText: {
    color: theme.text,
    fontSize: 12,
    fontWeight: '700',
  },
  chipRowWrap: {
    maxHeight: 42,
    marginBottom: 8,
  },
  folderRowWrap: {
    maxHeight: 36,
    marginBottom: 10,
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
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  driveChipActive: {
    backgroundColor: theme.accentSoft,
    borderColor: theme.accent,
  },
  driveChipText: {
    color: theme.textSecondary,
    fontSize: 13,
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
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  folderChipActive: {
    backgroundColor: theme.surfaceElevated,
    borderColor: theme.accent,
  },
  folderChipText: {
    color: theme.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  folderChipTextActive: {
    color: theme.text,
    fontWeight: '700',
  },
  gridContent: {
    paddingBottom: 36,
  },
  videoCard: {
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusMd,
    padding: 8,
  },
  videoTitle: {
    color: theme.text,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 7,
    minHeight: 32,
  },
  videoMeta: {
    color: theme.textMuted,
    fontSize: 11,
    marginTop: 3,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  emptyIcon: {
    fontSize: 40,
  },
  emptyText: {
    color: theme.textSecondary,
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
});
