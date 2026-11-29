import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  ArrowUpRight,
  Brain,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Lightbulb,
  Loader2,
  MessageCircle,
  RefreshCw,
  Send,
  Sparkles,
  WifiOff,
  Zap,
} from "lucide-react-native";
import { useNavigation, useFocusEffect } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import {
  assistantService,
  AssistantConversationState,
  AssistantPresentation,
  getRememberedAssistantConversation,
  workflowStepLines,
} from "../../services/assistant-service";
import { useOwnerProperties } from "../../hooks/useProperties";
import { useOwnerRecommendations } from "../../hooks/useRecommendations";
import { useOwnerRealtimeStatus } from "../../realtime/owner-realtime";
import { resolveEffectivePropertyId, useAppStore } from "../../state/app-store";
import { useAuthStore } from "../../auth/auth-store";
import {
  CasaButton,
  CasaCard,
  CasaEmptyState,
  CasaErrorState,
  CasaHeader,
  CasaScreen,
  CasaSkeleton,
  colors,
  radii,
  shadows,
  spacing,
  typography,
} from "../../design-system";
import { RootStackParamList } from "../../navigation/types";

type Tab = "NOW" | "SUGGESTIONS" | "ASK";
type Message = {
  id: string;
  role: "owner" | "assistant";
  text: string;
  presentation?: AssistantPresentation;
};
const QUICK_PROMPTS = [
  { label: "What's on?", value: "What's happening now?" },
  { label: "My schedules", value: "What schedules are active?" },
  { label: "Suggestions", value: "Show my suggestions" },
  { label: "Prepare bedroom", value: "Prepare my bedroom" },
];
const isArabicScript = (value: string) => /[\u0600-\u06ff]/.test(value);
const displayValue = (value: unknown, fallback = "Not reported"): string =>
  typeof value === "string" && value.trim() ? value : fallback;
