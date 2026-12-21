import React from 'react';
import {ScrollView, StyleSheet, Text, View} from 'react-native';
import {TVFocusable} from '../components/TVFocusable';
import {formatBytes} from '../native/fileManager';
import {theme} from '../theme';
import type {BrowseCategory, StorageVolume} from '../types';

interface StorageScreenProps {
  volumes: StorageVolume[];
  hasPermission: boolean;
  onRequestPermission: () => void;
  onRefreshVolumes: () => void;
  onOpenPath: (path: string, label?: string) => void;
  onPlayEntireDisk: (volume: StorageVolume) => void;
  onOpenVideoLibrary: (volume?: StorageVolume) => void;
  favorites: Array<{label: string; path: string}>;
  onOpenCategory: (category: 'video' | 'apk' | BrowseCategory) => void;
}

const CATEGORY_TILES: Array<{
  id: 'video' | 'apk' | BrowseCategory;
  icon: string;
  label: string;
  color: string;
}> = [
  {id: 'video', icon: '🎬', label: 'Videos', color: '#EF4444'},
  {id: 'image', icon: '🖼️', label: 'Imágenes', color: '#22C55E'},
  {id: 'audio', icon: '🎵', label: 'Música', color: '#A855F7'},
  {id: 'apk', icon: '🤖', label: 'APKs', color: '#7CB342'},
  {id: 'document', icon: '📄', label: 'Documentos', color: '#3B82F6'},
  {id: 'archive', icon: '🗜️', label: 'Comprimidos', color: '#F97316'},
];

