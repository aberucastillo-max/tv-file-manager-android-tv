import React, {useMemo} from 'react';
import {StyleSheet, View} from 'react-native';
import * as qrcodeModule from 'qrcode-generator';

interface QrCodeViewProps {
  value: string;
  size?: number;
  backgroundColor?: string;
  color?: string;
}

/**
 * Pure React Native QR Code renderer (zero native SVG dependencies).
 */
export const QrCodeView: React.FC<QrCodeViewProps> = ({
  value,
  size = 156,
  backgroundColor = '#FFFFFF',
  color = '#11161F',
}) => {
  const matrix = useMemo(() => {
    try {
      const qrFactory: any =
        (qrcodeModule as any).default ?? qrcodeModule;
      const qr = qrFactory(0, 'M');
      qr.addData(value);
      qr.make();
      const count = qr.getModuleCount();
      const rows: boolean[][] = [];
      for (let r = 0; r < count; r++) {
        const row: boolean[] = [];
        for (let c = 0; c < count; c++) {
          row.push(qr.isDark(r, c));
        }
        rows.push(row);
      }
      return rows;
    } catch {
      return [[true]];
    }
  }, [value]);

  const count = matrix.length || 1;
  const cellSize = Math.max(1, Math.floor(size / count));
  const actualSize = cellSize * count;

  return (
    <View
      style={[
        styles.container,
        {width: actualSize, height: actualSize, backgroundColor},
      ]}>
      {matrix.map((row, r) => (
        <View key={r} style={styles.row}>
          {row.map((dark, c) => (
            <View
              key={c}
              style={{
                width: cellSize,
                height: cellSize,
                backgroundColor: dark ? color : backgroundColor,
              }}
            />
          ))}
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
  },
});
