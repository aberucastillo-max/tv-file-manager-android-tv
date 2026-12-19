import React from 'react';
import {FlatList, StyleSheet, Text, View} from 'react-native';
import {TVFocusable} from '../components/TVFocusable';
import {theme} from '../theme';

interface FavoritesScreenProps {
  favorites: Array<{label: string; path: string}>;
  onOpenPath: (path: string) => void;
  onRemoveFavorite: (path: string) => void;
}

export const FavoritesScreen: React.FC<FavoritesScreenProps> = ({
  favorites,
  onOpenPath,
  onRemoveFavorite,
}) => {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Carpetas Favoritas</Text>
      <Text style={styles.subtitle}>
        Acceso rápido a tus carpetas preferidas en la TV o discos USB
      </Text>

      {favorites.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.emptyIcon}>⭐</Text>
          <Text style={styles.emptyText}>Aún no tienes carpetas favoritas.</Text>
          <Text style={styles.emptySub}>
            Abre cualquier carpeta en el explorador y pulsa "☆ Favorito" para fijarla aquí.
          </Text>
        </View>
      ) : (
        <FlatList
          data={favorites}
          keyExtractor={item => item.path}
          style={{marginTop: 18}}
          renderItem={({item, index}) => (
            <View style={styles.row}>
              <TVFocusable
                hasTVPreferredFocus={index === 0}
                onPress={() => onOpenPath(item.path)}
                style={styles.card}>
                <Text style={styles.star}>⭐</Text>
                <View style={{flex: 1}}>
                  <Text style={styles.name}>{item.label}</Text>
                  <Text style={styles.path} numberOfLines={1}>
                    {item.path}
                  </Text>
                </View>
                <Text style={styles.openText}>Abrir →</Text>
              </TVFocusable>
              <TVFocusable
                onPress={() => onRemoveFavorite(item.path)}
                style={styles.removeBtn}>
                <Text style={styles.removeText}>Quitar</Text>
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
    fontWeight: '700',
  },
  emptySub: {
    color: theme.textMuted,
    fontSize: 13,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  card: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.surface,
    borderWidth: 2,
    borderColor: theme.border,
    borderRadius: theme.radiusMd,
    padding: 14,
    gap: 14,
  },
  star: {
    fontSize: 22,
  },
  name: {
    color: theme.text,
    fontSize: 16,
    fontWeight: '800',
  },
  path: {
    color: theme.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  openText: {
    color: theme.accent,
    fontSize: 13,
    fontWeight: '700',
  },
  removeBtn: {
    backgroundColor: theme.redSoft,
    borderWidth: 2,
    borderColor: 'rgba(239,68,68,0.4)',
    borderRadius: theme.radiusSm,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  removeText: {
    color: theme.red,
    fontWeight: '700',
    fontSize: 13,
  },
});