export const StorageScreen: React.FC<StorageScreenProps> = ({
  volumes,
  hasPermission,
  onRequestPermission,
  onRefreshVolumes,
  onOpenPath,
  onPlayEntireDisk,
  onOpenVideoLibrary,
  favorites,
  onOpenCategory,
}) => {
  const usbDrives = volumes.filter(v => v.isRemovable);
  const internalDrives = volumes.filter(v => !v.isRemovable);
  const primaryPath = internalDrives[0]?.path || '/storage/emulated/0';

  const quickShortcuts = [
    {label: 'Descargas', icon: '⬇️', path: `${primaryPath}/Download`},
    {label: 'TV Recibidos', icon: '📱', path: `${primaryPath}/Download/TV_Recibidos`},
    {label: 'Películas', icon: '🎬', path: `${primaryPath}/Movies`},
    {label: 'Imágenes', icon: '🖼️', path: `${primaryPath}/Pictures`},
    {label: 'Cámara / DCIM', icon: '📷', path: `${primaryPath}/DCIM`},
  ];

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.title}>Almacenamiento y Discos</Text>
          <Text style={styles.subtitle}>
            Conecta un disco o memoria USB a la TV para explorarlo o reproducir todos sus videos
          </Text>
        </View>
        <TVFocusable onPress={onRefreshVolumes} style={styles.refreshBtn}>
          <Text style={styles.refreshBtnText}>↻ Detectar discos</Text>
        </TVFocusable>
      </View>

      {!hasPermission && (
        <View style={styles.permBanner}>
          <View style={styles.permTextWrap}>
            <Text style={styles.permTitle}>Permiso de almacenamiento requerido</Text>
            <Text style={styles.permSub}>
              Habilita "Acceso a todos los archivos" para explorar discos USB, copiar/mover archivos e instalar APKs.
            </Text>
          </View>
          <TVFocusable onPress={onRequestPermission} style={styles.permBtn}>
            <Text style={styles.permBtnText}>Conceder permiso</Text>
          </TVFocusable>
        </View>
      )}

      {/* Categories: every file of one type across all drives */}
      <Text style={styles.sectionTitle}>CATEGORÍAS</Text>
      <View style={styles.categoryRow}>
        {CATEGORY_TILES.map(cat => (
          <TVFocusable
            key={cat.id}
            onPress={() => onOpenCategory(cat.id)}
            style={styles.categoryTile}
            focusedStyle={styles.categoryTileFocused}>
            <View style={[styles.categoryIconBox, {backgroundColor: cat.color}]}>
              <Text style={styles.categoryIcon}>{cat.icon}</Text>
            </View>
            <Text style={styles.categoryLabel} numberOfLines={1}>
              {cat.label}
            </Text>
          </TVFocusable>
        ))}
      </View>

      {/* USB / External Drives Section */}
      <Text style={styles.sectionTitle}>
        DISCOS EXTERNOS / USB ({usbDrives.length})
      </Text>

      {usbDrives.length === 0 ? (
        <View style={styles.emptyUsbCard}>
          <Text style={styles.emptyUsbIcon}>🔌</Text>
          <View style={{flex: 1}}>
            <Text style={styles.emptyUsbTitle}>Ningún disco USB conectado</Text>
            <Text style={styles.emptyUsbSub}>
              Conecta una memoria USB o disco duro externo al puerto de tu TV. Se detectará automáticamente aquí.
            </Text>
          </View>
        </View>
      ) : (
        <View style={styles.drivesGrid}>
          {usbDrives.map(vol => {
            const pct =
              vol.totalBytes > 0
                ? Math.min(100, Math.round((vol.usedBytes / vol.totalBytes) * 100))
                : 0;
            return (
              <View key={vol.id} style={styles.usbCard}>
                <View style={styles.driveTop}>
                  <View style={[styles.driveIconBox, {backgroundColor: theme.accentSoft}]}>
                    <Text style={styles.driveIcon}>💽</Text>
                  </View>
                  <View style={{flex: 1}}>
                    <Text style={styles.driveName} numberOfLines={1}>
                      {vol.label}
                    </Text>
                    <Text style={styles.drivePath} numberOfLines={1}>
                      {vol.path}
                    </Text>
                  </View>
                  <View style={styles.usbTag}>
                    <Text style={styles.usbTagText}>USB</Text>
                  </View>
                </View>

                <View style={styles.barTrack}>
                  <View style={[styles.barFill, {width: `${pct}%`}]} />
                </View>
                <View style={styles.capacityRow}>
                  <Text style={styles.capacityText}>
                    Usado: {formatBytes(vol.usedBytes)} / {formatBytes(vol.totalBytes)}
                  </Text>
                  <Text style={styles.capacityFree}>
                    Libre: {formatBytes(vol.freeBytes)}
                  </Text>
                </View>

                <View style={styles.usbActions}>
                  <TVFocusable
                    onPress={() => onPlayEntireDisk(vol)}
                    style={styles.playAllBtn}>
                    <Text style={styles.playAllBtnText}>▶ Reproducir todo el disco</Text>
                  </TVFocusable>
                  <TVFocusable
                    onPress={() => onOpenVideoLibrary(vol)}
                    style={styles.secondaryBtn}>
                    <Text style={styles.secondaryBtnText}>🎬 Videos</Text>
                  </TVFocusable>
                  <TVFocusable
                    onPress={() => onOpenPath(vol.path, vol.label)}
                    style={styles.secondaryBtn}>
                    <Text style={styles.secondaryBtnText}>📁 Explorar</Text>
                  </TVFocusable>
                </View>
              </View>
            );
          })}
        </View>
      )}

      {/* Internal Storage Section */}
      <Text style={styles.sectionTitle}>ALMACENAMIENTO INTERNO</Text>
      <View style={styles.drivesGrid}>
        {internalDrives.map(vol => {
          const pct =
            vol.totalBytes > 0
              ? Math.min(100, Math.round((vol.usedBytes / vol.totalBytes) * 100))
              : 0;
          return (
            <TVFocusable
              key={vol.id}
              onPress={() => onOpenPath(vol.path, vol.label)}
              style={styles.internalCard}
              focusedStyle={styles.categoryTileFocused}>
              <View style={styles.driveTop}>
                <View style={[styles.driveIconBox, {backgroundColor: theme.blueSoft}]}>
                  <Text style={styles.driveIcon}>📺</Text>
                </View>
                <View style={{flex: 1}}>
                  <Text style={styles.driveName}>{vol.label}</Text>
                  <Text style={styles.drivePath}>{vol.path}</Text>
                </View>
                <Text style={styles.openHint}>Explorar →</Text>
              </View>
              <View style={styles.barTrack}>
                <View
                  style={[
                    styles.barFill,
                    {width: `${pct}%`, backgroundColor: theme.blue},
                  ]}
                />
              </View>
              <View style={styles.capacityRow}>
                <Text style={styles.capacityText}>
                  Usado: {formatBytes(vol.usedBytes)} / {formatBytes(vol.totalBytes)}
                </Text>
                <Text style={styles.capacityFree}>
                  Libre: {formatBytes(vol.freeBytes)}
                </Text>
              </View>
            </TVFocusable>
          );
        })}
      </View>

      {/* Quick Access Shortcuts */}
      <Text style={styles.sectionTitle}>ACCESO RÁPIDO</Text>
      <View style={styles.shortcutsRow}>
        {quickShortcuts.map(sc => (
          <TVFocusable
            key={sc.path}
            onPress={() => onOpenPath(sc.path, sc.label)}
            style={styles.shortcutCard}
            focusedStyle={styles.categoryTileFocused}>
            <Text style={styles.shortcutIcon}>{sc.icon}</Text>
            <Text style={styles.shortcutLabel} numberOfLines={1}>
              {sc.label}
            </Text>
          </TVFocusable>
        ))}
      </View>

      {favorites.length > 0 && (
        <>
          <Text style={styles.sectionTitle}>FAVORITOS FIJADOS</Text>
          <View style={styles.shortcutsRow}>
            {favorites.map(fav => (
              <TVFocusable
                key={fav.path}
                onPress={() => onOpenPath(fav.path, fav.label)}
                style={styles.shortcutCard}>
                <Text style={styles.shortcutIcon}>⭐</Text>
                <Text style={styles.shortcutLabel} numberOfLines={1}>
                  {fav.label}
                </Text>
              </TVFocusable>
            ))}
          </View>
        </>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.bg,
  },
  content: {
    padding: 28,
    paddingBottom: 48,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 22,
    gap: 16,
  },
  title: {
    color: theme.text,
    fontSize: 26,
    fontWeight: '800',
  },
  subtitle: {
    color: theme.textSecondary,
    fontSize: 13,
    marginTop: 4,
  },
  categoryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 8,
  },
  categoryTile: {
    width: 118,
    alignItems: 'center',
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusMd,
    paddingVertical: 14,
    paddingHorizontal: 8,
  },
  categoryTileFocused: {
    backgroundColor: theme.focusBg,
    borderColor: theme.focusRing,
  },
  categoryIconBox: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  categoryIcon: {
    fontSize: 22,
  },
  categoryLabel: {
    color: theme.text,
    fontSize: 13,
    fontWeight: '700',
  },
  refreshBtn: {
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusMd,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  refreshBtnText: {
    color: theme.text,
    fontSize: 14,
    fontWeight: '700',
  },
  permBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.accentSoft,
    borderWidth: 1,
    borderColor: theme.accent,
    borderRadius: theme.radiusMd,
    padding: 16,
    marginBottom: 20,
    gap: 16,
  },
  permTextWrap: {flex: 1},
  permTitle: {
    color: theme.accent,
    fontSize: 15,
    fontWeight: '800',
  },
  permSub: {
    color: theme.text,
    fontSize: 12,
    marginTop: 2,
  },
  permBtn: {
    backgroundColor: theme.accent,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderWidth: 2,
    borderColor: theme.accent,
  },
  permBtnText: {
    color: theme.accentText,
    fontWeight: '800',
    fontSize: 13,
  },
  sectionTitle: {
    color: theme.textMuted,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.2,
    marginTop: 14,
    marginBottom: 12,
  },
  emptyUsbCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radiusLg,
    padding: 20,
    gap: 16,
    marginBottom: 12,
  },
  emptyUsbIcon: {
    fontSize: 32,
  },
  emptyUsbTitle: {
    color: theme.text,
    fontSize: 16,
    fontWeight: '700',
  },
  emptyUsbSub: {
    color: theme.textSecondary,
    fontSize: 13,
    marginTop: 4,
  },
  drivesGrid: {
    gap: 14,
    marginBottom: 12,
  },
  usbCard: {
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radiusLg,
    padding: 18,
  },
  internalCard: {
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusLg,
    padding: 18,
  },
  driveTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 14,
  },
  driveIconBox: {
    width: 48,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  driveIcon: {
    fontSize: 24,
  },
  driveName: {
    color: theme.text,
    fontSize: 17,
    fontWeight: '800',
  },
  drivePath: {
    color: theme.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  usbTag: {
    backgroundColor: theme.accentSoft,
    borderColor: theme.accent,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  usbTagText: {
    color: theme.accent,
    fontSize: 11,
    fontWeight: '800',
  },
  openHint: {
    color: theme.accent,
    fontSize: 13,
    fontWeight: '700',
  },
  barTrack: {
    height: 8,
    backgroundColor: '#0B0F17',
    borderRadius: 6,
    overflow: 'hidden',
    marginBottom: 8,
  },
  barFill: {
    height: '100%',
    backgroundColor: theme.accent,
    borderRadius: 6,
  },
  capacityRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  capacityText: {
    color: theme.textSecondary,
    fontSize: 12,
  },
  capacityFree: {
    color: theme.text,
    fontSize: 12,
    fontWeight: '700',
  },
  usbActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
    flexWrap: 'wrap',
  },
  playAllBtn: {
    backgroundColor: theme.accent,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderWidth: 2,
    borderColor: theme.accent,
  },
  playAllBtnText: {
    color: theme.accentText,
    fontSize: 14,
    fontWeight: '800',
  },
  secondaryBtn: {
    backgroundColor: theme.surfaceElevated,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderWidth: 2,
    borderColor: theme.border,
  },
  secondaryBtnText: {
    color: theme.text,
    fontSize: 14,
    fontWeight: '700',
  },
  shortcutsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  shortcutCard: {
    width: 155,
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusMd,
    padding: 14,
    alignItems: 'center',
    gap: 8,
  },
  shortcutIcon: {
    fontSize: 24,
  },
  shortcutLabel: {
    color: theme.text,
    fontSize: 13,
    fontWeight: '700',
  },
});
