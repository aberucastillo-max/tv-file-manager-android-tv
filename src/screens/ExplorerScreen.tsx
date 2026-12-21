import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {MediaThumbnail} from '../components/MediaThumbnail';
import {TVFocusable} from '../components/TVFocusable';
import {FileManagerAPI, formatBytes, formatDate} from '../native/fileManager';
import {theme} from '../theme';
import type {ClipboardState, FileItem, SortKey, VideoItem, ViewMode} from '../types';

interface ExplorerScreenProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  onBackToStorage: () => void;
  clipboard: ClipboardState | null;
  onSetClipboard: (clip: ClipboardState | null) => void;
  onPlayVideos: (videos: VideoItem[], startIndex: number, label: string) => void;
  onToggleFavorite: (label: string, path: string) => void;
  isFavorite: (path: string) => boolean;
}

export const ExplorerScreen: React.FC<ExplorerScreenProps> = ({
  currentPath,
  onNavigate,
  onBackToStorage,
  clipboard,
  onSetClipboard,
  onPlayVideos,
  onToggleFavorite,
  isFavorite,
}) => {
  const [items, setItems] = useState<FileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortAsc, setSortAsc] = useState(true);
  const [showHidden, setShowHidden] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [contextItem, setContextItem] = useState<FileItem | null>(null);
  const [promptMode, setPromptMode] = useState<'newFolder' | 'rename' | null>(null);
  const [promptValue, setPromptValue] = useState('');
  const [previewImageIndex, setPreviewImageIndex] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    try {
      const list = await FileManagerAPI.listDirectory(currentPath, showHidden);
      setItems(list);
    } catch (e: any) {
      setStatusMessage(`No se pudo abrir la carpeta: ${e?.message || 'Error'}`);
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [currentPath, showHidden]);

  useEffect(() => {
    loadDirectory();
  }, [loadDirectory]);

  const sortedItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? items.filter(i => i.name.toLowerCase().includes(q))
      : items;

    return [...filtered].sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) {
        return a.isDirectory ? -1 : 1;
      }
      let cmp = 0;
      if (sortKey === 'name') {
        cmp = a.name.localeCompare(b.name, undefined, {sensitivity: 'base'});
      } else if (sortKey === 'date') {
        cmp = a.lastModified - b.lastModified;
      } else if (sortKey === 'size') {
        cmp = a.size - b.size;
      } else if (sortKey === 'type') {
        cmp = a.extension.localeCompare(b.extension);
      }
      return sortAsc ? cmp : -cmp;
    });
  }, [items, searchQuery, sortKey, sortAsc]);

  const imageItems = useMemo(
    () => sortedItems.filter(i => i.category === 'image'),
    [sortedItems],
  );

  const videoItems = useMemo<VideoItem[]>(
    () =>
      sortedItems
        .filter(i => i.category === 'video')
        .map(v => ({
          ...v,
          folderName: currentPath.split('/').pop() || 'Carpeta',
          folderPath: currentPath,
        })),
    [sortedItems, currentPath],
  );

  const handleGoUp = () => {
    const parts = currentPath.replace(/\/+$/, '').split('/');
    if (parts.length <= 2) {
      onBackToStorage();
      return;
    }
    parts.pop();
    onNavigate(parts.join('/') || '/');
  };

  const handleOpenItem = async (item: FileItem) => {
    if (item.isDirectory) {
      onNavigate(item.path);
      return;
    }
    if (item.category === 'video') {
      const idx = videoItems.findIndex(v => v.path === item.path);
      onPlayVideos(videoItems, idx >= 0 ? idx : 0, currentPath.split('/').pop() || 'Videos');
      return;
    }
    if (item.category === 'image') {
      const idx = imageItems.findIndex(img => img.path === item.path);
      if (idx >= 0) {
        setPreviewImageIndex(idx);
      }
      return;
    }
    if (item.category === 'apk') {
      try {
        const res = await FileManagerAPI.installApk(item.path);
        if (res === 'PERMISSION_REQUIRED') {
          setStatusMessage('Habilita "Instalar apps desconocidas" y vuelve a intentar.');
        }
      } catch (e: any) {
        setStatusMessage(`Error al instalar APK: ${e?.message}`);
      }
      return;
    }
    setContextItem(item);
  };

  const handlePaste = async () => {
    if (!clipboard) {
      return;
    }
    try {
      setStatusMessage(
        clipboard.mode === 'copy'
          ? `Copiando ${clipboard.item.name}...`
          : `Moviendo ${clipboard.item.name}...`,
      );
      if (clipboard.mode === 'copy') {
        await FileManagerAPI.copyFile(clipboard.item.path, currentPath);
      } else {
        await FileManagerAPI.moveFile(clipboard.item.path, currentPath);
        onSetClipboard(null);
      }
      setStatusMessage('Operación completada.');
      loadDirectory();
    } catch (e: any) {
      setStatusMessage(`Error al pegar: ${e?.message}`);
    }
  };

  const handleDelete = (item: FileItem) => {
    setContextItem(null);
    Alert.alert(
      'Eliminar archivo',
      `¿Seguro que quieres eliminar "${item.name}"?`,
      [
        {text: 'Cancelar', style: 'cancel'},
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: async () => {
            try {
              await FileManagerAPI.deleteFile(item.path);
              loadDirectory();
            } catch (e: any) {
              setStatusMessage(`Error al eliminar: ${e?.message}`);
            }
          },
        },
      ],
    );
  };

  const handleExtractZip = async (item: FileItem) => {
    setContextItem(null);
    try {
      setStatusMessage(`Extrayendo ${item.name}...`);
      await FileManagerAPI.extractZip(item.path, currentPath);
      setStatusMessage('ZIP extraído correctamente.');
      loadDirectory();
    } catch (e: any) {
      setStatusMessage(`Error al extraer ZIP: ${e?.message}`);
    }
  };

  const handlePromptConfirm = async () => {
    const val = promptValue.trim();
    if (!val) {
      return;
    }
    try {
      if (promptMode === 'newFolder') {
        await FileManagerAPI.createFolder(currentPath, val);
      } else if (promptMode === 'rename' && contextItem) {
        await FileManagerAPI.renameFile(contextItem.path, val);
      }
      setPromptMode(null);
      setContextItem(null);
      setPromptValue('');
      loadDirectory();
    } catch (e: any) {
      setStatusMessage(`Error: ${e?.message}`);
    }
  };

  const cycleViewMode = () => {
    setViewMode(prev =>
      prev === 'grid' ? 'list' : prev === 'list' ? 'details' : 'grid',
    );
  };

  const cycleSort = () => {
    const order: SortKey[] = ['name', 'date', 'size', 'type'];
    const nextIdx = (order.indexOf(sortKey) + 1) % order.length;
    setSortKey(order[nextIdx]);
  };

  const renderGridItem = ({item}: {item: FileItem}) => (
    <TVFocusable
      onPress={() => handleOpenItem(item)}
      onLongPress={() => setContextItem(item)}
      style={styles.gridCard}>
      <MediaThumbnail
        filePath={item.path}
        category={item.category}
        width={176}
        height={104}
        borderRadius={8}
      />
      <Text style={styles.gridName} numberOfLines={2}>
        {item.name}
      </Text>
      <View style={styles.gridMetaRow}>
        <Text style={styles.gridMeta}>
          {item.isDirectory ? 'Carpeta' : formatBytes(item.size)}
        </Text>
        <TVFocusable
          onPress={() => setContextItem(item)}
          style={styles.dotsBtn}>
          <Text style={styles.dotsText}>⋮</Text>
        </TVFocusable>
      </View>
    </TVFocusable>
  );

  const renderListItem = ({item}: {item: FileItem}) => (
    <TVFocusable
      onPress={() => handleOpenItem(item)}
      onLongPress={() => setContextItem(item)}
      style={styles.listRow}>
      <MediaThumbnail
        filePath={item.path}
        category={item.category}
        width={68}
        height={44}
        borderRadius={6}
        showBadge={false}
      />
      <View style={styles.listInfo}>
        <Text style={styles.listName} numberOfLines={1}>
          {item.name}
        </Text>
        {viewMode === 'details' && (
          <Text style={styles.listSub}>
            {item.isDirectory ? 'Carpeta' : `${item.extension.toUpperCase() || 'ARCHIVO'} · ${formatBytes(item.size)}`} · {formatDate(item.lastModified)}
          </Text>
        )}
      </View>
      {viewMode === 'list' && (
        <Text style={styles.listSize}>
          {item.isDirectory ? 'Carpeta' : formatBytes(item.size)}
        </Text>
      )}
      <TVFocusable
        onPress={() => setContextItem(item)}
        style={styles.rowMenuBtn}>
        <Text style={styles.rowMenuBtnText}>Opciones</Text>
      </TVFocusable>
    </TVFocusable>
  );

  const currentFolderName = currentPath.split('/').pop() || currentPath;

  return (
    <View style={styles.container}>
      {/* Top Path & Action Bar */}
      <View style={styles.topBar}>
        <TVFocusable onPress={handleGoUp} style={styles.toolBtn}>
          <Text style={styles.toolBtnText}>← Subir</Text>
        </TVFocusable>
        <View style={styles.pathBox}>
          <Text style={styles.pathTitle} numberOfLines={1}>
            {currentFolderName}
          </Text>
          <Text style={styles.pathFull} numberOfLines={1}>
            {currentPath}
          </Text>
        </View>
        <TextInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Buscar aquí..."
          placeholderTextColor={theme.textMuted}
          style={styles.searchInput}
        />
      </View>

      {/* Secondary Toolbar */}
      <View style={styles.toolbar}>
        <TVFocusable onPress={cycleViewMode} style={styles.toolBtn}>
          <Text style={styles.toolBtnText}>
            Vista: {viewMode === 'grid' ? 'Cuadrícula' : viewMode === 'list' ? 'Lista' : 'Detalles'}
          </Text>
        </TVFocusable>

        <TVFocusable onPress={cycleSort} style={styles.toolBtn}>
          <Text style={styles.toolBtnText}>Orden: {sortKey.toUpperCase()}</Text>
        </TVFocusable>

        <TVFocusable onPress={() => setSortAsc(s => !s)} style={styles.toolBtn}>
          <Text style={styles.toolBtnText}>{sortAsc ? '↑ A-Z' : '↓ Z-A'}</Text>
        </TVFocusable>

        <TVFocusable
          onPress={() => setShowHidden(h => !h)}
          style={styles.toolBtn}>
          <Text style={styles.toolBtnText}>
            {showHidden ? '👁 Ocultos: SÍ' : '🙈 Ocultos: NO'}
          </Text>
        </TVFocusable>

        <TVFocusable
          onPress={() => {
            setPromptValue('');
            setPromptMode('newFolder');
          }}
          style={styles.toolBtn}>
          <Text style={styles.toolBtnText}>+ Carpeta</Text>
        </TVFocusable>

        <TVFocusable
          onPress={() => onToggleFavorite(currentFolderName, currentPath)}
          style={styles.toolBtn}>
          <Text style={styles.toolBtnText}>
            {isFavorite(currentPath) ? '★ Favorito' : '☆ Favorito'}
          </Text>
        </TVFocusable>

        {videoItems.length > 0 && (
          <TVFocusable
            onPress={() => onPlayVideos(videoItems, 0, currentFolderName)}
            style={styles.playFolderBtn}>
            <Text style={styles.playFolderText}>
              ▶ Reproducir {videoItems.length} video(s)
            </Text>
          </TVFocusable>
        )}

        {clipboard && (
          <TVFocusable onPress={handlePaste} style={styles.pasteBtn}>
            <Text style={styles.pasteBtnText}>
              📋 Pegar ({clipboard.mode === 'copy' ? 'Copiar' : 'Mover'}: {clipboard.item.name})
            </Text>
          </TVFocusable>
        )}
      </View>

      {statusMessage && (
        <View style={styles.statusBanner}>
          <Text style={styles.statusText}>{statusMessage}</Text>
          <TVFocusable
            onPress={() => setStatusMessage(null)}
            style={styles.statusClose}>
            <Text style={styles.statusCloseText}>✕</Text>
          </TVFocusable>
        </View>
      )}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.accent} />
          <Text style={styles.emptyText}>Cargando archivos...</Text>
        </View>
      ) : sortedItems.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.emptyText}>Esta carpeta está vacía</Text>
        </View>
      ) : (
        <FlatList
          key={viewMode}
          data={sortedItems}
          keyExtractor={item => item.path}
          numColumns={viewMode === 'grid' ? 4 : 1}
          columnWrapperStyle={viewMode === 'grid' ? styles.gridRow : undefined}
          contentContainerStyle={styles.listContent}
          initialNumToRender={8}
          maxToRenderPerBatch={6}
          windowSize={3}
          removeClippedSubviews
          renderItem={viewMode === 'grid' ? renderGridItem : renderListItem}
        />
      )}

      {/* Context Menu Modal (Copy, Move, Rename, Delete, Extract ZIP, Install APK) */}
      <Modal
        visible={!!contextItem && !promptMode}
        transparent
        animationType="none"
        onRequestClose={() => setContextItem(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle} numberOfLines={2}>
              {contextItem?.name}
            </Text>
            <Text style={styles.modalSub}>
              {contextItem?.isDirectory
                ? 'Carpeta'
                : `${formatBytes(contextItem?.size || 0)} · ${formatDate(contextItem?.lastModified || 0)}`}
            </Text>

            <View style={styles.modalActions}>
              <TVFocusable
                hasTVPreferredFocus
                onPress={() => {
                  if (contextItem) {
                    const target = contextItem;
                    setContextItem(null);
                    handleOpenItem(target);
                  }
                }}
                style={styles.modalBtn}>
                <Text style={styles.modalBtnText}>
                  {contextItem?.category === 'video'
                    ? '▶ Reproducir video'
                    : contextItem?.category === 'apk'
                    ? '🤖 Instalar APK'
                    : '📂 Abrir'}
                </Text>
              </TVFocusable>

              <TVFocusable
                onPress={() => {
                  if (contextItem) {
                    onSetClipboard({mode: 'copy', item: contextItem});
                    setStatusMessage(`Copiado al portapapeles: ${contextItem.name}. Ve a la carpeta destino y pulsa Pegar.`);
                    setContextItem(null);
                  }
                }}
                style={styles.modalBtn}>
                <Text style={styles.modalBtnText}>📄 Copiar</Text>
              </TVFocusable>

              <TVFocusable
                onPress={() => {
                  if (contextItem) {
                    onSetClipboard({mode: 'move', item: contextItem});
                    setStatusMessage(`Listo para mover: ${contextItem.name}. Ve a la carpeta destino y pulsa Pegar.`);
                    setContextItem(null);
                  }
                }}
                style={styles.modalBtn}>
                <Text style={styles.modalBtnText}>✂️ Mover / Cortar</Text>
              </TVFocusable>

              {contextItem?.extension === 'zip' && (
                <TVFocusable
                  onPress={() => handleExtractZip(contextItem)}
                  style={styles.modalBtn}>
                  <Text style={styles.modalBtnText}>🗜️ Extraer ZIP aquí</Text>
                </TVFocusable>
              )}

              <TVFocusable
                onPress={() => {
                  setPromptValue(contextItem?.name || '');
                  setPromptMode('rename');
                }}
                style={styles.modalBtn}>
                <Text style={styles.modalBtnText}>✏️ Renombrar</Text>
              </TVFocusable>

              <TVFocusable
                onPress={() => contextItem && handleDelete(contextItem)}
                style={[styles.modalBtn, styles.modalDangerBtn]}>
                <Text style={[styles.modalBtnText, {color: theme.red}]}>
                  🗑️ Eliminar
                </Text>
              </TVFocusable>

              <TVFocusable
                onPress={() => setContextItem(null)}
                style={styles.modalBtn}>
                <Text style={styles.modalBtnText}>Cancelar</Text>
              </TVFocusable>
            </View>
          </View>
        </View>
      </Modal>

      {/* New Folder / Rename Modal */}
      <Modal
        visible={!!promptMode}
        transparent
        animationType="none"
        onRequestClose={() => setPromptMode(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {promptMode === 'newFolder' ? 'Nueva carpeta' : 'Renombrar'}
            </Text>
            <TextInput
              value={promptValue}
              onChangeText={setPromptValue}
              autoFocus
              placeholder="Escribe el nombre..."
              placeholderTextColor={theme.textMuted}
              style={styles.modalInput}
            />
            <View style={styles.promptBtns}>
              <TVFocusable
                onPress={() => setPromptMode(null)}
                style={styles.toolBtn}>
                <Text style={styles.toolBtnText}>Cancelar</Text>
              </TVFocusable>
              <TVFocusable
                onPress={handlePromptConfirm}
                style={styles.playFolderBtn}>
                <Text style={styles.playFolderText}>Guardar</Text>
              </TVFocusable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Full-Screen Image Viewer Modal */}
      <Modal
        visible={previewImageIndex !== null}
        transparent={false}
        animationType="none"
        onRequestClose={() => setPreviewImageIndex(null)}>
        {previewImageIndex !== null && imageItems[previewImageIndex] && (
          <View style={styles.imageViewer}>
            <Image
              source={{uri: `file://${imageItems[previewImageIndex].path}`}}
              style={styles.fullImage}
              resizeMode="contain"
            />
            <View style={styles.imageOverlayTop}>
              <Text style={styles.imageTitle} numberOfLines={1}>
                {imageItems[previewImageIndex].name} ({previewImageIndex + 1}/{imageItems.length})
              </Text>
              <View style={styles.imageControls}>
                <TVFocusable
                  onPress={() =>
                    setPreviewImageIndex(i =>
                      i !== null ? (i - 1 + imageItems.length) % imageItems.length : 0,
                    )
                  }
                  style={styles.toolBtn}>
                  <Text style={styles.toolBtnText}>← Anterior</Text>
                </TVFocusable>
                <TVFocusable
                  onPress={() =>
                    setPreviewImageIndex(i =>
                      i !== null ? (i + 1) % imageItems.length : 0,
                    )
                  }
                  style={styles.toolBtn}>
                  <Text style={styles.toolBtnText}>Siguiente →</Text>
                </TVFocusable>
                <TVFocusable
                  hasTVPreferredFocus
                  onPress={() => setPreviewImageIndex(null)}
                  style={styles.playFolderBtn}>
                  <Text style={styles.playFolderText}>Cerrar</Text>
                </TVFocusable>
              </View>
            </View>
          </View>
        )}
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.bg,
    padding: 22,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  pathBox: {
    flex: 1,
  },
  pathTitle: {
    color: theme.text,
    fontSize: 20,
    fontWeight: '800',
  },
  pathFull: {
    color: theme.textMuted,
    fontSize: 12,
  },
  searchInput: {
    width: 220,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    color: theme.text,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
  },
  toolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  toolBtn: {
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  toolBtnText: {
    color: theme.text,
    fontSize: 13,
    fontWeight: '700',
  },
  playFolderBtn: {
    backgroundColor: theme.accent,
    borderWidth: 2,
    borderColor: theme.accent,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  playFolderText: {
    color: theme.accentText,
    fontSize: 13,
    fontWeight: '800',
  },
  pasteBtn: {
    backgroundColor: theme.green,
    borderWidth: 2,
    borderColor: theme.green,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  pasteBtnText: {
    color: '#0B0F17',
    fontSize: 13,
    fontWeight: '800',
  },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: theme.surfaceElevated,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginBottom: 10,
  },
  statusText: {
    color: theme.accent,
    fontSize: 13,
    fontWeight: '600',
  },
  statusClose: {
    padding: 4,
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: 6,
  },
  statusCloseText: {
    color: theme.textSecondary,
    fontSize: 14,
  },
  listContent: {
    paddingBottom: 32,
  },
  gridRow: {
    gap: 12,
    marginBottom: 12,
  },
  gridCard: {
    width: 196,
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusMd,
    padding: 8,
  },
  gridName: {
    color: theme.text,
    fontSize: 13,
    fontWeight: '700',
    marginTop: 8,
    minHeight: 34,
  },
  gridMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  gridMeta: {
    color: theme.textMuted,
    fontSize: 11,
  },
  dotsBtn: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  dotsText: {
    color: theme.textSecondary,
    fontSize: 15,
    fontWeight: '800',
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    padding: 10,
    marginBottom: 8,
    gap: 14,
  },
  listInfo: {
    flex: 1,
  },
  listName: {
    color: theme.text,
    fontSize: 15,
    fontWeight: '700',
  },
  listSub: {
    color: theme.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  listSize: {
    color: theme.textSecondary,
    fontSize: 13,
    width: 90,
    textAlign: 'right',
  },
  rowMenuBtn: {
    backgroundColor: theme.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  rowMenuBtnText: {
    color: theme.text,
    fontSize: 12,
    fontWeight: '700',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  emptyText: {
    color: theme.textSecondary,
    fontSize: 15,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCard: {
    width: 420,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radiusLg,
    padding: 22,
  },
  modalTitle: {
    color: theme.text,
    fontSize: 18,
    fontWeight: '800',
  },
  modalSub: {
    color: theme.textSecondary,
    fontSize: 12,
    marginTop: 4,
    marginBottom: 16,
  },
  modalActions: {
    gap: 8,
  },
  modalBtn: {
    backgroundColor: theme.surfaceElevated,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  modalDangerBtn: {
    backgroundColor: theme.redSoft,
    borderColor: 'rgba(239,68,68,0.35)',
  },
  modalBtnText: {
    color: theme.text,
    fontSize: 14,
    fontWeight: '700',
  },
  modalInput: {
    backgroundColor: theme.bg,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    color: theme.text,
    padding: 12,
    marginTop: 14,
    marginBottom: 18,
    fontSize: 15,
  },
  promptBtns: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
  imageViewer: {
    flex: 1,
    backgroundColor: '#000',
  },
  fullImage: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  imageOverlayTop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(17,22,31,0.82)',
    paddingHorizontal: 24,
    paddingVertical: 14,
  },
  imageTitle: {
    color: theme.text,
    fontSize: 16,
    fontWeight: '700',
    flex: 1,
    marginRight: 16,
  },
  imageControls: {
    flexDirection: 'row',
    gap: 10,
  },
});
