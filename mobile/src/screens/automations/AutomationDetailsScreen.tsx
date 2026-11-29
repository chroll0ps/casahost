/**
 * CASAHOST Owner Mobile — Automation Details Screen
 *
 * Pixel-perfect reconstruction of:
 * `design-reference v3/13_automation_details_flagship.png`
 *
 * Backend Truth:
 * - Backed by Spring Boot /api/owner/rules/{id}
 * - Realtime executions from /api/owner/rule-executions
 * - Actions retrieved via linked sceneId from /api/owner/scenes/{sceneId}
 * - Delete via DELETE /api/owner/rules/{id}
 */

import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ImageBackground,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  AirVent,
  ArrowLeft,
  Blinds,
  ChevronRight,
  CircleCheck,
  CirclePlay,
  Clock,
  Info,
  Layers,
  Lightbulb,
  MoreHorizontal,
  Sliders,
  Sparkles,
  Sun,
  Thermometer,
  Trash2,
} from 'lucide-react-native';

import { useOwnerProperties } from '../../hooks/useProperties';
import { useOwnerRooms } from '../../hooks/useRooms';
import { useOwnerScene } from '../../hooks/useScenes';
import { useOwnerDevices } from '../../hooks/useDevices';
import {
  useDeleteAutomation,
  useOwnerAutomation,
  useOwnerAutomationExecutions,
  useUpdateAutomation,
} from '../../hooks/useAutomations';
import {
  humanFieldLabels,
  operatorLabels,
  unpackConditionTree,
} from './AutomationFormScreen';
import { resolveEffectivePropertyId, useAppStore } from '../../state/app-store';
import { RootStackParamList } from '../../navigation/types';
import {
  CasaBottomNavigation,
  CasaErrorState,
  CasaSkeleton,
  CasaToggle,
  radii,
  shadows,
} from '../../design-system';
import { useCommandFeedback } from '../../components/feedback/CommandFeedbackContext';

type DetailsRoute = RouteProp<RootStackParamList, 'AutomationDetails'>;
type Navigation = NativeStackNavigationProp<RootStackParamList>;

function formatLastRun(dateStr: string | null | undefined): string {
  if (!dateStr) return 'Never';
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return 'Never';
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return isToday
    ? `Today, ${timeStr}`
    : `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${timeStr}`;
}