function schedulesFrom(
  item?: AssistantPresentation,
): Record<string, unknown>[] {
  const data = item?.metadata?.data;
  return Array.isArray(data)
    ? data.filter((value): value is Record<string, unknown> =>
        Boolean(value && typeof value === "object"),
      )
    : [];
}
function proposalFrom(
  item: AssistantPresentation,
): Record<string, unknown> | undefined {
  for (const key of [
    "deviceProposal",
    "scheduleProposal",
    "scheduleUpdate",
    "sceneProposal",
    "sceneRun",
    "automationProposal",
    "workflow",
  ]) {
    const value = item.metadata?.[key];
    if (value && typeof value === "object")
      return value as Record<string, unknown>;
  }
  return undefined;
}
export const AssistantScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const user = useAuthStore((state) => state.user);
  const canUseIntelligence =
    user?.role === "OWNER" || user?.role === "VIP_OWNER";
  const selectedPropertyId = useAppStore((state) => state.selectedPropertyId);
  const properties = useOwnerProperties();
  const propertyId = resolveEffectivePropertyId(
    selectedPropertyId,
    properties.data,
  );
  const property = properties.data?.find((item) => item.id === propertyId);
  const recommendations = useOwnerRecommendations(
    canUseIntelligence ? propertyId : null,
  );
  const realtimeStatus = useOwnerRealtimeStatus();
  const [tab, setTab] = useState<Tab>("ASK");
  const [prompt, setPrompt] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [, setState] = useState<AssistantConversationState | null>(null);
  const [sending, setSending] = useState(false);
  const [assistantUnavailable, setAssistantUnavailable] = useState(false);
  const [mutationId, setMutationId] = useState<string | null>(null);
  const [mutationBusy, setMutationBusy] = useState(false);
  const chatScrollRef = useRef<ScrollView>(null);
  const refreshRecommendations = recommendations.refetch;
  const refresh = useCallback(() => {
    if (propertyId) void refreshRecommendations();
  }, [propertyId, refreshRecommendations]);
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  // Property changes must discard the prior conversation and any mutation binding.
  // The remembered identifier is only a server-state lookup hint; no message or
  // confirmation data is persisted in the client.
  useEffect(() => {
    let active = true;
    // Context reset is required when the selected authorized property changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setConversationId(null);
    setState(null);
    setMessages([]);
    setMutationId(null);
    setAssistantUnavailable(false);
    const remembered = propertyId
      ? getRememberedAssistantConversation(propertyId)
      : undefined;
    if (propertyId && remembered) {
      void assistantService
        .getState(propertyId, remembered)
        .then((next) => {
          if (!active || next.propertyId !== String(propertyId)) return;
          setConversationId(next.conversationId);
          setState(next);
          setMessages(
            next.presentations.map((presentation, index) => ({
              id: presentation.id || `restored-${index}`,
              role: "assistant" as const,
              text: presentation.message ?? "",
              presentation,
            })),
          );
        })
        .catch(() => {
          /* stale/expired server state is handled on the next turn */
        });
    }
    return () => {
      active = false;
    };
  }, [propertyId]);

  const createConversationIfNeeded = useCallback(async (): Promise<string> => {
    if (!propertyId) throw new Error("Choose an authorized property first.");
    if (conversationId) return conversationId;
    const created = await assistantService.createConversation(propertyId);
    setConversationId(created.conversationId);
    setState(created);
    return created.conversationId;
  }, [conversationId, propertyId]);

  const send = useCallback(
    async (input: string) => {
      const value = input.trim();
      if (!value || !propertyId || sending) return;
      setMessages((current) => [
        ...current,
        { id: `${Date.now()}-owner`, role: "owner", text: value },
      ]);
      setPrompt("");
      setSending(true);
      setAssistantUnavailable(false);
      try {
        const id = await createConversationIfNeeded();
        const result = await assistantService.sendTurn(propertyId, id, value);
        setState(result.state);
        if (result.response)
          setMessages((current) => [
            ...current,
            {
              id: result.response!.id,
              role: "assistant",
              text: result.response!.message ?? "",
              presentation: result.response,
            },
          ]);
      } catch {
        setAssistantUnavailable(true);
        setMessages((current) => [
          ...current,
          {
            id: `${Date.now()}-error`,
            role: "assistant",
            text: "The assistant is temporarily unavailable. Your home controls remain available.",
          },
        ]);
      } finally {
        setSending(false);
      }
    },
    [createConversationIfNeeded, propertyId, sending],
  );

  const mutateProposal = useCallback(
    async (proposalId: string, action: "confirm" | "cancel") => {
      if (!propertyId || !conversationId || mutationBusy) return;
      setMutationBusy(true);
      setMutationId(proposalId);
      try {
        const result =
          action === "confirm"
            ? await assistantService.confirmProposal(
                propertyId,
                conversationId,
                proposalId,
              )
            : await assistantService.cancelProposal(
                propertyId,
                conversationId,
                proposalId,
              );
        if (result.state) setState(result.state);
        if (result.presentation)
          setMessages((current) => [
            ...current,
            {
              id: result.presentation!.id,
              role: "assistant",
              text: result.presentation!.message ?? "",
              presentation: result.presentation,
            },
          ]);
      } catch {
        setAssistantUnavailable(true);
      } finally {
        setMutationBusy(false);
        setMutationId(null);
      }
    },
    [conversationId, mutationBusy, propertyId],
  );

  const suggestions = (recommendations.data ?? []).filter(
    (item) => item.status === "GENERATED" || item.status === "PRESENTED",
  );
  const latestSchedulePresentation = [...messages]
    .reverse()
    .find(
      (message) => message.presentation?.metadata?.tool === "list_schedules",
    )?.presentation;
  useEffect(() => {
    chatScrollRef.current?.scrollToEnd({ animated: true });
  }, [messages.length, sending]);
  const isLoading =
    properties.isPending || (propertyId != null && recommendations.isPending);
  const assistantStatus = assistantUnavailable
    ? "Unavailable"
    : realtimeStatus === "CONNECTED"
      ? "Live"
      : "Ready";
  if (!canUseIntelligence)
    return (
      <CasaScreen
        scrollable
        floatingNavigation="visible"
        contentContainerStyle={styles.screen}
      >
        <CasaHeader
          variant="detail"
          onBack={() => navigation.goBack()}
          title="Intelligence"
          subtitle="OWNER ACCESS ONLY"
        />
        <CasaEmptyState
          title="Intelligence is unavailable"
          description="This experience is available to authorized Owners only."
        />
      </CasaScreen>
    );

  return (
    <CasaScreen
      scrollable
      floatingNavigation="visible"
      contentContainerStyle={styles.screen}
    >
      <CasaHeader
        variant="detail"
        onBack={() => navigation.goBack()}
        title="Intelligence"
        subtitle="YOUR HOME, UNDERSTOOD"
        rightAction={
          <Pressable
            onPress={refresh}
            accessibilityRole="button"
            accessibilityLabel="Refresh intelligence"
          >
            <RefreshCw size={19} color={colors.textPrimary} />
          </Pressable>
        }
      />
      <View style={styles.hero}>
        <View style={styles.heroIcon}>
          <Brain size={24} color={colors.primary} />
        </View>
        <View style={styles.heroCopy}>
          <Text style={styles.heroEyebrow}>CASAHOST INTELLIGENCE</Text>
          <Text style={styles.heroTitle}>Your home, understood.</Text>
          <Text style={styles.heroBody}>
            Ask, understand and act safely through your authorized property.
          </Text>
        </View>
      </View>
      <CasaCard padding="relaxed" elevation="subtle">
        <View style={styles.sectionHeader}>
          <View>
            <Text style={styles.eyebrow}>HOME PULSE</Text>
            <Text style={styles.sectionTitle}>
              {property?.name ?? "Selected home"}
            </Text>
          </View>
          <View style={styles.status}>
            <View
              style={[
                styles.statusDot,
                assistantStatus === "Unavailable"
                  ? styles.statusOffline
                  : styles.statusOnline,
              ]}
            />
            <Text style={styles.statusText}>{assistantStatus}</Text>
          </View>
        </View>
        {isLoading ? (
          <View style={styles.skeletonStack}>
            <CasaSkeleton height={18} />
            <CasaSkeleton height={18} width="65%" />
          </View>
        ) : properties.isError ? (
          <CasaErrorState
            title="Home summary unavailable"
            message="Your home controls remain available. Try again when ready."
            onRetry={() => void properties.refetch()}
          />
        ) : !propertyId ? (
          <CasaEmptyState
            title="Choose an authorized property"
            description="Intelligence is available after a home is selected."
          />
        ) : (
          <View style={styles.pulseRow}>
            <View style={styles.pulseMetric}>
              <Text style={styles.metricValue}>{suggestions.length}</Text>
              <Text style={styles.metricLabel}>suggestions</Text>
            </View>
            <View style={styles.pulseMetric}>
              <Text style={styles.metricValue}>
                {assistantStatus === "Unavailable" ? "—" : "Ready"}
              </Text>
              <Text style={styles.metricLabel}>assistant</Text>
            </View>
          </View>
        )}
      </CasaCard>
      <View style={styles.segmented} accessibilityRole="tablist">
        {(["NOW", "SUGGESTIONS", "ASK"] as Tab[]).map((value) => (
          <Pressable
            key={value}
            onPress={() => setTab(value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === value }}
            style={[styles.segment, tab === value && styles.segmentActive]}
          >
            <Text
              style={[
                styles.segmentText,
                tab === value && styles.segmentTextActive,
              ]}
            >
              {value === "ASK" ? "ASK CASAHOST" : value}
            </Text>
          </Pressable>
        ))}
      </View>
      {tab === "NOW" && (
        <View style={styles.nowCard}>
          <View style={styles.nowMark}>
            <Zap size={18} color={colors.primary} />
          </View>
          <Text style={styles.nowTitle}>
            Nothing needs your attention right now.
          </Text>
          <Text style={styles.nowBody}>
            CasaHost will surface a meaningful, property-grounded insight when
            one is available.
          </Text>
          <Pressable
            onPress={() => setTab("ASK")}
            accessibilityRole="button"
            style={styles.link}
          >
            <Text style={styles.linkText}>Ask CasaHost</Text>
            <ArrowUpRight size={16} color={colors.primary} />
          </Pressable>
        </View>
      )}
      {tab === "SUGGESTIONS" && (
        <View>
          <View style={styles.sectionHeader}>
            <View>
              <Text style={styles.eyebrow}>SUGGESTIONS</Text>
              <Text style={styles.sectionTitle}>
                Small patterns, made useful.
              </Text>
            </View>
            <Pressable
              onPress={() => navigation.navigate("Recommendations")}
              accessibilityRole="button"
              accessibilityLabel="View suggestions"
            >
              <ChevronRight size={20} color={colors.primary} />
            </Pressable>
          </View>
          {suggestions.length === 0 ? (
            <CasaEmptyState
              title="No suggestions yet"
              description="CasaHost is still learning the routines of this property. Suggestions will appear after enough consistent Owner activity."
              icon={<Lightbulb size={26} color={colors.textSecondary} />}
            />
          ) : (
            <CasaCard padding="relaxed">
              <View style={styles.suggestionRow}>
                <View style={styles.suggestionIcon}>
                  <Lightbulb size={18} color={colors.primary} />
                </View>
                <View style={styles.suggestionCopy}>
                  <Text style={styles.suggestionTitle}>
                    {suggestions.length} smart{" "}
                    {suggestions.length === 1 ? "suggestion" : "suggestions"}
                  </Text>
                  <Text style={styles.suggestionBody}>
                    Review suggestions to take an explicit, confirmed action.
                  </Text>
                </View>
              </View>
            </CasaCard>
          )}
        </View>
      )}
      {tab === "ASK" && (
        <View style={styles.chatCard}>
          <View style={styles.chatHeader}>
            <View style={styles.chatBrand}>
              <View style={styles.chatIcon}>
                <MessageCircle size={17} color={colors.primary} />
              </View>
              <Text style={styles.chatTitle}>CasaHost Intelligence</Text>
            </View>
            <View style={styles.safePill}>
              <CheckCircle2 size={14} color={colors.success} />
              <Text style={styles.safeText}>Spring verified</Text>
            </View>
          </View>
          <ScrollView
            ref={chatScrollRef}
            style={styles.chatBodyScroll}
            contentContainerStyle={styles.chatBody}
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            accessibilityLiveRegion="polite"
          >
            {messages.length === 0 && (
              <View style={styles.chatEmpty}>
                <Sparkles size={25} color={colors.primary} />
                <Text style={styles.chatEmptyTitle}>
                  Ask anything about {property?.name ?? "your home"}.
                </Text>
                <Text style={styles.chatEmptyBody}>
                  Try a home question or choose a quick prompt below.
                </Text>
              </View>
            )}
            {messages.map((item) =>
              item.role === "owner" ? (
                <View key={item.id} style={styles.ownerRow}>
                  <Text style={styles.ownerBubble}>{item.text}</Text>
                </View>
              ) : (
                <View key={item.id} style={styles.assistantRow}>
                  <View style={styles.assistantAvatar}>
                    <Sparkles size={13} color={colors.primary} />
                  </View>
                  <View style={styles.assistantColumn}>
                      <Text
                        style={[
                          styles.assistantBubble,
                          item.presentation?.type === "SAFE_ERROR" && styles.errorPresentation,
                        ]}
                      >
                        {item.text || "CasaHost returned an empty safe response."}
                      </Text>
                    {item.presentation ? (
                      <PresentationCard
                        presentation={item.presentation}
                        mutationId={mutationId}
                        mutationBusy={mutationBusy}
                        onMutate={mutateProposal}
                        onChoice={(value) => void send(value)}
                      />
                    ) : null}
                  </View>
                </View>
              ),
            )}
            {sending && (
              <View style={styles.checking}>
                <Loader2 size={14} color={colors.textSecondary} />
                <Text style={styles.checkingText}>Checking your property…</Text>
              </View>
            )}
            {assistantUnavailable && (
              <View style={styles.unavailable}>
                <WifiOff size={15} color={colors.dangerText} />
                <Text style={styles.unavailableText}>
                  The assistant is temporarily unavailable. Your home controls
                  remain available.
                </Text>
              </View>
            )}
          </ScrollView>
          <View style={styles.quickPrompts}>
            {QUICK_PROMPTS.map((quick) => (
              <Pressable
                key={quick.label}
                onPress={() => void send(quick.value)}
                disabled={!propertyId || sending}
                style={styles.quickPrompt}
              >
                <Text style={styles.quickPromptText}>{quick.label}</Text>
              </Pressable>
            ))}
          </View>
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
          >
            <View style={styles.composer}>
              <TextInput
                value={prompt}
                onChangeText={setPrompt}
                placeholder="Ask about your home…"
                placeholderTextColor={colors.textMuted}
                multiline
                maxLength={1000}
                editable={Boolean(propertyId) && !sending}
                style={[
                  styles.input,
                  isArabicScript(prompt) && styles.inputRtl,
                ]}
                accessibilityLabel="Ask CASAHOST a question"
              />
              <Pressable
                onPress={() => void send(prompt)}
                disabled={!prompt.trim() || !propertyId || sending}
                accessibilityRole="button"
                accessibilityLabel="Send Assistant message"
                style={[
                  styles.sendButton,
                  (!prompt.trim() || !propertyId || sending) &&
                    styles.sendDisabled,
                ]}
              >
                {sending ? (
                  <ActivityIndicator size="small" color={colors.textInverse} />
                ) : (
                  <Send size={17} color={colors.textInverse} />
                )}
              </Pressable>
            </View>
          </KeyboardAvoidingView>
          <Text style={styles.disclaimer}>
            Sensitive or persistent actions ask for confirmation; harmless
            authorized actions may complete directly.
          </Text>
        </View>
      )}
      {latestSchedulePresentation ? (
        <ScheduleEvidence presentation={latestSchedulePresentation} />
      ) : null}
    </CasaScreen>
  );
};

