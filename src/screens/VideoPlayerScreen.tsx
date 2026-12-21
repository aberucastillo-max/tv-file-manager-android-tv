import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Video, {type VideoRef} from 'react-native-video';
import {MediaThumbnail} from '../components/MediaThumbnail';
import {TVFocusable} from '../components/TVFocusable';
import {FileManagerAPI, formatDuration} from '../native/fileManager';
import {theme} from '../theme';
import type {PlayerSession} from '../types';

interface VideoPlayerScreenProps {
  session: PlayerSession;
  onClose: () => void;
}

/**
 * Built-in Android TV Video Player (ExoPlayer via react-native-video).
 * Plays directly from file:// on USB or local storage with zero disk caching.
 * Supports continuous "Play Entire Disk" playback with auto-advance & playlist drawer.
 */
export const VideoPlayerScreen: React.FC<VideoPlayerScreenProps> = ({
  session,
  onClose,
}) => {
  const videoRef = useRef<VideoRef>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [index, setIndex] = useState(session.currentIndex);
  const [paused, setPaused] = useState(false);
  const [buffering, setBuffering] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [repeatMode, setRepeatMode] = useState<'all' | 'one' | 'off'>('all');
  const [showControls, setShowControls] = useState(true);
  const [showPlaylist, setShowPlaylist] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const currentVideo = session.playlist[index];

  const resetHideTimer = useCallback(() => {
    setShowControls(true);
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
    }
    if (!paused && !showPlaylist) {
      hideTimerRef.current = setTimeout(() => {
        setShowControls(false);
      }, 4500);
    }
  }, [paused, showPlaylist]);

  useEffect(() => {
    // Free thumbnail RAM before starting ExoPlayer on low-RAM TVs
    FileManagerAPI.clearMemoryCache().catch(() => {});
  }, []);

  useEffect(() => {
    resetHideTimer();
    return () => {
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
      }
    };
  }, [resetHideTimer, index]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (showPlaylist) {
        setShowPlaylist(false);
        return true;
      }
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [showPlaylist, onClose]);

  const handleNext = useCallback(() => {
    setErrorMsg(null);
    setCurrentTime(0);
    setDuration(0);
    setIndex(prev => {
      if (prev + 1 < session.playlist.length) {
        return prev + 1;
      }
      if (repeatMode === 'all') {
        return 0;
      }
      return prev;
    });
  }, [session.playlist.length, repeatMode]);

  const handlePrev = useCallback(() => {
    setErrorMsg(null);
    setCurrentTime(0);
    setDuration(0);
    setIndex(prev =>
      prev - 1 >= 0 ? prev - 1 : session.playlist.length - 1,
    );
  }, [session.playlist.length]);

  const handleSeek = (deltaSeconds: number) => {
    resetHideTimer();
    const target = Math.max(0, Math.min(duration || 0, currentTime + deltaSeconds));
    videoRef.current?.seek(target);
    setCurrentTime(target);
  };

  const handleEnd = () => {
    if (repeatMode === 'one') {
      videoRef.current?.seek(0);
      setPaused(false);
      return;
    }
    if (index + 1 < session.playlist.length || repeatMode === 'all') {
      handleNext();
    } else {
      setPaused(true);
      setShowControls(true);
    }
  };

  const cycleRepeat = () => {
    resetHideTimer();
    setRepeatMode(m => (m === 'all' ? 'one' : m === 'one' ? 'off' : 'all'));
  };

  if (!currentVideo) {
    return null;
  }

  const progressPct =
    duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <View style={styles.root}>
      <Video
        ref={videoRef}
        source={{uri: `file://${currentVideo.path}`}}
        style={styles.video}
        resizeMode="contain"
        paused={paused}
        repeat={repeatMode === 'one'}
        bufferConfig={{
          minBufferMs: 2500,
          maxBufferMs: 10000,
          bufferForPlaybackMs: 500,
          bufferForPlaybackAfterRebufferMs: 1500,
        }}
        onLoadStart={() => {
          setBuffering(true);
          setErrorMsg(null);
        }}
        onLoad={data => {
          setDuration(data.duration);
          setBuffering(false);
        }}
        onBuffer={({isBuffering}) => setBuffering(isBuffering)}
        onProgress={data => setCurrentTime(data.currentTime)}
        onEnd={handleEnd}
        onError={() => {
          setBuffering(false);
          setErrorMsg('No se pudo reproducir este archivo. Pulsa Siguiente para continuar.');
          setShowControls(true);
        }}
      />

      {buffering && (
        <View style={styles.centerOverlay} pointerEvents="none">
          <ActivityIndicator size="large" color={theme.accent} />
        </View>
      )}

      {errorMsg && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{errorMsg}</Text>
          <TVFocusable
            onPress={() =>
              FileManagerAPI.openWithExternalPlayer(currentVideo.path).catch(
                () => {},
              )
            }
            style={[styles.ctrlBtn, {marginTop: 10, alignSelf: 'center'}]}>
            <Text style={styles.ctrlBtnText}>
              Abrir con reproductor externo (VLC/Sistema)
            </Text>
          </TVFocusable>
        </View>
      )}

      {/* OSD Controls Overlay */}
      {(showControls || showPlaylist || paused) && (
        <View style={styles.osdContainer}>
          {/* Top Bar */}
          <View style={styles.topBar}>
            <View style={{flex: 1}}>
              <View style={styles.badgeRow}>
                {session.isEntireDiskMode && (
                  <View style={styles.diskBadge}>
                    <Text style={styles.diskBadgeText}>💽 TODO EL DISCO</Text>
                  </View>
                )}
                <Text style={styles.counterText}>
                  Video {index + 1} de {session.playlist.length} · {session.sourceLabel}
                </Text>
              </View>
              <Text style={styles.videoTitle} numberOfLines={1}>
                {currentVideo.name}
              </Text>
              <Text style={styles.videoFolder} numberOfLines={1}>
                📁 {currentVideo.folderPath || currentVideo.folderName}
              </Text>
            </View>

            <TVFocusable onPress={onClose} style={styles.closeBtn}>
              <Text style={styles.closeBtnText}>✕ Salir</Text>
            </TVFocusable>
          </View>

          {/* Bottom Controls */}
          <View style={styles.bottomBar}>
            <View style={styles.progressRow}>
              <Text style={styles.timeText}>{formatDuration(currentTime)}</Text>
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, {width: `${progressPct}%`}]} />
              </View>
              <Text style={styles.timeText}>{formatDuration(duration)}</Text>
            </View>

            <View style={styles.controlsRow}>
              <TVFocusable
                onFocus={resetHideTimer}
                onPress={handlePrev}
                style={styles.ctrlBtn}>
                <Text style={styles.ctrlBtnText}>⏮ Anterior</Text>
              </TVFocusable>

              <TVFocusable
                onFocus={resetHideTimer}
                onPress={() => handleSeek(-15)}
                style={styles.ctrlBtn}>
                <Text style={styles.ctrlBtnText}>⏪ -15s</Text>
              </TVFocusable>

              <TVFocusable
                hasTVPreferredFocus
                onFocus={resetHideTimer}
                onPress={() => {
                  setPaused(p => !p);
                  resetHideTimer();
                }}
                style={styles.playPauseBtn}>
                <Text style={styles.playPauseText}>
                  {paused ? '▶ Reanudar' : '⏸ Pausar'}
                </Text>
              </TVFocusable>

              <TVFocusable
                onFocus={resetHideTimer}
                onPress={() => handleSeek(15)}
                style={styles.ctrlBtn}>
                <Text style={styles.ctrlBtnText}>+15s ⏩</Text>
              </TVFocusable>

              <TVFocusable
                onFocus={resetHideTimer}
                onPress={handleNext}
                style={styles.ctrlBtn}>
                <Text style={styles.ctrlBtnText}>Siguiente ⏭</Text>
              </TVFocusable>

              <TVFocusable
                onFocus={resetHideTimer}
                onPress={cycleRepeat}
                style={styles.ctrlBtn}>
                <Text style={styles.ctrlBtnText}>
                  {repeatMode === 'all'
                    ? '🔁 Repetir disco'
                    : repeatMode === 'one'
                    ? '🔂 Repetir 1'
                    : '➡ Sin repetir'}
                </Text>
              </TVFocusable>

              <TVFocusable
                onFocus={resetHideTimer}
                onPress={() => setShowPlaylist(s => !s)}
                style={styles.ctrlBtn}>
                <Text style={styles.ctrlBtnText}>
                  ☰ Lista ({session.playlist.length})
                </Text>
              </TVFocusable>
            </View>
          </View>
        </View>
      )}

      {/* Playlist Side Drawer */}
      {showPlaylist && (
        <View style={styles.drawer}>
          <View style={styles.drawerHeader}>
            <Text style={styles.drawerTitle}>
              Lista de reproducción ({session.playlist.length})
            </Text>
            <TVFocusable
              onPress={() => setShowPlaylist(false)}
              style={styles.drawerClose}>
              <Text style={styles.drawerCloseText}>✕</Text>
            </TVFocusable>
          </View>
          <FlatList
            data={session.playlist}
            keyExtractor={item => item.path}
            renderItem={({item, index: i}) => {
              const active = i === index;
              return (
                <TVFocusable
                  onPress={() => {
                    setIndex(i);
                    setPaused(false);
                    setShowPlaylist(false);
                  }}
                  style={[styles.drawerItem, active && styles.drawerItemActive]}>
                  <MediaThumbnail
                    filePath={item.path}
                    category="video"
                    width={84}
                    height={50}
                    borderRadius={6}
                    showBadge={false}
                  />
                  <View style={{flex: 1}}>
                    <Text
                      style={[
                        styles.drawerItemTitle,
                        active && {color: theme.accent},
                      ]}
                      numberOfLines={2}>
                      {i + 1}. {item.name}
                    </Text>
                    <Text style={styles.drawerItemSub} numberOfLines={1}>
                      {item.folderName}
                    </Text>
                  </View>
                </TVFocusable>
              );
            }}
          />
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000',
  },
  video: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  centerOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBox: {
    position: 'absolute',
    top: '42%',
    alignSelf: 'center',
    backgroundColor: 'rgba(17,22,31,0.92)',
    borderWidth: 1,
    borderColor: theme.red,
    borderRadius: theme.radiusMd,
    paddingHorizontal: 22,
    paddingVertical: 14,
  },
  errorText: {
    color: theme.text,
    fontSize: 15,
    fontWeight: '700',
  },
  osdContainer: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'space-between',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(17, 22, 31, 0.84)',
    paddingHorizontal: 28,
    paddingVertical: 18,
    gap: 16,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 4,
  },
  diskBadge: {
    backgroundColor: theme.accent,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  diskBadgeText: {
    color: theme.accentText,
    fontSize: 11,
    fontWeight: '900',
  },
  counterText: {
    color: theme.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  videoTitle: {
    color: theme.text,
    fontSize: 22,
    fontWeight: '800',
  },
  videoFolder: {
    color: theme.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    backgroundColor: theme.surfaceElevated,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  closeBtnText: {
    color: theme.text,
    fontSize: 14,
    fontWeight: '800',
  },
  bottomBar: {
    backgroundColor: 'rgba(17, 22, 31, 0.88)',
    paddingHorizontal: 28,
    paddingVertical: 18,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 14,
  },
  timeText: {
    color: theme.text,
    fontSize: 13,
    fontWeight: '700',
    width: 60,
    textAlign: 'center',
  },
  progressTrack: {
    flex: 1,
    height: 7,
    backgroundColor: '#334155',
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: theme.accent,
  },
  controlsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 10,
  },
  ctrlBtn: {
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  ctrlBtnText: {
    color: theme.text,
    fontSize: 13,
    fontWeight: '700',
  },
  playPauseBtn: {
    backgroundColor: theme.accent,
    borderWidth: 2,
    borderColor: theme.accent,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 22,
    paddingVertical: 10,
  },
  playPauseText: {
    color: theme.accentText,
    fontSize: 14,
    fontWeight: '900',
  },
  drawer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: 360,
    backgroundColor: 'rgba(22, 28, 39, 0.96)',
    borderLeftWidth: 1,
    borderLeftColor: theme.border,
    padding: 16,
  },
  drawerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  drawerTitle: {
    color: theme.text,
    fontSize: 16,
    fontWeight: '800',
  },
  drawerClose: {
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  drawerCloseText: {
    color: theme.text,
    fontWeight: '800',
  },
  drawerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: 'transparent',
    borderRadius: theme.radiusSm,
    padding: 8,
    marginBottom: 8,
  },
  drawerItemActive: {
    borderColor: theme.accent,
    backgroundColor: theme.accentSoft,
  },
  drawerItemTitle: {
    color: theme.text,
    fontSize: 13,
    fontWeight: '700',
  },
  drawerItemSub: {
    color: theme.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
});
