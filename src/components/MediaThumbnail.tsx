import React, {useEffect, useState} from 'react';
import {Image, StyleSheet, Text, View} from 'react-native';
import {FileManagerAPI} from '../native/fileManager';
import {theme} from '../theme';
import type {FileCategory} from '../types';

interface MediaThumbnailProps {
  filePath: string;
  category: FileCategory;
  width?: number;
  height?: number;
  borderRadius?: number;
  showBadge?: boolean;
}

/**
 * Renders live thumbnails for videos and images strictly in RAM.
 * No thumbnail or video data is ever persisted to disk.
 */
export const MediaThumbnail: React.FC<MediaThumbnailProps> = ({
  filePath,
  category,
  width = 160,
  height = 96,
  borderRadius = 8,
  showBadge = true,
}) => {
  const [dataUri, setDataUri] = useState<string | null>(null);
  const isMedia = category === 'video' || category === 'image';

  useEffect(() => {
    if (!isMedia) {
      return;
    }
    let cancelled = false;
    // Debounce 120ms so fast D-Pad scrolling on budget TVs skips off-screen decoding
    const timer = setTimeout(() => {
      FileManagerAPI.getMediaThumbnail(
        filePath,
        category === 'video',
        Math.min(width, 180),
        Math.min(height, 110),
      )
        .then(uri => {
          if (!cancelled && uri) {
            setDataUri(uri);
          }
        })
        .catch(() => {});
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [filePath, category, isMedia, width, height]);

  if (isMedia && dataUri) {
    return (
      <View style={[styles.wrap, {width, height, borderRadius}]}>
        <Image
          source={{uri: dataUri}}
          style={[styles.image, {borderRadius}]}
          resizeMode="cover"
        />
        {showBadge && category === 'video' && (
          <View style={styles.playBadge}>
            <Text style={styles.playBadgeText}>▶</Text>
          </View>
        )}
      </View>
    );
  }

  const iconInfo = getCategoryGlyph(category);

  return (
    <View
      style={[
        styles.placeholder,
        {
          width,
          height,
          borderRadius,
          backgroundColor: iconInfo.bg,
        },
      ]}>
      <Text style={[styles.glyph, {color: iconInfo.color, fontSize: Math.min(height * 0.42, 34)}]}>
        {iconInfo.glyph}
      </Text>
      {showBadge && category !== 'folder' && (
        <Text style={[styles.badgeLabel, {color: iconInfo.color}]}>
          {iconInfo.label}
        </Text>
      )}
    </View>
  );
};

function getCategoryGlyph(category: FileCategory) {
  switch (category) {
    case 'folder':
      return {glyph: '📁', label: 'CARPETA', color: theme.accent, bg: theme.accentSoft};
    case 'video':
      return {glyph: '🎬', label: 'VIDEO', color: theme.blue, bg: theme.blueSoft};
    case 'image':
      return {glyph: '🖼️', label: 'IMAGEN', color: '#38BDF8', bg: 'rgba(56,189,248,0.16)'};
    case 'audio':
      return {glyph: '🎵', label: 'AUDIO', color: theme.purple, bg: 'rgba(168,85,247,0.16)'};
    case 'apk':
      return {glyph: '🤖', label: 'APK', color: theme.green, bg: theme.greenSoft};
    case 'archive':
      return {glyph: '🗜️', label: 'ZIP', color: '#F59E0B', bg: 'rgba(245,158,11,0.16)'};
    case 'document':
      return {glyph: '📄', label: 'DOC', color: '#E2E8F0', bg: 'rgba(226,232,240,0.12)'};
    default:
      return {glyph: '📎', label: 'ARCHIVO', color: theme.textSecondary, bg: 'rgba(148,163,184,0.12)'};
  }
}

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
    backgroundColor: '#0B0F17',
    position: 'relative',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  playBadge: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(17, 22, 31, 0.82)',
    borderWidth: 1,
    borderColor: theme.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBadgeText: {
    color: theme.accent,
    fontSize: 12,
    fontWeight: '800',
    marginLeft: 2,
  },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  glyph: {
    fontWeight: '700',
  },
  badgeLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
});
