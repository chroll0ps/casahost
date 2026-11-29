/**
 * CASAHOST Owner Mobile — Switchable Quick Control Menu
 * 
 * Provides the "⋯" action popover/modal to switch which inline control
 * is displayed in the compact All Devices row.
 * Only lists legitimate capabilities supported by that device.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  Pressable,
  StyleSheet,
} from 'react-native';
import { MoreHorizontal, Check, X } from 'lucide-react-native';
import { QuickControlOption, QuickControlType } from '../../utils/quick-controls-registry';
import { colors } from '../../design-system/tokens/colors';
import { radii } from '../../design-system/tokens/radii';
import { typography } from '../../design-system/tokens/typography';

export interface DeviceQuickControlMenuProps {
  options: QuickControlOption[];
  selectedType: QuickControlType;
  onSelectType: (type: QuickControlType) => void;
  deviceName: string;
}

export const DeviceQuickControlMenu: React.FC<DeviceQuickControlMenuProps> = ({
  options,
  selectedType,
  onSelectType,
  deviceName,
}) => {
  const [isOpen, setIsOpen] = useState(false);

  // If device only has 1 or fewer options, hide menu trigger
  if (options.length <= 1) {
    return (
      <View style={styles.spacer} />
    );
  }

  return (
    <>
      <TouchableOpacity
        style={styles.triggerButton}
        onPress={() => setIsOpen(true)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`Switch control for ${deviceName}`}
      >
        <MoreHorizontal size={18} color="#717784" />
      </TouchableOpacity>

      <Modal
        visible={isOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsOpen(false)}
      >
        <Pressable style={styles.backdrop} onPress={() => setIsOpen(false)}>
          <Pressable style={styles.menuContainer} onPress={(e) => e.stopPropagation()}>
            <View style={styles.header}>
              <View>
                <Text style={styles.headerTitle}>Switch Inline Control</Text>
                <Text style={styles.headerSubtitle} numberOfLines={1}>
                  {deviceName}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setIsOpen(false)}
                style={styles.closeBtn}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <X size={18} color="#717784" />
              </TouchableOpacity>
            </View>

            <View style={styles.optionsList}>
              {options.map((opt) => {
                const isSelected = opt.type === selectedType;
                return (
                  <TouchableOpacity
                    key={opt.type}
                    style={[styles.optionRow, isSelected && styles.optionRowSelected]}
                    onPress={() => {
                      onSelectType(opt.type);
                      setIsOpen(false);
                    }}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.optionLabel,
                        isSelected && styles.optionLabelSelected,
                      ]}
                    >
                      {opt.label}
                    </Text>
                    {isSelected && <Check size={18} color={colors.primary} strokeWidth={2.5} />}
                  </TouchableOpacity>
                );
              })}
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  triggerButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E6E8EC',
  },
  spacer: {
    width: 32,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  menuContainer: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: '#FFFFFF',
    borderRadius: radii.xl,
    padding: 20,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    paddingBottom: 12,
  },
  headerTitle: {
    fontSize: 16,
    fontFamily: typography.fontFamily.bold,
    color: '#17191D',
  },
  headerSubtitle: {
    fontSize: 13,
    fontFamily: typography.fontFamily.regular,
    color: '#717784',
    marginTop: 2,
  },
  closeBtn: {
    padding: 4,
  },
  optionsList: {
    gap: 6,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: radii.lg,
    backgroundColor: '#F8F9FA',
  },
  optionRowSelected: {
    backgroundColor: '#FFF4ED',
  },
  optionLabel: {
    fontSize: 14,
    fontFamily: typography.fontFamily.medium,
    color: '#17191D',
  },
  optionLabelSelected: {
    color: colors.primary,
    fontFamily: typography.fontFamily.bold,
  },
});
