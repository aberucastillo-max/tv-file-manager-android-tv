import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Video, {ViewType, type VideoRef} from 'react-native-video';
import {MediaThumbnail} from '../components/MediaThumbnail';
import {TVFocusable} from '../components/TVFocusable';
import {FileManagerAPI, formatDuration} from '../native/fileManager';
import {theme} from '../theme';
import type {PlayerSession} from '../types';

interface VideoPlayerScreenProps {
  session: PlayerSession;
  minimized: boolean;
  onToggleMinimize: (minimized: boolean) => void;
  onClose: () => void;
}

// Android KeyEvent codes for TV remotes
const KEYCODE_DPAD_UP = 19;
const KEYCODE_DPAD_DOWN = 20;
const KEYCODE_DPAD_LEFT = 21;
const KEYCODE_DPAD_RIGHT = 22;
const KEYCODE_DPAD_CENTER = 23;
const KEYCODE_ENTER = 66;
const KEYCODE_MENU = 82;
const KEYCODE_MEDIA_PLAY_PAUSE = 85;
const KEYCODE_MEDIA_STOP = 86;
const KEYCODE_MEDIA_NEXT = 87;
const KEYCODE_MEDIA_PREVIOUS = 88;
const KEYCODE_MEDIA_REWIND = 89;
const KEYCODE_MEDIA_FAST_FORWARD = 90;
const KEYCODE_MEDIA_PLAY = 126;
const KEYCODE_MEDIA_PAUSE = 127;

/**
 * Built-in Android TV Video Player with TextureView (so React Native OSD controls
 * always render visibly above the video on all TVs) + Floating Mini-Player mode!
 */
