import React from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  TouchableWithoutFeedback,
  ViewStyle,
} from 'react-native';
import { X } from 'lucide-react-native';
import { colors } from '../tokens/colors';
import { typography } from '../tokens/typography';
import { radii } from '../tokens/radii';
import { spacing } from '../tokens/spacing';
import { sizing } from '../tokens/sizing';
import { shadows } from '../tokens/shadows';

export interface CasaModalProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  dismissible?: boolean;
  style?: ViewStyle;
}

/**
 * CasaModal
 * 
 * Centered dialog modal overlay with scrim and clean header dismiss action.
 */
export const CasaModal: React.FC<CasaModalProps> = ({
  visible,
  onClose,
  title,
  children,
  footer,
  dismissible = true,
  style,
}) => {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={dismissible ? onClose : undefined}
    >
      <TouchableWithoutFeedback onPress={dismissible ? onClose : undefined}>
        <View style={styles.overlay}>
          <TouchableWithoutFeedback>
            <View style={[styles.dialog, style]}>
              {title || dismissible ? (
                <View style={styles.header}>
                  <Text style={styles.title} numberOfLines={1}>
                    {title ?? ''}
                  </Text>
                  {dismissible ? (
                    <TouchableOpacity
                      onPress={onClose}
                      accessibilityRole="button"
                      accessibilityLabel="Close modal"
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      style={styles.closeButton}
                    >
                      <X size={sizing.iconSm} color={colors.textSecondary} strokeWidth={2} />
                    </TouchableOpacity>
                  ) : null}
                </View>
              ) : null}

              <View style={styles.body}>{children}</View>

              {footer ? <View style={styles.footer}>{footer}</View> : null}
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
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  dialog: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: colors.surface,
    borderRadius: radii.cardProminent,
    overflow: 'hidden',
    ...shadows.modal,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
  },
  title: {
    ...typography.cardHeading,
    color: colors.textPrimary,
    flex: 1,
  },
  closeButton: {
    padding: spacing.xs,
    marginLeft: spacing.sm,
  },
  body: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
  },
  footer: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.lg,
    paddingTop: spacing.sm,
  },
});

