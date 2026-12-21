import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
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
import {AccessDiagnostics, AdbGrantHint} from '../components/AdbGrantHint';
import {MediaThumbnail} from '../components/MediaThumbnail';
import {TVFocusable} from '../components/TVFocusable';
import {FileManagerAPI, formatBytes, formatDate} from '../native/fileManager';
import {theme} from '../theme';
import type {
  ClipboardState,
  FileItem,
  SortKey,
  StorageAccessInfo,
  VideoItem,
  ViewMode,
  VolumeAccessState,
} from '../types';

interface ExplorerScreenProps {
  currentPath: string;
  hasPermission: boolean;
  accessInfo: StorageAccessInfo | null;
  onRequestPermission: () => void;
  onOpenAppSettings: () => void;
  onNavigate: (path: string) => void;
  onGoUp: () => void;
  clipboard: ClipboardState | null;
  onSetClipboard: (clip: ClipboardState | null) => void;
  onPlayVideos: (videos: VideoItem[], startIndex: number, label: string) => void;
  onToggleFavorite: (label: string, path: string) => void;
  isFavorite: (path: string) => boolean;
}

export const ExplorerScreen: React.FC<ExplorerScreenProps> = ({
  currentPath,
  hasPermission,
  accessInfo,
  onRequestPermission,
  onOpenAppSettings,
  onNavigate,
  onGoUp,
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
  const [listWidth, setListWidth] = useState<number>(680);

  // Ignores late answers from a folder the user already left (fast D-Pad navigation)
  const loadSeqRef = useRef(0);
  const loadDirectory = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      const list = await FileManagerAPI.listDirectory(currentPath, showHidden);
      if (seq !== loadSeqRef.current) {
        return;
      }
      setItems(list);
    } catch (e: any) {
      if (seq !== loadSeqRef.current) {
        return;
      }
      setStatusMessage(`No se pudo leer la carpeta: ${e?.message || 'Falta permiso'}`);
      setItems([]);
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [currentPath, showHidden]);

  useEffect(() => {
    loadDirectory();
  }, [loadDirectory, hasPermission]);

  // USB drive without full access: offer to grant it once in Android's picker
  const [volAccess, setVolAccess] = useState<VolumeAccessState | null>(null);
  const [volAccessTick, setVolAccessTick] = useState(0);
  useEffect(() => {
    let cancelled = false;
    FileManagerAPI.getVolumeAccessState(currentPath)
      .then(st => !cancelled && setVolAccess(st))
      .catch(() => !cancelled && setVolAccess(null));
    return () => {
      cancelled = true;
    };
  }, [currentPath, volAccessTick, hasPermission]);

  const needsDriveAccess =
    !!volAccess && volAccess.isRemovable && !volAccess.fullAccess && !volAccess.granted;

  const handleGrantDriveAccess = async () => {
    try {
      const ok = await FileManagerAPI.requestVolumeAccess(currentPath);
      if (ok) {
        setStatusMessage('Acceso al disco concedido. Ahora se muestran todos los archivos.');
        setVolAccessTick(n => n + 1);
        loadDirectory();
      } else {
        setStatusMessage('No se concedió el acceso. Elige el disco y pulsa "Permitir".');
      }
    } catch (e: any) {
      setStatusMessage(`No se pudo pedir acceso: ${e?.message || 'error'}`);
    }
  };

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

  // Dynamic responsive grid sizing so right-hand items NEVER get clipped on 960dp TVs
  const numCols = listWidth >= 840 ? 4 : 3;
  const gridGap = 10;
  const cardWidth = Math.max(
    160,
    Math.floor((listWidth - gridGap * (numCols - 1) - 6) / numCols),
  );
  const thumbWidth = cardWidth - 16;
  const thumbHeight = Math.round(thumbWidth * 0.56);

  const renderGridItem = ({item}: {item: FileItem}) => {
    const isHiddenItem = item.name.startsWith('.');
    return (
      <TVFocusable
        onPress={() => handleOpenItem(item)}
        onLongPress={() => setContextItem(item)}
        style={[styles.gridCard, {width: cardWidth}]}
        focusedStyle={styles.cardFocused}>
        <MediaThumbnail
          filePath={item.uri || item.path}
          category={item.category}
          width={thumbWidth}
          height={thumbHeight}
          borderRadius={8}
        />
        <Text style={styles.gridName} numberOfLines={2}>
          {isHiddenItem ? '👁 ' : ''}
          {item.name}
        </Text>
        <View style={styles.gridMetaRow}>
          <Text style={styles.gridMeta} numberOfLines={1}>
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
  };

  const renderListItem = ({item}: {item: FileItem}) => {
    const isHiddenItem = item.name.startsWith('.');
    return (
      <TVFocusable
        onPress={() => handleOpenItem(item)}
        onLongPress={() => setContextItem(item)}
        style={styles.listRow}
        focusedStyle={styles.cardFocused}>
        <MediaThumbnail
          filePath={item.uri || item.path}
          category={item.category}
          width={64}
          height={42}
          borderRadius={6}
          showBadge={false}
        />
        <View style={styles.listInfo}>
          <Text style={styles.listName} numberOfLines={2}>
            {isHiddenItem ? '👁 ' : ''}
            {item.name}
          </Text>
          {viewMode === 'details' && (
            <Text style={styles.listSub} numberOfLines={1}>
              {item.isDirectory
                ? 'Carpeta'
                : `${item.extension.toUpperCase() || 'ARCHIVO'} · ${formatBytes(item.size)}`}{' '}
              · {formatDate(item.lastModified)}
            </Text>
          )}
        </View>
        {viewMode === 'list' && (
          <Text style={styles.listSize} numberOfLines={1}>
            {item.isDirectory ? 'Carpeta' : formatBytes(item.size)}
          </Text>
        )}
        <TVFocusable
          onPress={() => setContextItem(item)}
          style={styles.rowMenuBtn}>
          <Text style={styles.rowMenuBtnText}>⋮ Opciones</Text>
        </TVFocusable>
      </TVFocusable>
    );
  };

  const currentFolderName = currentPath.split('/').pop() || currentPath;

  return (
    <View style={styles.container}>
      {/* Top Path & Action Bar */}
      <View style={styles.topBar}>
        <TVFocusable onPress={onGoUp} style={styles.toolBtn}>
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
          placeholder="Buscar..."
          placeholderTextColor={theme.textMuted}
          style={styles.searchInput}
        />
      </View>

      {/* Secondary Toolbar */}
      <View style={styles.toolbar}>
        <TVFocusable onPress={cycleViewMode} style={styles.toolBtn}>
          <Text style={styles.toolBtnText}>
            Vista:{' '}
            {viewMode === 'grid'
              ? 'Cuadrícula'
              : viewMode === 'list'
              ? 'Lista'
              : 'Detalles'}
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
              ▶ Reproducir ({videoItems.length})
            </Text>
          </TVFocusable>
        )}

        {clipboard && (
          <TVFocusable onPress={handlePaste} style={styles.pasteBtn}>
            <Text style={styles.pasteBtnText} numberOfLines={1}>
              📋 Pegar ({clipboard.mode === 'copy' ? 'Copiar' : 'Mover'})
            </Text>
          </TVFocusable>
        )}
      </View>

      {needsDriveAccess && volAccess?.pickerAvailable && (
        <View style={styles.permInlineCard}>
          <View style={{flex: 1, flexShrink: 1}}>
            <Text style={styles.permInlineTitle}>
              Android oculta parte del contenido de este disco USB
            </Text>
            <Text style={styles.permInlineSub}>
              Pulsa "Dar acceso a este disco", elige el disco en la ventana de Android y pulsa
              "Permitir" (o "Usar esta carpeta"). Solo se hace una vez.
            </Text>
          </View>
          <TVFocusable
            hasTVPreferredFocus
            onPress={handleGrantDriveAccess}
            style={styles.playFolderBtn}>
            <Text style={styles.playFolderText}>🔓 Dar acceso a este disco</Text>
          </TVFocusable>
        </View>
      )}

      {!hasPermission && !(needsDriveAccess && volAccess?.pickerAvailable) && !volAccess?.granted && (
        <View style={styles.permInlineCard}>
          <View style={{flex: 1, flexShrink: 1}}>
            <Text style={styles.permInlineTitle}>
              Falta permiso para ver archivos y carpetas ocultas
            </Text>
            <Text style={styles.permInlineSub}>
              Sin "Acceso a todos los archivos", Android oculta carpetas con punto (.) y muestra carpetas vacías.
            </Text>
          </View>
          <TVFocusable onPress={onRequestPermission} style={styles.playFolderBtn}>
            <Text style={styles.playFolderText}>🔓 Activar acceso</Text>
          </TVFocusable>
          <TVFocusable onPress={onOpenAppSettings} style={styles.toolBtn}>
            <Text style={styles.toolBtnText}>⚙️ Ajustes App</Text>
          </TVFocusable>
        </View>
      )}

      {statusMessage && (
        <View style={styles.statusBanner}>
          <Text style={styles.statusText} numberOfLines={2}>
            {statusMessage}
          </Text>
          <TVFocusable
            onPress={() => setStatusMessage(null)}
            style={styles.statusClose}>
            <Text style={styles.statusCloseText}>✕</Text>
          </TVFocusable>
        </View>
      )}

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
            <Text style={styles.emptyText}>Cargando archivos...</Text>
          </View>
        ) : sortedItems.length === 0 ? (
          <View style={styles.center}>
            <Text style={styles.emptyText}>
              {!hasPermission && !volAccess?.granted
                ? 'Android bloqueó el listado de archivos en esta carpeta.'
                : 'Esta carpeta no contiene archivos.'}
            </Text>
            {accessInfo && <AccessDiagnostics info={accessInfo} />}
            {accessInfo && !accessInfo.fullAccess && !accessInfo.allFilesScreenAvailable && (
              <AdbGrantHint info={accessInfo} />
            )}
            {!hasPermission && (
              <View style={{flexDirection: 'row', gap: 10, marginTop: 8}}>
                <TVFocusable
                  onPress={onRequestPermission}
                  style={styles.playFolderBtn}>
                  <Text style={styles.playFolderText}>
                    🔓 Conceder Acceso a todos los archivos
                  </Text>
                </TVFocusable>
                <TVFocusable onPress={onOpenAppSettings} style={styles.toolBtn}>
                  <Text style={styles.toolBtnText}>⚙️ Permisos en Ajustes</Text>
                </TVFocusable>
              </View>
            )}
          </View>
        ) : (
          <FlatList
            key={viewMode === 'grid' ? `grid-${numCols}` : viewMode}
            data={sortedItems}
            keyExtractor={item => item.path}
            numColumns={viewMode === 'grid' ? numCols : 1}
            columnWrapperStyle={
              viewMode === 'grid' ? {gap: gridGap, marginBottom: gridGap} : undefined
            }
            contentContainerStyle={styles.listContent}
            initialNumToRender={8}
            maxToRenderPerBatch={6}
            windowSize={3}
            removeClippedSubviews
            renderItem={viewMode === 'grid' ? renderGridItem : renderListItem}
          />
        )}
      </View>

      {/* Context Menu Modal */}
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
                    setStatusMessage(
                      `Copiado: ${contextItem.name}. Abre la carpeta destino y pulsa Pegar.`,
                    );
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
                    setStatusMessage(
                      `Listo para mover: ${contextItem.name}. Abre la carpeta destino y pulsa Pegar.`,
                    );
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
                {imageItems[previewImageIndex].name} ({previewImageIndex + 1}/
                {imageItems.length})
              </Text>
              <View style={styles.imageControls}>
                <TVFocusable
                  onPress={() =>
                    setPreviewImageIndex(i =>
                      i !== null
                        ? (i - 1 + imageItems.length) % imageItems.length
                        : 0,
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
    paddingTop: 16,
    paddingBottom: 16,
    paddingLeft: 16,
    paddingRight: 28, // Extra right safe-margin for TV overscan
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  pathBox: {
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
  },
  pathTitle: {
    color: theme.text,
    fontSize: 18,
    fontWeight: '800',
  },
  pathFull: {
    color: theme.textMuted,
    fontSize: 11,
  },
  searchInput: {
    width: 160,
    flexShrink: 0,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    color: theme.text,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 12,
  },
  toolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 10,
  },
  toolBtn: {
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  toolBtnText: {
    color: theme.text,
    fontSize: 12,
    fontWeight: '700',
  },
  playFolderBtn: {
    backgroundColor: theme.accent,
    borderWidth: 2,
    borderColor: theme.accent,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  playFolderText: {
    color: theme.accentText,
    fontSize: 12,
    fontWeight: '800',
  },
  pasteBtn: {
    backgroundColor: theme.green,
    borderWidth: 2,
    borderColor: theme.green,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 12,
    paddingVertical: 6,
    maxWidth: 210,
  },
  pasteBtnText: {
    color: '#0B0F17',
    fontSize: 12,
    fontWeight: '800',
  },
  permInlineCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.accentSoft,
    borderWidth: 1,
    borderColor: theme.accent,
    borderRadius: theme.radiusSm,
    padding: 10,
    marginBottom: 10,
    gap: 8,
  },
  permInlineTitle: {
    color: theme.accent,
    fontSize: 12,
    fontWeight: '800',
  },
  permInlineSub: {
    color: theme.text,
    fontSize: 11,
  },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: theme.surfaceElevated,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginBottom: 8,
    gap: 8,
  },
  statusText: {
    flex: 1,
    flexShrink: 1,
    color: theme.accent,
    fontSize: 12,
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
    fontSize: 13,
  },
  listContent: {
    paddingBottom: 36,
  },
  cardFocused: {
    backgroundColor: theme.focusBg,
    borderColor: theme.focusRing,
  },
  gridCard: {
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusMd,
    padding: 8,
  },
  gridName: {
    color: theme.text,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 7,
    minHeight: 32,
  },
  gridMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
    gap: 4,
  },
  gridMeta: {
    flex: 1,
    flexShrink: 1,
    color: theme.textMuted,
    fontSize: 11,
  },
  dotsBtn: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'transparent',
    flexShrink: 0,
  },
  dotsText: {
    color: theme.textSecondary,
    fontSize: 14,
    fontWeight: '800',
  },
  listRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    paddingVertical: 8,
    paddingLeft: 8,
    paddingRight: 12,
    marginBottom: 7,
    gap: 10,
  },
  listInfo: {
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
  },
  listName: {
    color: theme.text,
    fontSize: 13,
    fontWeight: '700',
  },
  listSub: {
    color: theme.textSecondary,
    fontSize: 11,
    marginTop: 2,
  },
  listSize: {
    color: theme.textSecondary,
    fontSize: 12,
    width: 78,
    textAlign: 'right',
    flexShrink: 0,
  },
  rowMenuBtn: {
    backgroundColor: theme.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 6,
    paddingHorizontal: 9,
    paddingVertical: 6,
    flexShrink: 0,
  },
  rowMenuBtnText: {
    color: theme.text,
    fontSize: 11,
    fontWeight: '700',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 20,
  },
  emptyText: {
    color: theme.textSecondary,
    fontSize: 14,
    textAlign: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCard: {
    width: 400,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radiusLg,
    padding: 20,
  },
  modalTitle: {
    color: theme.text,
    fontSize: 17,
    fontWeight: '800',
  },
  modalSub: {
    color: theme.textSecondary,
    fontSize: 12,
    marginTop: 4,
    marginBottom: 14,
  },
  modalActions: {
    gap: 7,
  },
  modalBtn: {
    backgroundColor: theme.surfaceElevated,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    paddingVertical: 9,
    paddingHorizontal: 14,
  },
  modalDangerBtn: {
    backgroundColor: theme.redSoft,
    borderColor: 'rgba(239,68,68,0.35)',
  },
  modalBtnText: {
    color: theme.text,
    fontSize: 13,
    fontWeight: '700',
  },
  modalInput: {
    backgroundColor: theme.bg,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    color: theme.text,
    padding: 10,
    marginTop: 12,
    marginBottom: 16,
    fontSize: 14,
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
    backgroundColor: 'rgba(17,22,31,0.85)',
    paddingHorizontal: 24,
    paddingVertical: 12,
  },
  imageTitle: {
    color: theme.text,
    fontSize: 15,
    fontWeight: '700',
    flex: 1,
    marginRight: 16,
  },
  imageControls: {
    flexDirection: 'row',
    gap: 10,
  },
});
