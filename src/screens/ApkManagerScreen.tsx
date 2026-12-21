import React, {useCallback, useEffect, useState} from 'react';
import {ActivityIndicator, FlatList, StyleSheet, Text, View} from 'react-native';
import {TVFocusable} from '../components/TVFocusable';
import {FileManagerAPI, formatBytes, formatDate} from '../native/fileManager';
import {theme} from '../theme';
import type {ApkItem, StorageVolume} from '../types';

interface ApkManagerScreenProps {
  volumes: StorageVolume[];
}

export const ApkManagerScreen: React.FC<ApkManagerScreenProps> = ({volumes}) => {
  const [apks, setApks] = useState<ApkItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);

  const scanAllApks = useCallback(async () => {
    setLoading(true);
    setMessage(null);
    try {
      const seen = new Set<string>();
      const collected: ApkItem[] = [];

      for (const vol of volumes) {
        // The volume root already includes Download/ — scanning it twice doubled the time
        const roots = [vol.path];
        for (const root of roots) {
          try {
            const found = await FileManagerAPI.scanApksInPath(root);
            for (const item of found) {
              if (!seen.has(item.path)) {
                seen.add(item.path);
                collected.push(item);
              }
            }
          } catch {
            // Skip unreadable folder
          }
        }
      }

      collected.sort((a, b) => b.lastModified - a.lastModified);
      setApks(collected);
    } finally {
      setLoading(false);
    }
  }, [volumes]);

  useEffect(() => {
    scanAllApks();
  }, [scanAllApks]);

  const handleInstall = async (apk: ApkItem) => {
    try {
      const res = await FileManagerAPI.installApk(apk.path);
      if (res === 'PERMISSION_REQUIRED') {
        setMessage(
          'Habilita "Instalar aplicaciones de fuentes desconocidas" para TV File Manager y vuelve a pulsar Instalar.',
        );
      }
    } catch (e: any) {
      setMessage(`Error al instalar ${apk.name}: ${e?.message}`);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.title}>Instalador de APKs</Text>
          <Text style={styles.subtitle}>
            Encuentra e instala archivos .apk desde Descargas, Recibidos del teléfono o discos USB
          </Text>
        </View>
        <TVFocusable onPress={scanAllApks} style={styles.refreshBtn}>
          <Text style={styles.refreshBtnText}>↻ Escanear APKs</Text>
        </TVFocusable>
      </View>

      {message && (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>{message}</Text>
        </View>
      )}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.green} />
          <Text style={styles.emptyText}>Buscando archivos APK...</Text>
        </View>
      ) : apks.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.emptyIcon}>🤖</Text>
          <Text style={styles.emptyText}>
            No se encontraron archivos .apk en el almacenamiento ni en discos USB.
          </Text>
          <Text style={styles.emptySub}>
            Puedes enviar un APK desde tu teléfono usando la sección "Recibir Teléfono".
          </Text>
        </View>
      ) : (
        <FlatList
          data={apks}
          keyExtractor={item => item.path}
          contentContainerStyle={{paddingBottom: 32}}
          renderItem={({item, index}) => (
            <View style={styles.apkCard}>
              <View style={styles.apkIconBox}>
                <Text style={styles.apkIcon}>🤖</Text>
              </View>
              <View style={{flex: 1}}>
                <Text style={styles.apkName} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={styles.apkMeta} numberOfLines={1}>
                  {item.packageName ? `${item.packageName} ` : ''}
                  {item.versionName ? `v${item.versionName} · ` : ''}
                  {formatBytes(item.size)} · {formatDate(item.lastModified)}
                </Text>
                <Text style={styles.apkPath} numberOfLines={1}>
                  {item.path}
                </Text>
              </View>
              <TVFocusable
                hasTVPreferredFocus={index === 0}
                onPress={() => handleInstall(item)}
                style={styles.installBtn}>
                <Text style={styles.installBtnText}>Instalar</Text>
              </TVFocusable>
            </View>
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
    padding: 26,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 18,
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
  banner: {
    backgroundColor: theme.accentSoft,
    borderWidth: 1,
    borderColor: theme.accent,
    borderRadius: theme.radiusSm,
    padding: 12,
    marginBottom: 14,
  },
  bannerText: {
    color: theme.accent,
    fontSize: 13,
    fontWeight: '600',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  emptyIcon: {
    fontSize: 42,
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
  apkCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radiusMd,
    padding: 14,
    marginBottom: 10,
    gap: 14,
  },
  apkIconBox: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: theme.greenSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  apkIcon: {
    fontSize: 24,
  },
  apkName: {
    color: theme.text,
    fontSize: 16,
    fontWeight: '800',
  },
  apkMeta: {
    color: theme.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  apkPath: {
    color: theme.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  installBtn: {
    backgroundColor: theme.green,
    borderWidth: 2,
    borderColor: theme.green,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  installBtnText: {
    color: '#0B0F17',
    fontSize: 14,
    fontWeight: '800',
  },
});
