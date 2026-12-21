import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {ActivityIndicator, FlatList, StyleSheet, Text, View} from 'react-native';
import {MediaThumbnail} from '../components/MediaThumbnail';
import {TVFocusable} from '../components/TVFocusable';
import {FileManagerAPI, formatBytes, formatDate} from '../native/fileManager';
import {theme} from '../theme';
import type {BrowseCategory, StorageVolume, VideoItem} from '../types';

const CATEGORY_INFO: Record<BrowseCategory, {icon: string; label: string}> = {
  image: {icon: '🖼️', label: 'Imágenes'},
  audio: {icon: '🎵', label: 'Música'},
  document: {icon: '📄', label: 'Documentos'},
  archive: {icon: '🗜️', label: 'Comprimidos'},
};

interface CategoryScreenProps {
  category: BrowseCategory;
  volumes: StorageVolume[];
  /** Opens the file's folder in the Explorer (preview, open with, copy...). */
  onOpenFolder: (folderPath: string) => void;
}

/** Every file of one type (images, music, documents, archives) across all drives. */
export const CategoryScreen: React.FC<CategoryScreenProps> = ({
  category,
  volumes,
  onOpenFolder,
}) => {
  const [volumeId, setVolumeId] = useState<string>('ALL');
  const [items, setItems] = useState<VideoItem[]>([]);
  const [loading, setLoading] = useState(false);
  const scanSeqRef = useRef(0);
  const info = CATEGORY_INFO[category];

  const usbFirst = useMemo(
    () => [...volumes].sort((a, b) => Number(b.isRemovable) - Number(a.isRemovable)),
    [volumes],
  );

  const scan = useCallback(async () => {
    const seq = ++scanSeqRef.current;
    setLoading(true);
    setItems([]);
    const targets =
      volumeId === 'ALL' ? usbFirst : usbFirst.filter(v => v.id === volumeId);
    const collected: VideoItem[] = [];
    const seen = new Set<string>();
    for (const vol of targets) {
      try {
        const found = await FileManagerAPI.scanCategoryInPath(vol.path, category, true);
        for (const f of found) {
          if (!seen.has(f.path)) {
            seen.add(f.path);
            collected.push(f);
          }
        }
      } catch {
        // Unreadable drive: skip it
      }
      if (seq !== scanSeqRef.current) {
        return;
      }
      // Show results drive by drive instead of waiting for all of them
      setItems([...collected].sort((a, b) => b.lastModified - a.lastModified));
    }
    if (seq === scanSeqRef.current) {
      setLoading(false);
    }
  }, [category, volumeId, usbFirst]);

  useEffect(() => {
    scan();
  }, [scan]);

  const showThumbs = category === 'image';

  const renderItem = ({item}: {item: VideoItem}) => (
    <TVFocusable
      onPress={() => onOpenFolder(item.folderPath)}
      style={styles.row}
      focusedStyle={styles.rowFocused}>
      <MediaThumbnail
        filePath={item.uri || item.path}
        category={showThumbs ? 'image' : item.category}
        width={72}
        height={46}
        borderRadius={6}
        showBadge={false}
      />
      <View style={styles.rowInfo}>
        <Text style={styles.rowName} numberOfLines={1}>
          {item.name}
        </Text>
        <Text style={styles.rowSub} numberOfLines={1}>
          📁 {item.folderPath} · {formatBytes(item.size)} · {formatDate(item.lastModified)}
        </Text>
      </View>
      <Text style={styles.rowHint}>Abrir carpeta →</Text>
    </TVFocusable>
  );

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>
          {info.icon} {info.label}
        </Text>
        <Text style={styles.count}>
          {loading ? 'Buscando…' : `${items.length} archivos`}
        </Text>
      </View>

      <View style={styles.chips}>
        <TVFocusable
          hasTVPreferredFocus
          onPress={() => setVolumeId('ALL')}
          style={[styles.chip, volumeId === 'ALL' && styles.chipActive]}
          focusedStyle={styles.rowFocused}>
          <Text style={styles.chipText}>Todos los discos</Text>
        </TVFocusable>
        {usbFirst.map(v => (
          <TVFocusable
            key={v.id}
            onPress={() => setVolumeId(v.id)}
            style={[styles.chip, volumeId === v.id && styles.chipActive]}
            focusedStyle={styles.rowFocused}>
            <Text style={styles.chipText} numberOfLines={1}>
              {v.isRemovable ? '💽' : '📺'} {v.label}
            </Text>
          </TVFocusable>
        ))}
        <TVFocusable onPress={scan} style={styles.chip} focusedStyle={styles.rowFocused}>
          <Text style={styles.chipText}>↻ Actualizar</Text>
        </TVFocusable>
      </View>

      {items.length === 0 ? (
        <View style={styles.center}>
          {loading ? (
            <>
              <ActivityIndicator size="large" color={theme.accent} />
              <Text style={styles.emptyText}>Buscando {info.label.toLowerCase()}…</Text>
            </>
          ) : (
            <Text style={styles.emptyText}>No se encontraron {info.label.toLowerCase()}.</Text>
          )}
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={i => i.path}
          renderItem={renderItem}
          initialNumToRender={10}
          maxToRenderPerBatch={8}
          windowSize={5}
          removeClippedSubviews
          contentContainerStyle={styles.list}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: theme.bg, padding: 24},
  header: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  title: {color: theme.text, fontSize: 24, fontWeight: '800'},
  count: {color: theme.textSecondary, fontSize: 13, fontWeight: '700'},
  chips: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12},
  chip: {
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 12,
    paddingVertical: 8,
    maxWidth: 240,
  },
  chipActive: {backgroundColor: theme.accentSoft, borderColor: 'rgba(255, 168, 0, 0.5)'},
  chipText: {color: theme.text, fontSize: 13, fontWeight: '700'},
  list: {paddingBottom: 32, paddingHorizontal: 4},
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    padding: 8,
    marginBottom: 7,
  },
  rowFocused: {backgroundColor: theme.focusBg, borderColor: theme.focusRing},
  rowInfo: {flex: 1, minWidth: 0},
  rowName: {color: theme.text, fontSize: 14, fontWeight: '700'},
  rowSub: {color: theme.textSecondary, fontSize: 11, marginTop: 3},
  rowHint: {color: theme.textSecondary, fontSize: 12, fontWeight: '700'},
  center: {flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10},
  emptyText: {color: theme.textSecondary, fontSize: 15},
});
