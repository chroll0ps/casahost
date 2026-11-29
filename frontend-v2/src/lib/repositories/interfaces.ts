import { User, House, Room, Device, Alert } from "@/types/domain";
import {
  SceneExecution,
  SceneExecutionHistoryPage,
  SceneExecutionHistoryParams,
} from "@/types/scene-execution";
import { CreateSceneRequest, SceneDetail, SceneSummary, UpdateSceneRequest } from "@/types/scene";
import { CreateScheduleRequest, Schedule, ScheduleRun, ScheduleRunHistoryPage, ScheduleRunHistoryParams, UpdateScheduleRequest } from "@/types/schedule";
import { CreateRuleRequest, Rule, RuleExecution, RuleExecutionHistoryPage, RuleExecutionHistoryParams, RuleFilters, UpdateRuleRequest } from "@/types/rule";
import { OwnerRecommendation, RecommendationScheduleRequest } from "@/types/recommendation";
import {
  AssistantConversationState,
  AssistantCreateConversationResponse,
  AssistantMutationResult,
  AssistantTurnRequest,
  AssistantTurnResponse,
} from "@/types/assistant";

export interface IUserRepository {
  getCurrentUser(): Promise<User>;
  getUserById(id: string): Promise<User>;
}

export interface IHouseRepository {
  getHousesByOwnerId(ownerId: string): Promise<House[]>;
  getHouseById(id: string): Promise<House>;
}

export interface IRoomRepository {
  getRooms(): Promise<Room[]>;
  getRoomsByPropertyId(propertyId: string): Promise<Room[]>;
  getRoomsByHouseId(houseId: string): Promise<Room[]>;
  getRoomById(id: string): Promise<Room>;
}

export interface IDeviceRepository {
  getDevicesByHouseId(houseId: string): Promise<Device[]>;
  getDevicesByRoomId(roomId: string): Promise<Device[]>;
  getDeviceById(id: string): Promise<Device>;
  executeCommand?(deviceId: string, command: string, parameters?: Record<string, unknown>): Promise<{ commandId: number; requestId: string; status: string; device?: Device }>;
  getCommandStatus(deviceId: string, requestId: string): Promise<{ commandId: number; requestId: string; status: string; failureCode?: string | null }>;
  updateDeviceStatus(id: string, status: Partial<Device>): Promise<Device>;
}

export interface IAlertRepository {
  getAlertsByHouseId(houseId: string): Promise<Alert[]>;
  markAlertAsRead(id: string): Promise<void>;
}

export interface ISceneExecutionRepository {
  list(params?: SceneExecutionHistoryParams): Promise<SceneExecutionHistoryPage>;
  get(id: string): Promise<SceneExecution>;
}

export interface IScheduleRepository {
  list(params?: { propertyId?: string; enabled?: boolean }): Promise<Schedule[]>;
  get(id: string): Promise<Schedule>;
  create(request: CreateScheduleRequest): Promise<Schedule>;
  update(id: string, request: UpdateScheduleRequest): Promise<Schedule>;
  archive(id: string): Promise<void>;
}

export interface IScheduleRunRepository {
  list(params?: ScheduleRunHistoryParams): Promise<ScheduleRunHistoryPage>;
  get(id: string): Promise<ScheduleRun>;
}

export interface IRuleRepository {
  list(params?: RuleFilters): Promise<Rule[]>;
  get(id: string): Promise<Rule>;
  create(request: CreateRuleRequest): Promise<Rule>;
  update(id: string, request: UpdateRuleRequest): Promise<Rule>;
  archive(id: string): Promise<void>;
}

export interface IRuleExecutionRepository {
  list(params?: RuleExecutionHistoryParams): Promise<RuleExecutionHistoryPage>;
  get(id: string): Promise<RuleExecution>;
}

export interface ISceneRepository {
  list(params?: { propertyId?: string; q?: string; active?: boolean }): Promise<SceneSummary[]>;
  get(id: string): Promise<SceneDetail>;
  create(request: CreateSceneRequest): Promise<SceneDetail>;
  update(id: string, request: UpdateSceneRequest): Promise<SceneDetail>;
  archive(id: string): Promise<void>;
  execute(id: string, idempotencyKey: string): Promise<SceneExecution>;
}

export interface IRecommendationRepository {
  list(propertyId: string): Promise<OwnerRecommendation[]>;
  get(propertyId: string, recommendationId: string): Promise<OwnerRecommendation>;
  presented(propertyId: string, recommendationId: string, presentationContextVersion?: string): Promise<void>;
  accept(propertyId: string, recommendationId: string, request: RecommendationScheduleRequest): Promise<OwnerRecommendation>;
  dismiss(propertyId: string, recommendationId: string): Promise<OwnerRecommendation>;
}

/** Owner-facing conversational boundary. Implementations may be backed by
 * Spring in production or a deterministic TEST_ONLY adapter in local runs.
 * Components never know which transport is active. */
export interface IAssistantRepository {
  createConversation(propertyId: string): Promise<AssistantCreateConversationResponse>;
  getState(propertyId: string, conversationId: string): Promise<AssistantConversationState>;
  sendTurn(propertyId: string, conversationId: string, request: AssistantTurnRequest): Promise<AssistantTurnResponse>;
  confirmProposal(propertyId: string, conversationId: string, proposalId: string): Promise<AssistantMutationResult>;
  cancelProposal(propertyId: string, conversationId: string, proposalId: string): Promise<AssistantMutationResult>;
}
