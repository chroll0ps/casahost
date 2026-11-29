/**
 * CASAHOST Owner Mobile — M1 Design System Showcase
 * 
 * Development-only visual harness demonstrating all V3 design tokens and primitives.
 * Contains ZERO fake business content — uses purely neutral design-system test labels.
 */

import React, { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Bell, Settings } from 'lucide-react-native';
import {
  CasaScreen,
  CasaHeader,
  CasaCard,
  CasaButton,
  CasaIconButton,
  CasaStatusChip,
  CasaToggle,
  CasaBottomNavigation,
  CasaSectionHeader,
  CasaSearchField,
  CasaFilterChip,
  CasaMetricCard,
  CasaEmptyState,
  CasaErrorState,
  CasaSkeleton,
  CasaModal,
  CasaConfirmationSheet,
  CasaToast,
  colors,
  typography,
  spacing,
} from '../design-system';

export const DevelopmentShowcaseScreen: React.FC = () => {
  const [toggleState, setToggleState] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFilter, setSelectedFilter] = useState('All');
  const [modalVisible, setModalVisible] = useState(false);
  const [sheetVisible, setSheetVisible] = useState(false);

  return (
    <CasaScreen scrollable bottomClearance={false}>
      <CasaHeader
        title="Design System Showcase"
        subtitle="M1 Foundation"
        variant="root"
        rightAction={
          <CasaIconButton
            icon={<Settings size={20} color={colors.textPrimary} />}
            onPress={() => {}}
            accessibilityLabel="Settings"
          />
        }
      />

      {/* Typography Preview */}
      <CasaSectionHeader title="Typography Hierarchy" />
      <CasaCard>
        <Text style={typography.display}>Display Title</Text>
        <Text style={typography.screenHeading}>Screen Heading</Text>
        <Text style={typography.sectionHeading}>Section Heading</Text>
        <Text style={typography.cardHeading}>Card Heading</Text>
        <Text style={typography.bodyMedium}>Body Medium Text</Text>
        <Text style={typography.body}>Body Regular Content</Text>
        <Text style={typography.secondary}>Secondary Description</Text>
        <Text style={typography.caption}>Caption Text</Text>
      </CasaCard>

      {/* Buttons */}
      <CasaSectionHeader title="Buttons & Actions" />
      <CasaCard>
        <View style={styles.buttonCol}>
          <CasaButton
            label="Primary Action"
            variant="primary"
            onPress={() => {}}
          />
          <CasaButton
            label="Secondary Action"
            variant="secondary"
            onPress={() => {}}
          />
          <CasaButton
            label="Outline Button"
            variant="outline"
            onPress={() => {}}
          />
          <CasaButton
            label="Destructive Action"
            variant="danger"
            onPress={() => {}}
          />
          <CasaButton
            label="Loading State"
            variant="primary"
            loading
            onPress={() => {}}
          />
          <CasaButton
            label="Disabled State"
            variant="primary"
            disabled
            onPress={() => {}}
          />
        </View>
      </CasaCard>

      {/* Status Chips */}
      <CasaSectionHeader title="Status Badges" />
      <CasaCard>
        <View style={styles.chipRow}>
          <CasaStatusChip label="Online / Active" variant="success" />
          <CasaStatusChip label="Expiring Soon" variant="warning" />
          <CasaStatusChip label="Offline / Alert" variant="danger" />
          <CasaStatusChip label="Scheduled" variant="info" />
          <CasaStatusChip label="Archived" variant="neutral" />
        </View>
      </CasaCard>

      {/* Interactive Controls */}
      <CasaSectionHeader title="Interactive Controls" />
      <CasaCard>
        <View style={styles.controlRow}>
          <Text style={typography.bodyMedium}>Toggle Switch Control</Text>
          <CasaToggle value={toggleState} onValueChange={setToggleState} />
        </View>
        <View style={styles.separator} />
        <CasaSearchField
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Filter primitives..."
        />
        <View style={styles.separator} />
        <View style={styles.chipRow}>
          {['All', 'Active', 'Scheduled', 'Archived'].map((item) => (
            <CasaFilterChip
              key={item}
              label={item}
              selected={selectedFilter === item}
              onPress={() => setSelectedFilter(item)}
              count={item === 'All' ? 12 : 3}
            />
          ))}
        </View>
      </CasaCard>

      {/* Metric Cards */}
      <CasaSectionHeader title="Metric Cards" />
      <CasaMetricCard
        label="Ambient Metric"
        value="22.5"
        unit="°C"
        trend="Comfort Range"
        trendPositive
        subtitle="Last synchronized just now"
        icon={<Bell size={18} color={colors.textSecondary} />}
      />

      {/* Feedback & Notifications */}
      <CasaSectionHeader title="Feedback Toasts" />
      <View style={styles.toastStack}>
        <CasaToast variant="success" title="Success" message="Action completed successfully." />
        <CasaToast variant="warning" title="Warning" message="Connection degraded. Retrying." />
        <CasaToast variant="error" title="Error" message="Unable to complete request." />
      </View>

      {/* Skeleton Loading */}
      <CasaSectionHeader title="Skeleton Shimmer" />
      <CasaCard>
        <View style={styles.skeletonRow}>
          <CasaSkeleton width={44} height={44} circle />
          <View style={styles.skeletonTextCol}>
            <CasaSkeleton width="70%" height={16} />
            <CasaSkeleton width="45%" height={12} style={{ marginTop: 6 }} />
          </View>
        </View>
      </CasaCard>

      {/* Modal & Sheet Dialogs */}
      <CasaSectionHeader title="Dialogs & Overlays" />
      <CasaCard>
        <View style={styles.buttonCol}>
          <CasaButton
            label="Open Modal Dialog"
            variant="outline"
            onPress={() => setModalVisible(true)}
          />
          <CasaButton
            label="Open Confirmation Sheet"
            variant="outline"
            onPress={() => setSheetVisible(true)}
          />
        </View>
      </CasaCard>

      {/* Empty & Error States */}
      <CasaSectionHeader title="State Displays" />
      <CasaCard>
        <CasaEmptyState
          title="Empty State Container"
          description="Neutral container used when no resources have been created yet."
          actionLabel="Sample CTA"
          onAction={() => {}}
        />
        <View style={styles.separator} />
        <CasaErrorState
          title="Normalized Error State"
          message="Server communication failure. Safe fallback without raw stack traces."
          onRetry={() => {}}
        />
      </CasaCard>

      {/* Floating Bottom Navigation Preview */}
      <CasaSectionHeader title="Floating Navigation Capsule" />
      <CasaCard>
        <Text style={[typography.secondary, { marginBottom: spacing.md }]}>
          Capsule navigation preview matching Design Reference V3 (dark background, solid orange circle on active tab, white outline inactive icons):
        </Text>
        <View style={{ height: 80, justifyContent: 'center' }}>
          <CasaBottomNavigation
            activeKey="Home"
            onSelect={() => {}}
            style={{ position: 'relative', bottom: 0, left: 0, right: 0 }}
          />
        </View>
      </CasaCard>

      {/* Dialog Components */}
      <CasaModal
        visible={modalVisible}
        onClose={() => setModalVisible(false)}
        title="Example Modal Dialog"
      >
        <Text style={typography.body}>
          This is a centered dialog surface with standard scrim and responsive constraints.
        </Text>
      </CasaModal>

      <CasaConfirmationSheet
        visible={sheetVisible}
        onCancel={() => setSheetVisible(false)}
        onConfirm={() => setSheetVisible(false)}
        title="Confirm Destructive Action"
        message="Are you sure you want to proceed? This is a preview of the confirmation drawer."
        confirmLabel="Proceed"
        destructive
      />
    </CasaScreen>
  );
};

const styles = StyleSheet.create({
  buttonCol: {
    gap: spacing.sm,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  controlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.xs,
  },
  separator: {
    height: 1,
    backgroundColor: colors.borderLight,
    marginVertical: spacing.md,
  },
  toastStack: {
    gap: spacing.sm,
    marginBottom: spacing.base,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  skeletonTextCol: {
    flex: 1,
    marginLeft: spacing.md,
  },
});