function PresentationCard({
  presentation,
  mutationId,
  mutationBusy,
  onMutate,
  onChoice,
}: {
  presentation: AssistantPresentation;
  mutationId: string | null;
  mutationBusy: boolean;
  onMutate: (id: string, action: "confirm" | "cancel") => void;
  onChoice: (value: string) => void;
}) {
  const proposal = proposalFrom(presentation);
  const proposalId =
    typeof proposal?.proposalId === "string" ? proposal.proposalId : undefined;
  const pending =
    proposal?.confirmationState === "PENDING_CONFIRMATION" ||
    (presentation.type.endsWith("PROPOSAL") && !proposal?.confirmationState);
  if (presentation.type === "CLARIFICATION" && presentation.options?.length)
    return (
      <View style={styles.presentation}>
        {presentation.options.map((option) => (
          <Pressable key={option.id} onPress={() => onChoice(option.label)} style={styles.quickPrompt}>
            <Text style={styles.quickPromptText}>{option.label}</Text>
            {option.detail ? <Text style={styles.presentationText}>{option.detail}</Text> : null}
          </Pressable>
        ))}
      </View>
    );
  if (
    [
      "DEVICE_ACTION_PROPOSAL",
      "SCHEDULE_PROPOSAL",
      "SCHEDULE_UPDATE_PROPOSAL",
      "SCENE_RUN_PROPOSAL",
      "AUTOMATION_PROPOSAL",
      "WORKFLOW_PREVIEW",
    ].includes(presentation.type) &&
    proposal
  )
    return (
      <View style={styles.proposalCard}>
        <Text style={styles.cardKicker}>
          {presentation.type === "WORKFLOW_PREVIEW"
            ? "CASAHOST WORKFLOW"
            : presentation.type === "SCHEDULE_PROPOSAL"
              ? "SCHEDULE PROPOSAL"
              : presentation.type === "SCHEDULE_UPDATE_PROPOSAL"
                ? "SCHEDULE UPDATE"
                : presentation.type === "SCENE_RUN_PROPOSAL"
                  ? "SCENE RUN"
                : presentation.type === "AUTOMATION_PROPOSAL"
                  ? "AUTOMATION CHANGE"
              : "ACTION PROPOSAL"}
        </Text>
        <Text style={styles.proposalTitle}>
          {displayValue(
            proposal.deviceName ?? proposal.sceneName ?? proposal.scheduleReference ?? proposal.name ?? proposal.automationReference ?? proposal.title,
            "Property action",
          )}
        </Text>
        <Text style={styles.proposalDetail}>
          {displayValue(
            proposal.action ?? proposal.recurrence ?? proposal.localTime ?? proposal.risk,
            "Confirmation required",
          )}
        </Text>
        {presentation.type === "WORKFLOW_PREVIEW"
          ? workflowStepLines(proposal).map((line) => (
              <Text key={line} style={styles.proposalDetail}>{line}</Text>
            ))
          : null}
        {proposalId && pending ? (
          <View style={styles.actionButtons}>
            <CasaButton
              label="Cancel"
              variant="outline"
              size="sm"
              onPress={() => onMutate(proposalId, "cancel")}
              disabled={mutationBusy}
            />
            <CasaButton
              label={
                presentation.type === "SCHEDULE_PROPOSAL"
                  ? "Create schedule"
                  : "Confirm"
              }
              size="sm"
              onPress={() => onMutate(proposalId, "confirm")}
              loading={mutationBusy && mutationId === proposalId}
            />
          </View>
        ) : null}
      </View>
    );
  if ((presentation.type === "WORKFLOW_RESULT" || presentation.type === "WORKFLOW_PROGRESS")
      && presentation.workflow)
    return (
      <View style={styles.presentation}>
        <Text style={styles.cardKicker}>WORKFLOW RESULT</Text>
        <Text style={styles.proposalTitle}>{displayValue(presentation.workflow.title, "CASAHOST workflow")}</Text>
        <Text style={styles.presentationText}>{displayValue(presentation.workflow.status, "Pending")}</Text>
        {workflowStepLines(presentation.workflow).map((line) => (
          <Text key={line} style={styles.presentationText}>{line}</Text>
        ))}
      </View>
    );
  if (presentation.type === "DEVICE_ACTION_RESULT" && presentation.deviceResult)
    return (
      <View style={styles.presentation}>
        <Text style={styles.cardKicker}>ACTION RESULT</Text>
        <Text style={styles.proposalTitle}>
          {displayValue(presentation.deviceResult.deviceName, "Device action")}
        </Text>
        <Text style={styles.presentationText}>
          {displayValue(presentation.deviceResult.status, "Completed")}
        </Text>
      </View>
    );
  if (presentation.type === "DEVICE_ACTION_PENDING" && presentation.deviceResult)
    return (
      <View style={styles.presentation} accessibilityLiveRegion="polite">
        <Text style={styles.cardKicker}>DEVICE COMMAND</Text>
        <Text style={styles.proposalTitle}>
          {displayValue(presentation.deviceResult.deviceName, "Device action")}
        </Text>
        <Text style={styles.presentationText}>
          {displayValue(presentation.message, "The command was sent and is waiting for device confirmation.")}
        </Text>
      </View>
    );
  if (presentation.type === "SCHEDULE_CREATED" && presentation.scheduleCreated)
    return (
      <View style={styles.presentation}>
        <Text style={styles.cardKicker}>SCHEDULE CREATED</Text>
        <Text style={styles.proposalTitle}>
          {displayValue(presentation.scheduleCreated.scheduleName, "Schedule")}
        </Text>
        <Text style={styles.presentationText}>
          {[presentation.scheduleCreated.recurrence, presentation.scheduleCreated.localTime]
            .filter((part) => typeof part === "string" && part.length > 0)
            .join(" · ")}
        </Text>
      </View>
    );
  if (presentation.type === "SCENE_CREATED" && presentation.sceneCreated)
    return (
      <View style={styles.presentation}>
        <Text style={styles.cardKicker}>SCENE CREATED</Text>
        <Text style={styles.proposalTitle}>
          {displayValue(presentation.sceneCreated.sceneName, "Scene")}
        </Text>
        <Text style={styles.presentationText}>
          {`${displayValue(presentation.sceneCreated.actionCount, "0")} actions · not executed`}
        </Text>
      </View>
    );
  if ((presentation.type === "SCENE_RUN_RESULT" || presentation.type === "SCHEDULE_UPDATED")
      && (presentation.sceneRunResult || presentation.scheduleUpdateResult)) {
    const result = presentation.sceneRunResult ?? presentation.scheduleUpdateResult ?? {};
    return <View style={styles.presentation}>
      <Text style={styles.cardKicker}>{presentation.type === "SCENE_RUN_RESULT" ? "SCENE EXECUTION" : "SCHEDULE UPDATE"}</Text>
      <Text style={styles.presentationText}>{presentation.message}</Text>
      <Text style={styles.presentationText}>{displayValue(result.status)}</Text>
    </View>;
  }
  if (presentation.type === "AUTOMATION_RESULT" && presentation.automationResult)
    return <View style={styles.presentation}>
      <Text style={styles.cardKicker}>AUTOMATION RESULT</Text>
      <Text style={styles.presentationText}>{presentation.message}</Text>
      <Text style={styles.presentationText}>{displayValue(presentation.automationResult.status)}</Text>
    </View>;
  if (presentation.type === "TEXT" && typeof presentation.metadata?.tool === "string") {
    const data = presentation.metadata.data;
    const rows = Array.isArray(data) ? data : data && typeof data === "object" ? [data] : [];
    return <View style={styles.presentation}>
      <Text style={styles.cardKicker}>{presentation.metadata.tool.replaceAll("_", " ").toUpperCase()}</Text>
      <Text style={styles.presentationText}>{presentation.message}</Text>
      {rows.slice(0, 20).map((raw, index) => {
        const row = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
        return <Text key={`${index}-${displayValue(row.reference)}`} style={styles.presentationText}>
          {`${index + 1}. ${displayValue(row.name ?? row.displayName ?? row.status ?? row.reference, "Item")}`}
          {row.localTime || row.nextRunAt || row.triggerType || row.sourceField ? ` · ${displayValue(row.localTime ?? row.nextRunAt ?? row.triggerType ?? row.sourceField)}` : ""}
          {Array.isArray(row.actions) ? row.actions.slice(0, 20).map((rawAction) => {
            const action = rawAction && typeof rawAction === "object" ? rawAction as Record<string, unknown> : {};
            return `\n${displayValue(action.operation)} · ${displayValue(action.device)} · ${displayValue(action.room)}${action.enabled === false ? " · Disabled" : ""}`;
          }).join("") : ""}
        </Text>;
      })}
    </View>;
  }
  if ((presentation.type === "RECOMMENDATION" || presentation.type === "RECOMMENDATION_EXPLANATION")
      && (presentation.recommendations?.length || presentation.recommendation))
    return (
      <View style={styles.presentation}>
        <Text style={styles.cardKicker}>SUGGESTION</Text>
        {(presentation.recommendations ?? []).map((item, index) => (
          <Text key={`${displayValue(item.recommendationId, "suggestion")}-${index}`} style={styles.presentationText}>
            {`${index + 1}. ${displayValue(item.title, "Suggestion")}${typeof item.summary === "string" ? ` — ${item.summary}` : ""}`}
          </Text>
        ))}
        {presentation.recommendation ? (
          <Text style={styles.presentationText}>
            {displayValue(presentation.recommendation.title, "Suggestion")}
            {typeof presentation.recommendation.summary === "string" ? ` — ${presentation.recommendation.summary}` : ""}
          </Text>
        ) : null}
      </View>
    );
  if ((presentation.type === "NOW_INSIGHT" || presentation.type === "NOW_EXPLANATION") && presentation.now)
    return (
      <View style={styles.presentation}>
        <Text style={styles.cardKicker}>HOME INSIGHT</Text>
        <Text style={styles.proposalTitle}>{displayValue(presentation.now.title, "Current insight")}</Text>
      </View>
    );
  // The message is already rendered in the transcript bubble above. Unknown
  // or text-only future blocks keep their original type and are represented
  // there as plain text instead of being relabeled as an unsupported action.
  return null;
}