export const VideoPlayerScreen: React.FC<VideoPlayerScreenProps> = ({
  session,
  minimized,
  onToggleMinimize,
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

  // Sync when user selects a new video while minimized
  useEffect(() => {
    setIndex(session.currentIndex);
    setPaused(false);
    setErrorMsg(null);
    setCurrentTime(0);
    setDuration(0);
  }, [session]);

  const currentVideo = session.playlist[index] || session.playlist[0];

  const resetHideTimer = useCallback(() => {
    setShowControls(true);
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
    }
    if (!paused && !showPlaylist && !minimized) {
      hideTimerRef.current = setTimeout(() => {
        setShowControls(false);
      }, 7000);
    }
  }, [paused, showPlaylist, minimized]);

  useEffect(() => {
    FileManagerAPI.clearMemoryCache().catch(() => {});
  }, []);

  useEffect(() => {
    if (!minimized) {
      resetHideTimer();
    }
    return () => {
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
      }
    };
  }, [resetHideTimer, index, minimized]);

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

  const handleSeek = useCallback(
    (deltaSeconds: number) => {
      setCurrentTime(prevTime => {
        const maxDur = duration > 0 ? duration : prevTime + Math.abs(deltaSeconds);
        const target = Math.max(0, Math.min(maxDur, prevTime + deltaSeconds));
        videoRef.current?.seek(target);
        return target;
      });
      resetHideTimer();
    },
    [duration, resetHideTimer],
  );

  // Intercept TV remote keys in full-screen mode so controls ALWAYS wake up!
  useEffect(() => {
    if (minimized) {
      return;
    }
    const sub = FileManagerAPI.onTVKeyDown(({keyCode}) => {
      // Dedicated media keys work anytime
      if (keyCode === KEYCODE_MEDIA_PLAY_PAUSE) {
        setPaused(p => !p);
        resetHideTimer();
        return;
      }
      if (keyCode === KEYCODE_MEDIA_PLAY) {
        setPaused(false);
        resetHideTimer();
        return;
      }
      if (keyCode === KEYCODE_MEDIA_PAUSE) {
        setPaused(true);
        setShowControls(true);
        return;
      }
      if (keyCode === KEYCODE_MEDIA_STOP) {
        onClose();
        return;
      }
      if (keyCode === KEYCODE_MEDIA_NEXT) {
        handleNext();
        resetHideTimer();
        return;
      }
      if (keyCode === KEYCODE_MEDIA_PREVIOUS) {
        handlePrev();
        resetHideTimer();
        return;
      }
      if (keyCode === KEYCODE_MEDIA_FAST_FORWARD) {
        handleSeek(15);
        return;
      }
      if (keyCode === KEYCODE_MEDIA_REWIND) {
        handleSeek(-15);
        return;
      }

      // When OSD is hidden, ANY D-Pad / OK / Menu button wakes it up immediately!
      if (!showControls && !showPlaylist) {
        if (keyCode === KEYCODE_DPAD_LEFT) {
          handleSeek(-15);
        } else if (keyCode === KEYCODE_DPAD_RIGHT) {
          handleSeek(15);
        } else if (
          keyCode === KEYCODE_DPAD_CENTER ||
          keyCode === KEYCODE_ENTER ||
          keyCode === KEYCODE_DPAD_UP ||
          keyCode === KEYCODE_DPAD_DOWN ||
          keyCode === KEYCODE_MENU
        ) {
          resetHideTimer();
        }
      } else {
        // Keep OSD alive while navigating buttons with D-Pad
        if (
          keyCode === KEYCODE_DPAD_LEFT ||
          keyCode === KEYCODE_DPAD_RIGHT ||
          keyCode === KEYCODE_DPAD_UP ||
          keyCode === KEYCODE_DPAD_DOWN ||
          keyCode === KEYCODE_MENU
        ) {
          resetHideTimer();
        }
      }
    });
    return () => sub.remove();
  }, [
    minimized,
    showControls,
    showPlaylist,
    resetHideTimer,
    handleNext,
    handlePrev,
    handleSeek,
    onClose,
  ]);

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
    <View
      pointerEvents="box-none"
      style={minimized ? styles.miniWrapper : styles.fullRoot}>
      <View style={minimized ? styles.miniVideoBox : styles.fullVideoBox}>
        <Video
          ref={videoRef}
          source={{uri: currentVideo.uri || `file://${currentVideo.path}`}}
          style={styles.video}
          viewType={ViewType.TEXTURE}
          controls={false}
          focusable={false}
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
            setErrorMsg(
              'Formato/códec no soportado por el reproductor interno.',
            );
            setShowControls(true);
          }}
        />

        {buffering && (
          <View style={styles.centerOverlay} pointerEvents="none">
            <ActivityIndicator size="small" color={theme.accent} />
          </View>
        )}
      </View>

      {/* MINI-PLAYER BAR (when minimized in bottom-right corner) */}
      {minimized ? (
        <View style={styles.miniControlsBox}>
          <Text style={styles.miniTitle} numberOfLines={1}>
            {currentVideo.name}
          </Text>
          <View style={styles.miniProgressTrack}>
            <View style={[styles.progressFill, {width: `${progressPct}%`}]} />
          </View>
          <View style={styles.miniBtnsRow}>
            <TVFocusable
              onPress={() => onToggleMinimize(false)}
              style={styles.miniPrimaryBtn}>
              <Text style={styles.miniPrimaryBtnText}>⛶ Ampliar</Text>
            </TVFocusable>
            <TVFocusable
              onPress={() => setPaused(p => !p)}
              style={styles.miniBtn}>
              <Text style={styles.miniBtnText}>{paused ? '▶' : '⏸'}</Text>
            </TVFocusable>
            <TVFocusable onPress={handleNext} style={styles.miniBtn}>
              <Text style={styles.miniBtnText}>⏭</Text>
            </TVFocusable>
            <TVFocusable onPress={onClose} style={styles.miniCloseBtn}>
              <Text style={styles.miniCloseText}>✕</Text>
            </TVFocusable>
          </View>
        </View>
      ) : (
        <>
          {/* Invisible focus catcher when OSD is hidden so pressing OK on any remote wakes controls */}
          {!showControls && !showPlaylist && !paused && (
            <Pressable
              hasTVPreferredFocus
              onPress={resetHideTimer}
              style={styles.wakeCatcher}
            />
          )}

          {errorMsg && (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{errorMsg}</Text>
              <View style={{flexDirection: 'row', gap: 10, marginTop: 10, justifyContent: 'center'}}>
                <TVFocusable
                  onPress={() =>
                    FileManagerAPI.openWithExternalPlayer(currentVideo.uri || currentVideo.path).catch(
                      () => {},
                    )
                  }
                  style={styles.ctrlBtn}>
                  <Text style={styles.ctrlBtnText}>
                    Abrir en VLC / Externo
                  </Text>
                </TVFocusable>
                <TVFocusable onPress={handleNext} style={styles.playPauseBtn}>
                  <Text style={styles.playPauseText}>Siguiente ⏭</Text>
                </TVFocusable>
              </View>
            </View>
          )}

          {/* FULL-SCREEN OSD CONTROLS OVERLAY */}
          {(showControls || showPlaylist || paused) && (
            <View style={styles.osdContainer} pointerEvents="box-none">
              {/* Top Bar */}
              <View style={styles.topBar}>
                <View style={{flex: 1, flexShrink: 1, minWidth: 0}}>
                  <View style={styles.badgeRow}>
                    {session.isEntireDiskMode && (
                      <View style={styles.diskBadge}>
                        <Text style={styles.diskBadgeText}>💽 TODO EL DISCO</Text>
                      </View>
                    )}
                    <Text style={styles.counterText} numberOfLines={1}>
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

                <View style={styles.topRightBtns}>
                  <TVFocusable
                    onFocus={resetHideTimer}
                    onPress={() => {
                      setShowPlaylist(false);
                      onToggleMinimize(true);
                    }}
                    style={styles.minimizeBtn}>
                    <Text style={styles.minimizeBtnText}>
                      🗕 Minimizar y buscar
                    </Text>
                  </TVFocusable>

                  <TVFocusable
                    onFocus={resetHideTimer}
                    onPress={onClose}
                    style={styles.closeBtn}>
                    <Text style={styles.closeBtnText}>✕ Cerrar</Text>
                  </TVFocusable>
                </View>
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
                        ? '🔁 Disco'
                        : repeatMode === 'one'
                        ? '🔂 Repetir 1'
                        : '➡ Normal'}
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

                  <TVFocusable
                    onFocus={resetHideTimer}
                    onPress={() => setShowControls(false)}
                    style={styles.ctrlBtn}>
                    <Text style={styles.ctrlBtnText}>👁 Ocultar</Text>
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
                  Lista ({session.playlist.length})
                </Text>
                <TVFocusable
                  hasTVPreferredFocus
                  onPress={() => setShowPlaylist(false)}
                  style={styles.drawerClose}>
                  <Text style={styles.drawerCloseText}>✕</Text>
                </TVFocusable>
              </View>
              <FlatList
                data={session.playlist}
                keyExtractor={item => item.path}
                initialNumToRender={8}
                maxToRenderPerBatch={6}
                windowSize={3}
                removeClippedSubviews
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
                        filePath={item.uri || item.path}
                        category="video"
                        width={72}
                        height={44}
                        borderRadius={6}
                        showBadge={false}
                      />
                      <View style={{flex: 1, flexShrink: 1, minWidth: 0}}>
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
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  fullRoot: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#000',
    zIndex: 100,
    elevation: 30,
  },
  fullVideoBox: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#000',
  },
  miniWrapper: {
    position: 'absolute',
    right: 26,
    bottom: 20,
    width: 276,
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.accent,
    borderRadius: theme.radiusMd,
    overflow: 'hidden',
    zIndex: 90,
    elevation: 25,
  },
  miniVideoBox: {
    width: '100%',
    height: 132,
    backgroundColor: '#000',
  },
  miniControlsBox: {
    padding: 8,
    backgroundColor: theme.sidebar,
  },
  miniTitle: {
    color: theme.text,
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 5,
  },
  miniProgressTrack: {
    height: 3,
    backgroundColor: '#334155',
    borderRadius: 2,
    overflow: 'hidden',
    marginBottom: 7,
  },
  miniBtnsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  miniPrimaryBtn: {
    flex: 1,
    backgroundColor: theme.accent,
    borderWidth: 2,
    borderColor: theme.accent,
    borderRadius: 6,
    paddingVertical: 5,
    alignItems: 'center',
  },
  miniPrimaryBtnText: {
    color: theme.accentText,
    fontSize: 11,
    fontWeight: '900',
  },
  miniBtn: {
    backgroundColor: theme.surfaceElevated,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: 6,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  miniBtnText: {
    color: theme.text,
    fontSize: 11,
    fontWeight: '800',
  },
  miniCloseBtn: {
    backgroundColor: theme.redSoft,
    borderWidth: 2,
    borderColor: 'rgba(239,68,68,0.45)',
    borderRadius: 6,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  miniCloseText: {
    color: theme.red,
    fontSize: 11,
    fontWeight: '900',
  },
  video: {
    width: '100%',
    height: '100%',
  },
  wakeCatcher: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 10,
  },
  centerOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBox: {
    position: 'absolute',
    top: '36%',
    alignSelf: 'center',
    backgroundColor: 'rgba(17,22,31,0.95)',
    borderWidth: 1,
    borderColor: theme.red,
    borderRadius: theme.radiusMd,
    paddingHorizontal: 20,
    paddingVertical: 14,
    zIndex: 60,
    elevation: 25,
    maxWidth: 460,
  },
  errorText: {
    color: theme.text,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  osdContainer: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'space-between',
    zIndex: 40,
    elevation: 20,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(17, 22, 31, 0.88)',
    paddingHorizontal: 26,
    paddingVertical: 14,
    gap: 12,
  },
  topRightBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 2,
  },
  diskBadge: {
    backgroundColor: theme.accent,
    borderRadius: 5,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  diskBadgeText: {
    color: theme.accentText,
    fontSize: 10,
    fontWeight: '900',
  },
  counterText: {
    color: theme.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
  },
  videoTitle: {
    color: theme.text,
    fontSize: 18,
    fontWeight: '800',
  },
  videoFolder: {
    color: theme.textMuted,
    fontSize: 11,
    marginTop: 1,
  },
  minimizeBtn: {
    backgroundColor: theme.blueSoft,
    borderWidth: 2,
    borderColor: theme.blue,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  minimizeBtnText: {
    color: '#93C5FD',
    fontSize: 12,
    fontWeight: '800',
  },
  closeBtn: {
    backgroundColor: theme.surfaceElevated,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  closeBtnText: {
    color: theme.text,
    fontSize: 12,
    fontWeight: '800',
  },
  bottomBar: {
    backgroundColor: 'rgba(17, 22, 31, 0.90)',
    paddingHorizontal: 26,
    paddingVertical: 14,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  timeText: {
    color: theme.text,
    fontSize: 12,
    fontWeight: '700',
    width: 56,
    textAlign: 'center',
  },
  progressTrack: {
    flex: 1,
    height: 6,
    backgroundColor: '#334155',
    borderRadius: 3,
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
    gap: 8,
  },
  ctrlBtn: {
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  ctrlBtnText: {
    color: theme.text,
    fontSize: 12,
    fontWeight: '700',
  },
  playPauseBtn: {
    backgroundColor: theme.accent,
    borderWidth: 2,
    borderColor: theme.accent,
    borderRadius: theme.radiusSm,
    paddingHorizontal: 18,
    paddingVertical: 8,
  },
  playPauseText: {
    color: theme.accentText,
    fontSize: 13,
    fontWeight: '900',
  },
  drawer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: 320,
    backgroundColor: 'rgba(22, 28, 39, 0.97)',
    borderLeftWidth: 1,
    borderLeftColor: theme.border,
    padding: 14,
    zIndex: 50,
    elevation: 24,
  },
  drawerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  drawerTitle: {
    color: theme.text,
    fontSize: 15,
    fontWeight: '800',
  },
  drawerClose: {
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  drawerCloseText: {
    color: theme.text,
    fontWeight: '800',
  },
  drawerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: 'transparent',
    borderRadius: theme.radiusSm,
    padding: 7,
    marginBottom: 7,
  },
  drawerItemActive: {
    borderColor: theme.accent,
    backgroundColor: theme.accentSoft,
  },
  drawerItemTitle: {
    color: theme.text,
    fontSize: 12,
    fontWeight: '700',
  },
  drawerItemSub: {
    color: theme.textMuted,
    fontSize: 10,
    marginTop: 2,
  },
});
