import React from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableWithoutFeedback,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CasaButton } from './CasaButton';
import { colors } from '../tokens/colors';
import { typography } from '../tokens/typography';
import { radii } from '../tokens/radii';
import { spacing } from '../tokens/spacing';
import { shadows } from '../tokens/shadows';

export interface CasaConfirmationSheetProps {
  visible: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  style?: ViewStyle;
}

/**
 * CasaConfirmationSheet
 * 
 * Bottom confirmation drawer for sensitive actions (e.g. revoking pass, deleting scene).
 */
export const CasaConfirmationSheet: React.FC<CasaConfirmationSheetProps> = ({
  visible,
  onCancel,
  onConfirm,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  loading = false,
  style,
}) => {
  const insets = useSafeAreaInsets();
  const bottomPadding = Math.max(insets.bottom, spacing.base);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onCancel}
    >
      <TouchableWithoutFeedback onPress={onCancel}>
        <View style={styles.overlay}>
          <TouchableWithoutFeedback>
            <View
              style={[
                styles.sheet,
                { paddingBottom: bottomPadding },
                style,
              ]}
            >
              <View style={styles.handle} />
              <Text style={styles.title}>{title}</Text>
              <Text style={styles.message}>{message}</Text>

              <View style={styles.buttonStack}>
                <CasaButton
                  label={confirmLabel}
                  onPress={onConfirm}
                  variant={destructive ? 'danger' : 'primary'}
                  loading={loading}
                  style={styles.primaryButton}
                />
                <CasaButton
                  label={cancelLabel}
                  onPress={onCancel}
                  variant="outline"
                  disabled={loading}
                />
              </View>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.sheetTop,
    borderTopRightRadius: radii.sheetTop,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    ...shadows.modal,
  },
  handle: {
    width: 36,
    height: 4,
    backgroundColor: colors.divider,
    borderRadius: radii.pill,
    alignSelf: 'center',
    marginBottom: spacing.base,
  },
  title: {
    ...typography.screenHeading,
    fontSize: 20,
    lineHeight: 26,
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  message: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: spacing.xl,
    paddingHorizontal: spacing.sm,
  },
  buttonStack: {
    gap: spacing.sm,
  },
  primaryButton: {
    marginBottom: spacing.xs,
  },
});

