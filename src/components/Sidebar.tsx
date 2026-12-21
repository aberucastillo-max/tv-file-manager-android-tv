import React from 'react';
import {Image, StyleSheet, Text, View} from 'react-native';
import {theme} from '../theme';
import type {NavSection} from '../types';
import {TVFocusable} from './TVFocusable';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  usbCount: number;
  wifiRunning: boolean;
}

const NAV_ITEMS: Array<{id: NavSection; icon: string; label: string}> = [
  {id: 'storage', icon: '💾', label: 'Almacenamiento'},
  {id: 'videos', icon: '🎬', label: 'Biblioteca Videos'},
  {id: 'wifi', icon: '📱', label: 'Recibir Teléfono'},
  {id: 'apks', icon: '🤖', label: 'Instalar APKs'},
  {id: 'favorites', icon: '⭐', label: 'Favoritos'},
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeSection,
  onSelectSection,
  usbCount,
  wifiRunning,
}) => {
  return (
    <View style={styles.container}>
      <View style={styles.brandRow}>
        <Image
          source={require('../assets/icon.png')}
          style={styles.brandIcon}
          resizeMode="contain"
        />
        <View style={styles.brandTextWrap}>
          <Text style={styles.brandTitle}>
            <Text style={styles.brandAccent}>TV </Text>FILE
          </Text>
          <Text style={styles.brandSubtitle}>MANAGER</Text>
        </View>
      </View>

      <View style={styles.navList}>
        {NAV_ITEMS.map((item, idx) => {
          const isActive =
            activeSection === item.id ||
            ((activeSection === 'explorer' || activeSection === 'category') &&
              item.id === 'storage');
          return (
            <TVFocusable
              key={item.id}
              hasTVPreferredFocus={idx === 0}
              onPress={() => onSelectSection(item.id)}
              style={[styles.navItem, isActive && styles.navItemActive]}
              focusedStyle={styles.navItemFocused}>
              {focused => (
                <View style={styles.navInner}>
                  <Text style={styles.navIcon}>{item.icon}</Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.navLabel,
                      isActive && styles.navLabelActive,
                      focused && styles.navLabelFocused,
                    ]}>
                    {item.label}
                  </Text>
                  {item.id === 'storage' && usbCount > 0 && (
                    <View style={styles.badge}>
                      <Text style={styles.badgeText}>{usbCount} USB</Text>
                    </View>
                  )}
                  {item.id === 'wifi' && wifiRunning && (
                    <View style={[styles.badge, styles.badgeGreen]}>
                      <Text style={styles.badgeText}>ON</Text>
                    </View>
                  )}
                </View>
              )}
            </TVFocusable>
          );
        })}
      </View>

      <View style={styles.footer}>
        <Text style={styles.footerText}>Sin guardado de datos de video</Text>
        <Text style={styles.footerSub}>Solo lectura en RAM · D-Pad Ready</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: 196,
    backgroundColor: theme.sidebar,
    borderRightWidth: 1,
    borderRightColor: theme.border,
    paddingVertical: 16,
    paddingHorizontal: 10,
    justifyContent: 'space-between',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    marginBottom: 18,
    gap: 10,
  },
  brandIcon: {
    width: 38,
    height: 38,
    borderRadius: 9,
  },
  brandTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  brandTitle: {
    color: theme.text,
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  brandAccent: {
    color: theme.accent,
  },
  brandSubtitle: {
    color: theme.textSecondary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.8,
  },
  navList: {
    flex: 1,
    gap: 6,
  },
  navItem: {
    borderRadius: theme.radiusMd,
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: 'transparent',
    paddingVertical: 10,
    paddingHorizontal: 10,
  },
  navItemActive: {
    backgroundColor: theme.accentSoft,
    borderColor: 'rgba(255, 168, 0, 0.35)',
  },
  navItemFocused: {
    backgroundColor: theme.focusBg,
    borderColor: theme.focusRing,
  },
  navInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  navIcon: {
    fontSize: 16,
  },
  navLabel: {
    flex: 1,
    flexShrink: 1,
    color: theme.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  navLabelActive: {
    color: theme.accent,
    fontWeight: '700',
  },
  navLabelFocused: {
    color: theme.text,
  },
  badge: {
    backgroundColor: theme.accent,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  badgeGreen: {
    backgroundColor: theme.green,
  },
  badgeText: {
    color: theme.accentText,
    fontSize: 10,
    fontWeight: '800',
  },
  footer: {
    borderTopWidth: 1,
    borderTopColor: theme.border,
    paddingTop: 12,
    paddingHorizontal: 8,
  },
  footerText: {
    color: theme.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  footerSub: {
    color: theme.textMuted,
    fontSize: 10,
    marginTop: 2,
  },
});