function ScheduleEvidence({
  presentation,
}: {
  presentation: AssistantPresentation;
}) {
  const schedules = schedulesFrom(presentation);
  return (
    <View style={styles.scheduleEvidence}>
      <View style={styles.scheduleHeader}>
        <Clock3 size={17} color={colors.primary} />
        <Text style={styles.scheduleTitle}>Your schedules</Text>
      </View>
      {schedules.length === 0 ? (
        <Text style={styles.scheduleEmpty}>No schedules yet.</Text>
      ) : (
        schedules.map((schedule, index) => (
          <View
            key={`${displayValue(schedule.name)}-${index}`}
            style={styles.scheduleRow}
          >
            <View style={styles.scheduleIcon}>
              <Clock3 size={14} color={colors.primary} />
            </View>
            <View style={styles.scheduleCopy}>
              <Text style={styles.scheduleName}>
                {displayValue(schedule.name)}
              </Text>
              <Text style={styles.scheduleDetail}>
                {displayValue(schedule.localTime)} ·{" "}
                {displayValue(schedule.recurrence)}
              </Text>
            </View>
            <Text style={styles.scheduleState}>
              {schedule.enabled === true ? "Enabled" : "Off"}
            </Text>
          </View>
        ))
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { paddingBottom: spacing.floatingNavClearance },
  hero: {
    flexDirection: "row",
    gap: spacing.base,
    backgroundColor: colors.navDarkBackground,
    borderRadius: radii.xl,
    padding: spacing.xl,
    marginBottom: spacing.sectionGap,
    ...shadows.subtle,
  },
  heroIcon: {
    width: 48,
    height: 48,
    borderRadius: 17,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  heroCopy: { flex: 1 },
  heroEyebrow: { ...typography.caption, color: "#FF9B73", letterSpacing: 1.5 },
  heroTitle: {
    ...typography.screenHeading,
    color: colors.textInverse,
    marginTop: 4,
  },
  heroBody: {
    ...typography.secondary,
    color: "rgba(255,255,255,.68)",
    marginTop: 7,
  },
  eyebrow: { ...typography.caption, color: colors.primary, letterSpacing: 1.2 },
  sectionTitle: {
    ...typography.sectionHeading,
    color: colors.textPrimary,
    marginTop: 4,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    marginBottom: spacing.md,
    marginTop: spacing.base,
  },
  status: { flexDirection: "row", alignItems: "center", gap: 6 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusOnline: { backgroundColor: colors.success },
  statusOffline: { backgroundColor: colors.textMuted },
  statusText: { ...typography.caption, color: colors.textSecondary },
  skeletonStack: { gap: spacing.sm, marginTop: spacing.base },
  pulseRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.base },
  pulseMetric: {
    flex: 1,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.md,
    padding: spacing.base,
  },
  metricValue: { ...typography.cardHeading, color: colors.textPrimary },
  metricLabel: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 3,
  },
  segmented: {
    flexDirection: "row",
    gap: 4,
    padding: 4,
    marginTop: spacing.sectionGap,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.lg,
  },
  segment: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 10,
    borderRadius: radii.md,
  },
  segmentActive: { backgroundColor: colors.surface, ...shadows.subtle },
  segmentText: {
    ...typography.caption,
    color: colors.textSecondary,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  segmentTextActive: { color: colors.primary },
  nowCard: {
    marginTop: spacing.base,
    padding: spacing.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    ...shadows.card,
  },
  nowMark: {
    width: 38,
    height: 38,
    borderRadius: 14,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  nowTitle: {
    ...typography.sectionHeading,
    color: colors.textPrimary,
    marginTop: spacing.base,
  },
  nowBody: {
    ...typography.secondary,
    color: colors.textSecondary,
    marginTop: spacing.sm,
    lineHeight: 21,
  },
  link: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: spacing.base,
  },
  linkText: { ...typography.button, color: colors.primary },
  suggestionRow: { flexDirection: "row", gap: spacing.md },
  suggestionIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  suggestionCopy: { flex: 1 },
  suggestionTitle: { ...typography.cardHeading, color: colors.textPrimary },
  suggestionBody: {
    ...typography.secondary,
    color: colors.textSecondary,
    marginTop: 4,
  },
  chatCard: {
    marginTop: spacing.base,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    padding: spacing.base,
    ...shadows.card,
  },
  chatHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.md,
  },
  chatBrand: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  chatIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  chatTitle: { ...typography.cardHeading, color: colors.textPrimary },
  safePill: { flexDirection: "row", alignItems: "center", gap: 4 },
  safeText: { ...typography.caption, color: colors.successText },
  chatBody: {
    minHeight: 178,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 17,
    padding: spacing.md,
  },
  chatBodyScroll: {
    maxHeight: 360,
  },
  chatEmpty: {
    minHeight: 145,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.xl,
  },
  chatEmptyTitle: {
    ...typography.bodyMedium,
    color: colors.textPrimary,
    marginTop: spacing.sm,
    textAlign: "center",
  },
  chatEmptyBody: {
    ...typography.secondary,
    color: colors.textSecondary,
    textAlign: "center",
    marginTop: 4,
  },
  ownerRow: { alignItems: "flex-end", marginBottom: spacing.sm },
  assistantRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  assistantColumn: { flex: 1, gap: spacing.sm },
  assistantAvatar: {
    width: 26,
    height: 26,
    borderRadius: 10,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  ownerBubble: {
    ...typography.body,
    maxWidth: "86%",
    borderRadius: 16,
    paddingHorizontal: 13,
    paddingVertical: 9,
    overflow: "hidden",
    backgroundColor: colors.navDarkBackground,
    color: colors.textInverse,
  },
  assistantBubble: {
    ...typography.body,
    borderRadius: 16,
    paddingHorizontal: 13,
    paddingVertical: 9,
    backgroundColor: colors.surface,
    color: colors.textPrimary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  checking: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: spacing.sm,
  },
  checkingText: { ...typography.caption, color: colors.textSecondary },
  unavailable: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    backgroundColor: colors.dangerSoft,
    borderRadius: 12,
    padding: spacing.sm,
    marginTop: spacing.sm,
  },
  unavailableText: { ...typography.caption, color: colors.dangerText, flex: 1 },
  presentation: {
    padding: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  errorPresentation: {
    backgroundColor: colors.dangerSoft,
    borderColor: colors.dangerSoft,
  },
  presentationText: {
    ...typography.secondary,
    color: colors.textSecondary,
    lineHeight: 19,
  },
  proposalCard: {
    padding: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: "#FFD9C6",
  },
  cardKicker: {
    ...typography.caption,
    color: colors.primary,
    letterSpacing: 1.2,
    fontWeight: "700",
  },
  proposalTitle: {
    ...typography.cardHeading,
    color: colors.textPrimary,
    marginTop: 6,
  },
  proposalDetail: {
    ...typography.secondary,
    color: colors.textSecondary,
    marginTop: 3,
  },
  actionButtons: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  quickPrompts: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  quickPrompt: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.pill,
    paddingHorizontal: 11,
    paddingVertical: 7,
    backgroundColor: colors.surface,
  },
  quickPromptText: { ...typography.caption, color: colors.textSecondary },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: spacing.sm,
    marginTop: spacing.md,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    backgroundColor: "rgba(255,255,255,.9)",
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 100,
    paddingHorizontal: 12,
    paddingVertical: 11,
    color: colors.textPrimary,
    ...typography.body,
  },
  inputRtl: { textAlign: "right", writingDirection: "rtl" },
  sendButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary,
  },
  sendDisabled: { opacity: 0.4 },
  disclaimer: {
    ...typography.caption,
    color: colors.textMuted,
    marginTop: spacing.sm,
  },
  scheduleEvidence: {
    marginTop: spacing.base,
    padding: spacing.base,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...shadows.subtle,
  },
  scheduleHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  scheduleTitle: { ...typography.cardHeading, color: colors.textPrimary },
  scheduleEmpty: {
    ...typography.secondary,
    color: colors.textSecondary,
    marginTop: spacing.md,
  },
  scheduleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  scheduleIcon: {
    width: 32,
    height: 32,
    borderRadius: 11,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  scheduleCopy: { flex: 1 },
  scheduleName: { ...typography.bodyMedium, color: colors.textPrimary },
  scheduleDetail: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  scheduleState: { ...typography.caption, color: colors.successText },
});
