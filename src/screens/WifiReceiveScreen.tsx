import React, {useState} from 'react';
import {FlatList, ScrollView, StyleSheet, Text, View} from 'react-native';
import {QrCodeView} from '../components/QrCodeView';
import {TVFocusable} from '../components/TVFocusable';
import {FileManagerAPI, formatBytes} from '../native/fileManager';
import {theme} from '../theme';
import type {ReceivedFile, StorageVolume, VideoItem, WifiServerInfo} from '../types';

interface WifiReceiveScreenProps {
  volumes: StorageVolume[];
  serverInfo: WifiServerInfo | null;
  receivedFiles: ReceivedFile[];
  onStartServer: (targetDir: string | null) => Promise<WifiServerInfo>;
  onStopServer: () => void;
  onOpenFolder: (path: string) => void;
  onPlayVideo: (video: VideoItem) => void;
}

export const WifiReceiveScreen: React.FC<WifiReceiveScreenProps> = ({
  volumes,
  serverInfo,
  receivedFiles,
  onStartServer,
  onStopServer,
  onOpenFolder,
  onPlayVideo,
}) => {
  const [selectedTarget, setSelectedTarget] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const handleStartPress = async () => {
    setStarting(true);
    setStatus(null);
    try {
      await onStartServer(selectedTarget);
    } catch (e: any) {
      setStatus(`No se pudo iniciar el servidor Wi-Fi: ${e?.message || 'Error desconocido'}`);
    } finally {
      setStarting(false);
    }
  };

  const targets = [
    {label: 'Descargas / TV_Recibidos (Interno)', path: null as string | null},
    ...volumes
      .filter(v => v.isRemovable)
      .map(v => ({label: `Disco USB: ${v.label}`, path: `${v.path}/TV_Recibidos`})),
  ];

  const handleInstallApk = async (file: ReceivedFile) => {
    try {
      const res = await FileManagerAPI.installApk(file.path);
      if (res === 'PERMISSION_REQUIRED') {
        setStatus('Activa "Instalar aplicaciones desconocidas" en los ajustes de la TV.');
      }
    } catch (e: any) {
      setStatus(`Error instalando APK: ${e?.message}`);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Recibir archivos desde el teléfono</Text>
        <Text style={styles.subtitle}>
          Envía APKs, videos, fotos o cualquier archivo por Wi-Fi sin cables usando el navegador de tu teléfono
        </Text>
      </View>

      <View style={styles.bodyRow}>
        {/* Left: Server control + QR code */}
        <ScrollView
          style={styles.leftCard}
          contentContainerStyle={{paddingBottom: 12}}
          showsVerticalScrollIndicator={false}>
          <Text style={styles.sectionLabel}>CARPETA DE DESTINO</Text>
          <View style={styles.targetList}>
            {targets.map(t => {
              const active = selectedTarget === t.path;
              return (
                <TVFocusable
                  key={t.label}
                  onPress={() => setSelectedTarget(t.path)}
                  style={[styles.targetBtn, active && styles.targetBtnActive]}>
                  <Text
                    style={[
                      styles.targetBtnText,
                      active && {color: theme.accent},
                    ]}
                    numberOfLines={1}>
                    {active ? '● ' : '○ '}
                    {t.label}
                  </Text>
                </TVFocusable>
              );
            })}
          </View>

          <View style={styles.serverBtnRow}>
            {!serverInfo ? (
              <TVFocusable
                hasTVPreferredFocus
                disabled={starting}
                onPress={handleStartPress}
                style={styles.startBtn}>
                <Text style={styles.startBtnText}>
                  {starting ? 'Iniciando servidor...' : '▶ Iniciar recepción Wi-Fi'}
                </Text>
              </TVFocusable>
            ) : (
              <TVFocusable
                hasTVPreferredFocus
                onPress={onStopServer}
                style={styles.stopBtn}>
                <Text style={styles.stopBtnText}>■ Detener servidor</Text>
              </TVFocusable>
            )}
          </View>

          {serverInfo ? (
            <View style={styles.qrBox}>
              <View style={styles.qrWrap}>
                <QrCodeView value={serverInfo.url} size={126} backgroundColor="#FFFFFF" color="#11161F" />
              </View>
              <Text style={styles.qrHint}>
                Escanea con tu teléfono o abre esta URL:
              </Text>
              <Text style={styles.urlText}>{serverInfo.url}</Text>
              <Text style={styles.destText} numberOfLines={2}>
                Destino: {serverInfo.targetDir}
              </Text>
            </View>
          ) : (
            <View style={styles.idleBox}>
              <Text style={styles.idleIcon}>📡</Text>
              <Text style={styles.idleText}>
                Pulsa "Iniciar recepción Wi-Fi" para generar el QR y recibir archivos desde tu celular.
              </Text>
            </View>
          )}
        </ScrollView>

        {/* Right: Live Received Files */}
        <View style={styles.rightCard}>
          <View style={styles.rightHeader}>
            <Text style={styles.sectionLabel}>
              ARCHIVOS RECIBIDOS ({receivedFiles.length})
            </Text>
            {serverInfo && (
              <TVFocusable
                onPress={() => onOpenFolder(serverInfo.targetDir)}
                style={styles.openDirBtn}>
                <Text style={styles.openDirText}>Abrir carpeta</Text>
              </TVFocusable>
            )}
          </View>

          {status && <Text style={styles.statusText}>{status}</Text>}

          {receivedFiles.length === 0 ? (
            <View style={styles.emptyReceived}>
              <Text style={styles.emptyReceivedText}>
                Los archivos enviados desde tu teléfono aparecerán aquí al instante.
              </Text>
            </View>
          ) : (
            <FlatList
              data={receivedFiles}
              keyExtractor={item => `${item.path}-${item.timestamp}`}
              renderItem={({item}) => {
                const isApk = item.extension === 'apk';
                const isVideo = [
                  'mp4', 'mkv', 'avi', 'mpg', 'mpeg', 'mpe', 'mpv', 'm2v',
                  'mov', 'wmv', 'flv', 'f4v', 'webm', 'm4v', 'ts', 'mts',
                  'm2ts', 'vob', '3gp', '3g2', 'ogv', 'asf', 'divx', 'xvid',
                  'rm', 'rmvb', 'dat', 'wtv',
                ].includes(item.extension);
                return (
                  <View style={styles.fileRow}>
                    <View style={{flex: 1}}>
                      <Text style={styles.fileName} numberOfLines={1}>
                        {item.name}
                      </Text>
                      <Text style={styles.fileMeta}>
                        {formatBytes(item.size)} · .{item.extension.toUpperCase()}
                      </Text>
                    </View>
                    {isApk && (
                      <TVFocusable
                        onPress={() => handleInstallApk(item)}
                        style={styles.installBtn}>
                        <Text style={styles.installBtnText}>Instalar APK</Text>
                      </TVFocusable>
                    )}
                    {isVideo && (
                      <TVFocusable
                        onPress={() =>
                          onPlayVideo({
                            name: item.name,
                            path: item.path,
                            isDirectory: false,
                            size: item.size,
                            lastModified: item.timestamp,
                            extension: item.extension,
                            category: 'video',
                            folderName: 'TV_Recibidos',
                            folderPath: serverInfo?.targetDir || '',
                          })
                        }
                        style={styles.playBtn}>
                        <Text style={styles.playBtnText}>▶ Ver</Text>
                      </TVFocusable>
                    )}
                  </View>
                );
              }}
            />
          )}
        </View>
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
  header: {
    marginBottom: 14,
  },
  title: {
    color: theme.text,
    fontSize: 22,
    fontWeight: '800',
  },
  subtitle: {
    color: theme.textSecondary,
    fontSize: 12,
    marginTop: 3,
  },
  bodyRow: {
    flex: 1,
    flexDirection: 'row',
    gap: 14,
  },
  leftCard: {
    width: 320,
    flexGrow: 0,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radiusLg,
    padding: 14,
  },
  rightCard: {
    flex: 1,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radiusLg,
    padding: 18,
  },
  sectionLabel: {
    color: theme.textMuted,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.1,
    marginBottom: 10,
  },
  targetList: {
    gap: 6,
    marginBottom: 14,
  },
  targetBtn: {
    backgroundColor: theme.bg,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  targetBtnActive: {
    borderColor: theme.accent,
    backgroundColor: theme.accentSoft,
  },
  targetBtnText: {
    color: theme.text,
    fontSize: 13,
    fontWeight: '700',
  },
  serverBtnRow: {
    marginBottom: 16,
  },
  startBtn: {
    backgroundColor: theme.accent,
    borderWidth: 2,
    borderColor: theme.accent,
    borderRadius: theme.radiusSm,
    paddingVertical: 12,
    alignItems: 'center',
  },
  startBtnText: {
    color: theme.accentText,
    fontSize: 15,
    fontWeight: '800',
  },
  stopBtn: {
    backgroundColor: theme.redSoft,
    borderWidth: 2,
    borderColor: theme.red,
    borderRadius: theme.radiusSm,
    paddingVertical: 12,
    alignItems: 'center',
  },
  stopBtnText: {
    color: theme.red,
    fontSize: 15,
    fontWeight: '800',
  },
  qrBox: {
    alignItems: 'center',
    backgroundColor: theme.bg,
    borderRadius: theme.radiusMd,
    padding: 16,
  },
  qrWrap: {
    backgroundColor: '#FFF',
    padding: 10,
    borderRadius: 12,
    marginBottom: 12,
  },
  qrHint: {
    color: theme.textSecondary,
    fontSize: 12,
    textAlign: 'center',
  },
  urlText: {
    color: theme.accent,
    fontSize: 20,
    fontWeight: '900',
    marginTop: 6,
  },
  destText: {
    color: theme.textMuted,
    fontSize: 11,
    marginTop: 6,
  },
  idleBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    gap: 10,
  },
  idleIcon: {
    fontSize: 38,
  },
  idleText: {
    color: theme.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 20,
  },
  rightHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  openDirBtn: {
    backgroundColor: theme.surfaceElevated,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  openDirText: {
    color: theme.text,
    fontSize: 12,
    fontWeight: '700',
  },
  statusText: {
    color: theme.accent,
    fontSize: 12,
    marginBottom: 10,
  },
  emptyReceived: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  emptyReceivedText: {
    color: theme.textSecondary,
    fontSize: 14,
    textAlign: 'center',
  },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.bg,
    borderRadius: theme.radiusSm,
    padding: 12,
    marginBottom: 8,
    gap: 12,
  },
  fileName: {
    color: theme.text,
    fontSize: 14,
    fontWeight: '700',
  },
  fileMeta: {
    color: theme.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  installBtn: {
    backgroundColor: theme.green,
    borderWidth: 2,
    borderColor: theme.green,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  installBtnText: {
    color: '#0B0F17',
    fontSize: 13,
    fontWeight: '800',
  },
  playBtn: {
    backgroundColor: theme.accent,
    borderWidth: 2,
    borderColor: theme.accent,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  playBtnText: {
    color: theme.accentText,
    fontSize: 13,
    fontWeight: '800',
  },
});