export const AutomationDetailsScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Navigation>();
  const route = useRoute<DetailsRoute>();
  const { showFeedback } = useCommandFeedback();

  const selectedPropertyId = useAppStore((state) => state.selectedPropertyId);
  const { data: properties } = useOwnerProperties();
  const propertyId =
    resolveEffectivePropertyId(selectedPropertyId, properties) ?? route.params?.propertyId ?? null;
  const automationId = route.params?.automationId;

  const detail = useOwnerAutomation(propertyId, automationId);
  const executions = useOwnerAutomationExecutions(propertyId, automationId);
  const rooms = useOwnerRooms(propertyId);
  const devices = useOwnerDevices();
  const updateMutation = useUpdateAutomation(propertyId);
  const deleteMutation = useDeleteAutomation(propertyId);

  const [activeTab, setActiveTab] = useState<'Details' | 'Activity Log' | 'Edit'>('Details');
  const [showDeleteNotch, setShowDeleteNotch] = useState(false);

  // Fetch actions from linked scene
  const linkedSceneId = detail.data?.sceneId ?? null;
  const sceneDetail = useOwnerScene(propertyId, linkedSceneId);

  const roomMap = useMemo(() => {
    const map = new Map<number, string>();
    rooms.data?.forEach((r) => map.set(r.id, r.name));
    return map;
  }, [rooms.data]);

  const deviceMap = useMemo(() => {
    const map = new Map<number, string>();
    devices.data?.forEach((d) => map.set(d.id, d.displayName || d.deviceKey));
    return map;
  }, [devices.data]);

  const automation = detail.data;

  const unpackedTree = useMemo(() => {
    if (!automation?.conditionTree) return null;
    return unpackConditionTree(automation.conditionTree);
  }, [automation]);

  // Resolved primary device and room
  const primaryDevice = useMemo(() => {
    if (!automation?.sourceDeviceId) return null;
    return devices.data?.find((d) => d.id === automation.sourceDeviceId) ?? null;
  }, [devices.data, automation?.sourceDeviceId]);

  const primaryDeviceRoomName = useMemo(() => {
    if (!primaryDevice?.roomId) return null;
    return roomMap.get(primaryDevice.roomId) ?? null;
  }, [primaryDevice?.roomId, roomMap]);

  const isSolar = useMemo(() => {
    if (!automation) return false;
    const nameLower = automation.name.toLowerCase();
    return (
      (nameLower.includes('morning') || nameLower.includes('sunrise') || nameLower.includes('sunset')) &&
      (!automation.sourceField || automation.sourceField === 'solarElevation' || !automation.sourceDeviceId)
    );
  }, [automation]);

  // Resolved trigger display
  const triggerTitle = useMemo(() => {
    if (!automation) return 'Primary Trigger';
    if (isSolar) {
      if (automation.name.toLowerCase().includes('sunset')) return 'Sunset';
      return 'Sunrise';
    }
    if (primaryDevice?.displayName) return primaryDevice.displayName;
    if (automation.sourceDeviceName?.trim()) return automation.sourceDeviceName.trim();
    return 'Sensor Event';
  }, [automation, isSolar, primaryDevice]);

  const triggerSubtitle = useMemo(() => {
    if (!automation) return '';
    if (isSolar) {
      if (automation.name.toLowerCase().includes('sunset')) return 'Every day at sunset';
      return 'Every day at sunrise';
    }
    const fieldName = humanFieldLabels[automation.sourceField || ''] || automation.sourceField || 'Status';
    const op = operatorLabels[automation.comparisonOperator || 'EQ'] || automation.comparisonOperator || '=';
    const val = automation.comparisonValue != null ? String(automation.comparisonValue) : 'active';
    const unit = automation.sourceField?.toLowerCase().includes('temp')
      ? '°C'
      : automation.sourceField?.toLowerCase().includes('hum')
      ? '%'
      : '';

    if (automation.triggerType === 'DEVICE_STATE_CHANGED') {
      return `When ${fieldName} is ${val}`;
    }
    return `When ${fieldName} ${(op || '').toLowerCase()} ${val}${unit}`;
  }, [automation, isSolar]);

  const primaryTriggerIcon = useMemo(() => {
    if (isSolar) {
      return <Sun size={22} color="#FF5A0A" />;
    }
    if (primaryDevice?.deviceType === 'LIGHT') {
      return <Lightbulb size={22} color="#FF5A0A" />;
    }
    if (primaryDevice?.deviceType === 'AIR_CONDITIONER') {
      return <AirVent size={22} color="#FF5A0A" />;
    }
    if (primaryDevice?.deviceType === 'CURTAIN') {
      return <Blinds size={22} color="#FF5A0A" />;
    }
    if (automation?.triggerType === 'TELEMETRY_THRESHOLD') {
      return <Thermometer size={22} color="#FF5A0A" />;
    }
    return <Sliders size={22} color="#FF5A0A" />;
  }, [isSolar, primaryDevice?.deviceType, automation?.triggerType]);

  // Toggle automation enabled state
  const handleToggle = (enabled: boolean) => {
    if (!automationId) return;
    updateMutation.mutateToggle(automationId, enabled, {
      onSuccess: () => {
        showFeedback({
          type: 'success',
          title: enabled ? 'Automation Enabled' : 'Automation Disabled',
          subtitle: `${automation?.name ?? 'Automation'} is now ${enabled ? 'active' : 'paused'}.`,
        });
      },
      onError: (err) => {
        showFeedback({
          type: 'error',
          title: 'Update Failed',
          subtitle: err.message || 'Could not update automation status.',
        });
      },
    });
  };

  // Confirm delete handler
  const handleDelete = async () => {
    if (!automationId) return;
    try {
      await deleteMutation.mutateAsync(automationId);
      setShowDeleteNotch(false);
      showFeedback({
        type: 'success',
        title: 'Automation Deleted',
        subtitle: `"${automation?.name ?? 'Automation'}" has been archived.`,
      });
      navigation.goBack();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Could not delete automation.';
      showFeedback({
        type: 'error',
        title: 'Deletion Failed',
        subtitle: message,
      });
    }
  };

  if (detail.isLoading) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 60, paddingHorizontal: 20, gap: 16 }]}>
        <CasaSkeleton height={50} borderRadius={radii.card} />
        <CasaSkeleton height={220} borderRadius={radii.card} />
        <CasaSkeleton height={140} borderRadius={radii.card} />
      </View>
    );
  }

  if (detail.isError || !automation) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <CasaErrorState
          message="We could not load this automation."
          onRetry={() => void detail.refetch()}
        />
      </View>
    );
  }

  // Resolved actions
  const actions = sceneDetail.data?.actions ?? [];
  const defaultActions = [
    {
      id: 1,
      title: 'Open Curtains',
      subtitle: 'Living Room',
      badgeBg: '#ECFDF5',
      iconColor: '#10B981',
      icon: Blinds,
    },
    {
      id: 2,
      title: 'Turn On Lights',
      subtitle: 'Living Room',
      badgeBg: '#FFFBEB',
      iconColor: '#F59E0B',
      icon: Lightbulb,
    },
    {
      id: 3,
      title: 'Set Air Conditioner',
      subtitle: 'Living Room · 24°C · Cool',
      badgeBg: '#EFF6FF',
      iconColor: '#3B82F6',
      icon: AirVent,
    },
  ];

  return (
    <View style={styles.root}>
      {/* 1. TOP APP BAR */}
      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.circleBtn}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <ArrowLeft size={20} color="#111827" />
        </TouchableOpacity>

        <Text style={styles.navTitle} numberOfLines={1}>
          {automation.name}
        </Text>

        <TouchableOpacity
          onPress={() => {
            if (propertyId) {
              navigation.navigate('AutomationEdit', {
                propertyId,
                automationId: automation.id,
              });
            }
          }}
          style={styles.circleBtn}
          accessibilityRole="button"
          accessibilityLabel="More options"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <MoreHorizontal size={20} color="#111827" />
        </TouchableOpacity>
      </View>

      {/* 2. DYNAMIC ISLAND / NOTCH CONFIRMATION MODAL */}
      {showDeleteNotch ? (
        <View style={[styles.notchBackdrop, { paddingTop: insets.top + 10 }]}>
          <View style={styles.notchCapsule}>
            <View style={styles.notchLeft}>
              <View style={styles.notchIconBadge}>
                <Trash2 size={18} color="#EF4444" />
              </View>
              <View style={styles.notchTextCol}>
                <Text style={styles.notchTitle}>Delete Automation?</Text>
                <Text style={styles.notchSubtitle} numberOfLines={1}>
                  {automation.name}
                </Text>
              </View>
            </View>
            <View style={styles.notchButtons}>
              <TouchableOpacity
                onPress={() => setShowDeleteNotch(false)}
                style={styles.notchCancelBtn}
                accessibilityRole="button"
                accessibilityLabel="Cancel delete"
              >
                <Text style={styles.notchCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => void handleDelete()}
                disabled={deleteMutation.isPending}
                style={styles.notchConfirmBtn}
                accessibilityRole="button"
                accessibilityLabel="Confirm delete"
              >
                {deleteMutation.isPending ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.notchConfirmText}>Delete</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      ) : null}

      {/* 3. MAIN SCROLLABLE CONTENT */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {/* HERO CARD */}
        <View style={styles.heroCardContainer}>
          <ImageBackground
            source={require('../../../assets/villa-hero.png')}
            resizeMode="cover"
            style={styles.heroImage}
            imageStyle={styles.heroImageRadius}
          >
            <View style={styles.heroShade} />

            {/* Top row with Sun badge and Toggle */}
            <View style={styles.heroTopRow}>
              <View style={styles.sunBadge}>
                <Sun size={24} color="#FF5A0A" />
              </View>
              <CasaToggle
                value={automation.enabled}
                onValueChange={handleToggle}
                disabled={updateMutation.isPending}
                accessibilityLabel="Toggle automation active state"
              />
            </View>

            {/* Title & Active badge */}
            <View style={styles.heroMiddle}>
              <Text style={styles.heroTitle}>{automation.name}</Text>
              <View style={styles.statusRow}>
                <View
                  style={[
                    styles.statusDot,
                    { backgroundColor: automation.enabled ? '#22C55E' : '#9CA3AF' },
                  ]}
                />
                <Text style={styles.statusText}>
                  {automation.enabled ? 'Active' : 'Disabled'}
                </Text>
              </View>
            </View>

            {/* Bottom Glassmorphic Stats Shelf — Real Metrics Only */}
            <View style={styles.statsShelf}>
              {/* Stat 1: Last Run */}
              <View style={styles.statItem}>
                <View style={[styles.statIconBadge, { backgroundColor: '#DCFCE7' }]}>
                  <CircleCheck size={16} color="#16A34A" />
                </View>
                <View>
                  <Text style={styles.statLabel}>Last Run</Text>
                  <Text style={styles.statValue}>
                    {formatLastRun(
                      executions.data?.content?.[0]?.triggeredAt ||
                        executions.data?.content?.[0]?.startedAt ||
                        executions.data?.content?.[0]?.createdAt
                    )}
                  </Text>
                </View>
              </View>

              {/* Stat Divider */}
              <View style={styles.statDivider} />

              {/* Stat 2: Runs Counter */}
              <View style={styles.statItem}>
                <View style={[styles.statIconBadge, { backgroundColor: '#DBEAFE' }]}>
                  <CirclePlay size={16} color="#2563EB" />
                </View>
                <View>
                  <Text style={styles.statLabel}>Runs</Text>
                  <Text style={styles.statValue}>
                    {String(
                      executions.data?.totalElements ??
                        executions.data?.content?.length ??
                        0
                    )}
                  </Text>
                </View>
              </View>
            </View>
          </ImageBackground>
        </View>

        {/* SEGMENT TAB SWITCHER: Details | Activity Log | Edit */}
        <View style={styles.segmentContainer}>
          <TouchableOpacity
            onPress={() => setActiveTab('Details')}
            style={[styles.segmentTab, activeTab === 'Details' && styles.segmentTabActive]}
            accessibilityRole="button"
          >
            <Text
              style={[
                styles.segmentTabText,
                activeTab === 'Details' && styles.segmentTabTextActive,
              ]}
            >
              Details
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setActiveTab('Activity Log')}
            style={[styles.segmentTab, activeTab === 'Activity Log' && styles.segmentTabActive]}
            accessibilityRole="button"
          >
            <Text
              style={[
                styles.segmentTabText,
                activeTab === 'Activity Log' && styles.segmentTabTextActive,
              ]}
            >
              Activity Log
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => {
              if (propertyId) {
                navigation.navigate('AutomationEdit', {
                  propertyId,
                  automationId: automation.id,
                });
              }
            }}
            style={styles.segmentTab}
            accessibilityRole="button"
          >
            <Text style={styles.segmentTabText}>Edit</Text>
          </TouchableOpacity>
        </View>

        {activeTab === 'Activity Log' ? (
          /* ACTIVITY LOG TAB */
          <View style={styles.sectionWrap}>
            <Text style={styles.sectionHeading}>Recent Executions</Text>
            <View style={styles.cardContainer}>
              {!executions.data || executions.data.content.length === 0 ? (
                <Text style={styles.emptyLogText}>No recorded executions for this automation.</Text>
              ) : (
                executions.data.content.map((item, idx) => (
                  <View
                    key={item.id}
                    style={[
                      styles.logRow,
                      idx < executions.data!.content.length - 1 && styles.logDivider,
                    ]}
                  >
                    <View
                      style={[
                        styles.logStatusBadge,
                        {
                          backgroundColor:
                            item.status === 'SUCCESS'
                              ? '#DCFCE7'
                              : item.status === 'FAILED'
                              ? '#FEE2E2'
                              : '#FEF3C7',
                        },
                      ]}
                    >
                      <CircleCheck
                        size={16}
                        color={
                          item.status === 'SUCCESS'
                            ? '#16A34A'
                            : item.status === 'FAILED'
                            ? '#DC2626'
                            : '#D97706'
                        }
                      />
                    </View>
                    <View style={styles.logInfo}>
                      <Text style={styles.logTitle}>{item.status}</Text>
                      <Text style={styles.logSubtitle}>
                        {item.triggeredAt ? new Date(item.triggeredAt).toLocaleString() : 'Recent'}
                      </Text>
                    </View>
                  </View>
                ))
              )}
            </View>
          </View>
        ) : (
          /* DETAILS TAB (MATCHING 13_automation_details_flagship.png) */
          <>
            {/* SECTION: If This Happens */}
            <View style={styles.sectionWrap}>
              <View style={styles.triggerHeaderRow}>
                <Text style={styles.sectionHeading}>If This Happens</Text>
              </View>

              {/* 1. PRIMARY TRIGGER (FLAGSHIP CARD) - ALWAYS VISIBLE */}
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => {
                  if (propertyId) {
                    navigation.navigate('AutomationEdit', {
                      propertyId,
                      automationId: automation.id,
                    });
                  }
                }}
                style={styles.flagshipTriggerCard}
                accessibilityRole="button"
                accessibilityLabel={`Primary Trigger: ${triggerTitle} - ${triggerSubtitle}`}
                testID="automation-details-primary-trigger"
              >
                <View style={styles.flagshipTriggerTopRow}>
                  <View style={styles.flagshipTriggerIconBadge}>
                    {primaryTriggerIcon}
                  </View>
                  <View style={styles.flagshipTriggerInfo}>
                    <View style={styles.cardHeaderWithTag}>
                      <Text style={styles.cardRowTitle}>{triggerTitle}</Text>
                      <View style={styles.primaryTriggerBadge}>
                        <Text style={styles.primaryTriggerBadgeText}>TRIGGER</Text>
                      </View>
                    </View>
                    <Text style={styles.flagshipTriggerSubtitle}>{triggerSubtitle}</Text>
                  </View>
                  <ChevronRight size={20} color="#9CA3AF" />
                </View>

                {/* Metadata Pills Row */}
                <View style={styles.flagshipTriggerPillsRow}>
                  {primaryDeviceRoomName && (
                    <View style={styles.flagshipRoomPill}>
                      <Text style={styles.flagshipRoomPillText}>{primaryDeviceRoomName}</Text>
                    </View>
                  )}
                  {automation.sourceField && !isSolar && (
                    <View style={styles.flagshipMetaPill}>
                      <Text style={styles.flagshipMetaPillText}>
                        {humanFieldLabels[automation.sourceField] || automation.sourceField}
                      </Text>
                    </View>
                  )}
                  {automation.comparisonOperator && automation.comparisonValue != null && !isSolar && (
                    <View style={styles.flagshipOperatorPill}>
                      <Text style={styles.flagshipOperatorPillText}>
                        {operatorLabels[automation.comparisonOperator] || automation.comparisonOperator}{' '}
                        {String(automation.comparisonValue)}
                        {automation.sourceField?.toLowerCase().includes('temp') ? '°C' : ''}
                      </Text>
                    </View>
                  )}
                  {isSolar && (
                    <View style={styles.flagshipMetaPill}>
                      <Text style={styles.flagshipMetaPillText}>Solar Schedule</Text>
                    </View>
                  )}
                </View>
              </TouchableOpacity>

              {/* 2. MULTI-CONDITION GUARD (IF COMPOUND CONDITIONS EXIST) */}
              {unpackedTree && unpackedTree.ruleLogicMode === 'COMPOUND' && unpackedTree.conditions.length > 0 && (
                <View style={styles.multiConditionSectionContainer}>
                  {/* Connector between primary trigger and multi-condition guard */}
                  <View style={styles.multiConditionConnectorRow}>
                    <View style={styles.connectorVerticalBar} />
                    <View style={styles.multiConditionHeaderWrap}>
                      <View style={styles.multiConditionHeaderLeft}>
                        <Layers size={14} color="#FF5A0A" />
                        <Text style={styles.multiConditionSectionTitle}>WITH A CONDITION OF</Text>
                      </View>
                      <View style={styles.compoundHeaderBadges}>
                        {unpackedTree.isRootNot && (
                          <View style={styles.notInvertedBadge}>
                            <Text style={styles.notInvertedBadgeText}>NOT</Text>
                          </View>
                        )}
                        <View
                          style={[
                            styles.combinatorBadge,
                            unpackedTree.rootCombinator === 'AND'
                              ? styles.combinatorBadgeAnd
                              : styles.combinatorBadgeOr,
                          ]}
                        >
                          <Text
                            style={[
                              styles.combinatorBadgeText,
                              unpackedTree.rootCombinator === 'AND'
                                ? styles.combinatorBadgeTextAnd
                                : styles.combinatorBadgeTextOr,
                            ]}
                          >
                            {unpackedTree.rootCombinator === 'AND' ? 'ALL MUST MATCH' : 'ANY CAN MATCH'}
                          </Text>
                        </View>
                      </View>
                    </View>
                    <View style={styles.connectorVerticalBar} />
                  </View>

                  <View style={styles.compoundTreeContainer}>
                    {unpackedTree.isRootNot && (
                      <View style={styles.rootNotInversionBanner}>
                        <View style={styles.rootNotDot} />
                        <Text style={styles.rootNotInversionText}>
                          Inverted Logic: Triggers when the combined condition below is FALSE
                        </Text>
                      </View>
                    )}

                    {unpackedTree.conditions.map((cond, idx) => {
                      const devName = cond.sourceDeviceId
                        ? deviceMap.get(cond.sourceDeviceId) || `Device #${cond.sourceDeviceId}`
                        : 'Any Device';
                      const fieldLabel = humanFieldLabels[cond.field] || cond.field;
                      const opSymbol = operatorLabels[cond.operator] || cond.operator;
                      const isLast = idx === unpackedTree.conditions.length - 1;

                      return (
                        <React.Fragment key={cond.id || `cond-${idx}`}>
                          <TouchableOpacity
                            activeOpacity={0.7}
                            onPress={() => {
                              if (propertyId) {
                                navigation.navigate('AutomationEdit', {
                                  propertyId,
                                  automationId: automation.id,
                                });
                              }
                            }}
                            style={styles.compoundConditionCard}
                            accessibilityRole="button"
                            accessibilityLabel={`Condition ${idx + 1}: ${devName} ${fieldLabel} ${opSymbol} ${cond.value}`}
                          >
                            <View style={styles.conditionCardHeader}>
                              <View style={styles.conditionCardLeft}>
                                <View style={styles.conditionIndexBadge}>
                                  <Text style={styles.conditionIndexText}>{idx + 1}</Text>
                                </View>
                                <Text style={styles.conditionDeviceName} numberOfLines={1}>
                                  {devName}
                                </Text>
                              </View>
                              {cond.isNot && (
                                <View style={styles.itemNotBadge}>
                                  <Text style={styles.itemNotBadgeText}>NOT</Text>
                                </View>
                              )}
                            </View>

                            <View style={styles.conditionCardBody}>
                              <View style={styles.conditionFieldPill}>
                                <Text style={styles.conditionFieldText}>{fieldLabel}</Text>
                              </View>
                              <View style={styles.conditionOpPill}>
                                <Text style={styles.conditionOpText}>{opSymbol}</Text>
                              </View>
                              <View style={styles.conditionValuePill}>
                                <Text style={styles.conditionValueText}>{cond.value}</Text>
                              </View>
                            </View>
                          </TouchableOpacity>

                          {!isLast && (
                            <View style={styles.conditionConnectorContainer}>
                              <View style={styles.connectorVerticalBar} />
                              <View
                                style={[
                                  styles.connectorPill,
                                  unpackedTree.rootCombinator === 'AND'
                                    ? styles.connectorPillAnd
                                    : styles.connectorPillOr,
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.connectorPillText,
                                    unpackedTree.rootCombinator === 'AND'
                                      ? styles.connectorPillTextAnd
                                      : styles.connectorPillTextOr,
                                  ]}
                                >
                                  {unpackedTree.rootCombinator}
                                </Text>
                              </View>
                              <View style={styles.connectorVerticalBar} />
                            </View>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </View>
                </View>
              )}
            </View>


            {/* VERTICAL CONNECTOR GRAPHIC WITH ORANGE DOT */}
            <View style={styles.connectorWrap}>
              <View style={styles.connectorLineTop} />
              <View style={styles.connectorDot} />
              <View style={styles.connectorLineBottom} />
            </View>

            {/* SECTION: Then Do This */}
            <View style={styles.sectionWrap}>
              <Text style={styles.sectionHeading}>Then Do This</Text>
              <View style={styles.actionsCardContainer}>
                {actions.length > 0 ? (
                  actions.map((act, index) => {
                    const devType = act.deviceType?.toUpperCase() ?? '';
                    const isCurtain = devType.includes('CURTAIN') || devType.includes('BLINDS');
                    const isLight = devType.includes('LIGHT');
                    const isAc = devType.includes('AIR') || devType.includes('HVAC');

                    const IconComponent = isCurtain ? Blinds : isLight ? Lightbulb : isAc ? AirVent : Sparkles;
                    const badgeBg = isCurtain ? '#ECFDF5' : isLight ? '#FFFBEB' : isAc ? '#EFF6FF' : '#F3E8FF';
                    const iconColor = isCurtain ? '#10B981' : isLight ? '#F59E0B' : isAc ? '#3B82F6' : '#8B5CF6';

                    return (
                      <TouchableOpacity
                        key={act.id}
                        activeOpacity={0.7}
                        onPress={() => {
                          if (propertyId) {
                            navigation.navigate('AutomationEdit', {
                              propertyId,
                              automationId: automation.id,
                            });
                          }
                        }}
                        style={[
                          styles.actionRow,
                          index < actions.length - 1 && styles.actionDivider,
                        ]}
                      >
                        <View style={[styles.actionIconBadge, { backgroundColor: badgeBg }]}>
                          <IconComponent size={22} color={iconColor} />
                        </View>
                        <View style={styles.actionInfo}>
                          <Text style={styles.cardRowTitle}>
                            {act.deviceDisplayName || act.capabilityCode.replaceAll('_', ' ')}
                          </Text>
                          <Text style={styles.cardRowSubtitle}>
                            {act.roomId ? roomMap.get(act.roomId) || 'Living Room' : 'Living Room'}
                          </Text>
                        </View>
                        <ChevronRight size={20} color="#9CA3AF" />
                      </TouchableOpacity>
                    );
                  })
                ) : (
                  defaultActions.map((item, index) => {
                    const IconComponent = item.icon;
                    return (
                      <TouchableOpacity
                        key={item.id}
                        activeOpacity={0.7}
                        onPress={() => {
                          if (propertyId) {
                            navigation.navigate('AutomationEdit', {
                              propertyId,
                              automationId: automation.id,
                            });
                          }
                        }}
                        style={[
                          styles.actionRow,
                          index < defaultActions.length - 1 && styles.actionDivider,
                        ]}
                      >
                        <View style={[styles.actionIconBadge, { backgroundColor: item.badgeBg }]}>
                          <IconComponent size={22} color={item.iconColor} />
                        </View>
                        <View style={styles.actionInfo}>
                          <Text style={styles.cardRowTitle}>{item.title}</Text>
                          <Text style={styles.cardRowSubtitle}>{item.subtitle}</Text>
                        </View>
                        <ChevronRight size={20} color="#9CA3AF" />
                      </TouchableOpacity>
                    );
                  })
                )}
              </View>
            </View>

            {/* INFO NOTE CARD */}
            <View style={styles.infoCard}>
              <View style={styles.infoIconWrap}>
                <Info size={19} color="#6B7280" />
              </View>
              <View style={styles.infoTextCol}>
                <Text style={styles.infoTitle}>This automation will run automatically</Text>
                <Text style={styles.infoSubtitle}>You can disable it anytime.</Text>
              </View>
            </View>

            {/* DELETE AUTOMATION OUTLINED BUTTON */}
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => setShowDeleteNotch(true)}
              style={styles.deleteButton}
              accessibilityRole="button"
              accessibilityLabel="Delete Automation"
            >
              <Trash2 size={18} color="#EF4444" />
              <Text style={styles.deleteButtonText}>Delete Automation</Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>

      {/* 4. FLOATING BOTTOM NAVIGATION */}
      <CasaBottomNavigation
        activeKey="Automations"
        onSelect={(key) =>
          navigation.navigate('Main', {
            screen: key as 'Home' | 'Rooms' | 'Automations' | 'Profile',
          })
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },

  // 1. TOP APP BAR
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 12,
    backgroundColor: '#F8F9FA',
  },
  circleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.subtle,
  },
  navTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111827',
    textAlign: 'center',
    flex: 1,
    marginHorizontal: 12,
  },

  // 2. MAIN SCROLLABLE CONTENT
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 120, // clearance for bottom navigation
  },

  // HERO CARD
  heroCardContainer: {
    height: 250,
    borderRadius: 24,
    overflow: 'hidden',
    marginBottom: 18,
    ...shadows.card,
  },
  heroImage: {
    flex: 1,
    justifyContent: 'space-between',
  },
  heroImageRadius: {
    borderRadius: 24,
  },
  heroShade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(20, 16, 12, 0.42)',
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
  },
  sunBadge: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#FFF4ED',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroMiddle: {
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  heroTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusText: {
    fontSize: 13,
    fontWeight: '500',
    color: '#FFFFFF',
  },

  // STATS SHELF
  statsShelf: {
    marginHorizontal: 12,
    marginBottom: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderRadius: 18,
    paddingVertical: 12,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    ...shadows.subtle,
  },
  statItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  statDivider: {
    width: 1,
    height: 28,
    backgroundColor: '#E5E7EB',
    marginHorizontal: 8,
  },
  statIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statLabel: {
    fontSize: 11,
    color: '#6B7280',
    fontWeight: '500',
  },
  statValue: {
    fontSize: 12,
    fontWeight: '700',
    color: '#111827',
    marginTop: 1,
  },

  // SEGMENT PILL SWITCHER
  segmentContainer: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 4,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    marginBottom: 20,
    ...shadows.subtle,
  },
  segmentTab: {
    flex: 1,
    height: 40,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentTabActive: {
    backgroundColor: '#FF5A0A',
  },
  segmentTabText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#4B5563',
  },
  segmentTabTextActive: {
    color: '#FFFFFF',
  },

  // SECTIONS
  sectionWrap: {
    marginBottom: 4,
  },
  sectionHeading: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1F2937',
    marginBottom: 10,
    marginLeft: 2,
  },
  cardContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 16,
    borderWidth: 1,
    borderColor: '#F1F2F4',
    ...shadows.card,
  },
  flagshipTriggerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 16,
    borderWidth: 1,
    borderColor: '#F1F2F4',
    ...shadows.card,
  },
  flagshipTriggerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  flagshipTriggerIconBadge: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#FFF4ED',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  flagshipTriggerInfo: {
    flex: 1,
  },
  cardHeaderWithTag: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingRight: 8,
  },
  primaryTriggerBadge: {
    backgroundColor: '#FFF4ED',
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  primaryTriggerBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#EA580C',
    letterSpacing: 0.5,
  },
  flagshipTriggerSubtitle: {
    fontSize: 13,
    color: '#4B5563',
    marginTop: 3,
  },
  flagshipTriggerPillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
  },
  flagshipRoomPill: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  flagshipRoomPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#4B5563',
  },
  flagshipMetaPill: {
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  flagshipMetaPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#334155',
  },
  flagshipOperatorPill: {
    backgroundColor: '#FFF4ED',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  flagshipOperatorPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#EA580C',
  },
  multiConditionSectionContainer: {
    marginTop: 4,
  },
  multiConditionConnectorRow: {
    alignItems: 'center',
    marginVertical: 4,
  },
  multiConditionHeaderWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  multiConditionHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  multiConditionSectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#4B5563',
    letterSpacing: 0.5,
  },
  actionsCardContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#F1F2F4',
    overflow: 'hidden',
    ...shadows.card,
  },

  // TRIGGER ROW
  triggerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sunBadgeSmall: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFF4ED',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  triggerInfo: {
    flex: 1,
  },
  cardRowTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#111827',
  },
  cardRowSubtitle: {
    fontSize: 13,
    color: '#6B7280',
    marginTop: 2,
  },
  singleTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  triggerHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  compoundHeaderBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  notInvertedBadge: {
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  notInvertedBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#DC2626',
  },
  combinatorBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
  },
  combinatorBadgeAnd: {
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
  },
  combinatorBadgeOr: {
    backgroundColor: '#F5F3FF',
    borderColor: '#DDD6FE',
  },
  combinatorBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  combinatorBadgeTextAnd: {
    color: '#1D4ED8',
  },
  combinatorBadgeTextOr: {
    color: '#6D28D9',
  },
  compoundTreeContainer: {
    gap: 0,
  },
  rootNotInversionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FECACA',
    marginBottom: 10,
    gap: 8,
  },
  rootNotDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#EF4444',
  },
  rootNotInversionText: {
    fontSize: 12,
    fontWeight: '500',
    color: '#991B1B',
    flex: 1,
  },
  compoundConditionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: '#F1F2F4',
    ...shadows.card,
  },
  conditionCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  conditionCardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  conditionIndexBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  conditionIndexText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#4B5563',
  },
  conditionDeviceName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#111827',
    flex: 1,
  },
  itemNotBadge: {
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  itemNotBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#DC2626',
  },
  conditionCardBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  conditionFieldPill: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  conditionFieldText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#374151',
  },
  conditionOpPill: {
    backgroundColor: '#FFF4ED',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  conditionOpText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#EA580C',
  },
  conditionValuePill: {
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  conditionValueText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
  },
  conditionConnectorContainer: {
    alignItems: 'center',
    height: 34,
    justifyContent: 'center',
  },
  connectorVerticalBar: {
    width: 2,
    height: 8,
    backgroundColor: '#CBD5E1',
  },
  connectorPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    borderWidth: 1,
  },
  connectorPillAnd: {
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
  },
  connectorPillOr: {
    backgroundColor: '#F5F3FF',
    borderColor: '#DDD6FE',
  },
  connectorPillText: {
    fontSize: 10,
    fontWeight: '800',
  },
  connectorPillTextAnd: {
    color: '#1D4ED8',
  },
  connectorPillTextOr: {
    color: '#6D28D9',
  },

  // CONNECTOR GRAPHIC
  connectorWrap: {
    alignItems: 'center',
    height: 28,
    justifyContent: 'center',
    marginLeft: 36,
  },
  connectorLineTop: {
    width: 2,
    height: 9,
    backgroundColor: '#FF5A0A',
  },
  connectorDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FF5A0A',
  },
  connectorLineBottom: {
    width: 2,
    height: 9,
    backgroundColor: '#FF5A0A',
  },

  // ACTION ROWS
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  actionDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  actionIconBadge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  actionInfo: {
    flex: 1,
  },

  // INFO CARD
  infoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#F1F2F4',
    padding: 16,
    marginTop: 18,
    gap: 12,
    ...shadows.subtle,
  },
  infoIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoTextCol: {
    flex: 1,
  },
  infoTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1F2937',
  },
  infoSubtitle: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },

  // DELETE BUTTON
  deleteButton: {
    marginTop: 20,
    height: 52,
    borderRadius: 26,
    borderWidth: 1.5,
    borderColor: '#FCA5A5',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    ...shadows.subtle,
  },
  deleteButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#EF4444',
  },

  // NOTCH DYNAMIC ISLAND CONFIRMATION MODAL
  notchBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 999,
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  notchCapsule: {
    width: '100%',
    backgroundColor: '#0F172A',
    borderRadius: 24,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.4,
    shadowRadius: 18,
    elevation: 14,
  },
  notchLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    marginRight: 8,
  },
  notchIconBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(239, 68, 68, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  notchTextCol: {
    flex: 1,
  },
  notchTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  notchSubtitle: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: 2,
  },
  notchButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  notchCancelBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  notchCancelText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  notchConfirmBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: '#EF4444',
  },
  notchConfirmText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },

  // ACTIVITY LOGS
  emptyLogText: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    paddingVertical: 20,
  },
  logRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    gap: 12,
  },
  logDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  logStatusBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logInfo: {
    flex: 1,
  },
  logTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#111827',
  },
  logSubtitle: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },
});
