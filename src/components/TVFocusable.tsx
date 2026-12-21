import React, {useState} from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  ViewStyle,
} from 'react-native';
import {theme} from '../theme';

interface TVFocusableProps {
  children: React.ReactNode | ((focused: boolean) => React.ReactNode);
  onPress?: () => void;
  onLongPress?: () => void;
  onFocus?: () => void;
  style?: StyleProp<ViewStyle>;
  focusedStyle?: StyleProp<ViewStyle>;
  hasTVPreferredFocus?: boolean;
  disabled?: boolean;
}

export const TVFocusable: React.FC<TVFocusableProps> = ({
  children,
  onPress,
  onLongPress,
  onFocus,
  style,
  focusedStyle,
  hasTVPreferredFocus = false,
  disabled = false,
}) => {
  const [focused, setFocused] = useState(false);

  return (
    <Pressable
      disabled={disabled}
      hasTVPreferredFocus={hasTVPreferredFocus}
      onPress={onPress}
      onLongPress={onLongPress}
      onFocus={() => {
        setFocused(true);
        onFocus?.();
      }}
      onBlur={() => setFocused(false)}
      style={[
        style,
        focused && styles.defaultFocused,
        focused && focusedStyle,
        disabled && styles.disabled,
      ]}>
      {typeof children === 'function' ? children(focused) : children}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  defaultFocused: {
    borderColor: theme.focusRing,
    borderWidth: 2,
    transform: [{scale: 1.04}],
    zIndex: 2,
    elevation: 6,
  },
  disabled: {
    opacity: 0.45,
  },
});
