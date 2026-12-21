import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {theme} from '../theme';
import type {StorageAccessInfo} from '../types';

const yesNo = (v: boolean) => (v ? 'SÍ' : 'NO');

/** One line that says exactly what storage access Android gave the app. */
export const AccessDiagnostics: React.FC<{info: StorageAccessInfo}> = ({info}) => (
  <Text style={styles.diag}>
    Android {info.androidVersion} · Acceso a todos los archivos: {yesNo(info.allFilesAccess)}
    {' · '}Lectura: {yesNo(info.readGranted)} · Modo legacy: {yesNo(info.legacyMode)}
    {' · '}Pantalla de acceso total en la TV: {info.allFilesScreenAvailable ? 'SÍ' : 'NO EXISTE'}
  </Text>
);

/**
 * Many Android TV / Google TV builds have no "All files access" settings screen,
 * so the permission can only be granted once from a computer or phone with ADB.
 */
export const AdbGrantHint: React.FC<{info: StorageAccessInfo}> = ({info}) => (
  <View style={styles.card}>
    <Text style={styles.title}>
      Tu TV no tiene la pantalla "Acceso a todos los archivos"
    </Text>
    <Text style={styles.body}>
      Sin ese permiso Android oculta los archivos de las carpetas ocultas (se ven vacías).
      Puedes concederlo una sola vez con ADB: activa Opciones de desarrollador → Depuración
      por red/USB en la TV y ejecuta desde un PC (o una app ADB del móvil):
    </Text>
    <Text style={styles.code} selectable>
      adb shell appops set --uid {info.packageName} MANAGE_EXTERNAL_STORAGE allow
    </Text>
    <Text style={styles.body}>Después vuelve a abrir TV File Manager.</Text>
  </View>
);

const styles = StyleSheet.create({
  diag: {
    color: theme.textMuted,
    fontSize: 12,
    textAlign: 'center',
    marginTop: 10,
    paddingHorizontal: 24,
  },
  card: {
    marginTop: 12,
    padding: 14,
    borderRadius: 10,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    maxWidth: 720,
  },
  title: {
    color: theme.accent,
    fontSize: 15,
    fontWeight: '800',
    marginBottom: 6,
  },
  body: {
    color: theme.text,
    fontSize: 13,
    lineHeight: 18,
  },
  code: {
    color: theme.accent,
    fontFamily: 'monospace',
    fontSize: 13,
    marginVertical: 8,
  },
});
