import { IHouseRepository, IUserRepository, IDeviceRepository, IRoomRepository, ISceneExecutionRepository, IScheduleRepository, IScheduleRunRepository, IRuleRepository, IRuleExecutionRepository, IRecommendationRepository, IAssistantRepository } from "./repositories/interfaces";
import { MockHouseRepository } from "@/mocks/repositories/MockHouseRepository";
import { MockUserRepository } from "@/mocks/repositories/MockUserRepository";
import { MockDeviceRepository } from "@/mocks/repositories/MockDeviceRepository";
import { MockRoomRepository } from "@/mocks/repositories/MockRoomRepository";
import { ApiHouseRepository } from "./repositories/api/ApiHouseRepository";
import { ApiRoomRepository } from "./repositories/api/ApiRoomRepository";
import { ApiDeviceRepository } from "./repositories/api/ApiDeviceRepository";
import { ApiUserRepository } from "./repositories/api/ApiUserRepository";
import { ApiSceneExecutionRepository } from "./repositories/api/ApiSceneExecutionRepository";
import { ISceneRepository } from "./repositories/interfaces";
import { ApiSceneRepository } from "./repositories/api/ApiSceneRepository";
import { ApiScheduleRepository } from "./repositories/api/ApiScheduleRepository";
import { ApiScheduleRunRepository } from "./repositories/api/ApiScheduleRunRepository";
import { ApiRuleRepository } from "./repositories/api/ApiRuleRepository";
import { ApiRuleExecutionRepository } from "./repositories/api/ApiRuleExecutionRepository";
import { ApiRecommendationRepository } from "./repositories/api/ApiRecommendationRepository";
import { ApiAssistantRepository } from "./repositories/api/ApiAssistantRepository";
import { MockAssistantRepository } from "@/mocks/repositories/MockAssistantRepository";

const USE_MOCKS = process.env.NEXT_PUBLIC_USE_MOCK_API === 'true';

class ServiceLocator {
  private static instance: ServiceLocator;
  
  public readonly houseRepository: IHouseRepository;
  public readonly roomRepository: IRoomRepository;
  public readonly userRepository: IUserRepository;
  public readonly deviceRepository: IDeviceRepository;
  public readonly sceneExecutionRepository: ISceneExecutionRepository;
  public readonly sceneRepository: ISceneRepository;
  public readonly scheduleRepository: IScheduleRepository;
  public readonly scheduleRunRepository: IScheduleRunRepository;
  public readonly ruleRepository: IRuleRepository;
  public readonly ruleExecutionRepository: IRuleExecutionRepository;
  public readonly recommendationRepository: IRecommendationRepository;
  public readonly assistantRepository: IAssistantRepository;

  private constructor() {
    if (USE_MOCKS) {
      this.houseRepository = new MockHouseRepository();
      this.roomRepository = new MockRoomRepository();
      this.userRepository = new MockUserRepository();
      this.deviceRepository = new MockDeviceRepository();
      // Scene history has no mock business data; keep it backed by Spring.
      this.sceneExecutionRepository = new ApiSceneExecutionRepository();
      this.sceneRepository = new ApiSceneRepository();
      this.scheduleRepository = new ApiScheduleRepository();
      this.scheduleRunRepository = new ApiScheduleRunRepository();
      this.ruleRepository = new ApiRuleRepository();
      this.ruleExecutionRepository = new ApiRuleExecutionRepository();
      this.recommendationRepository = new ApiRecommendationRepository();
      this.assistantRepository = new MockAssistantRepository();
    } else {
      // Connect to authoritative Spring Boot Owner APIs (No silent mock fallback!)
      this.houseRepository = new ApiHouseRepository();
      this.roomRepository = new ApiRoomRepository();
      this.userRepository = new ApiUserRepository();
      this.deviceRepository = new ApiDeviceRepository();
      this.sceneExecutionRepository = new ApiSceneExecutionRepository();
      this.sceneRepository = new ApiSceneRepository();
      this.scheduleRepository = new ApiScheduleRepository();
      this.scheduleRunRepository = new ApiScheduleRunRepository();
      this.ruleRepository = new ApiRuleRepository();
      this.ruleExecutionRepository = new ApiRuleExecutionRepository();
      this.recommendationRepository = new ApiRecommendationRepository();
      this.assistantRepository = new ApiAssistantRepository();
    }
  }

  public static getInstance(): ServiceLocator {
    if (!ServiceLocator.instance) {
      ServiceLocator.instance = new ServiceLocator();
    }
    return ServiceLocator.instance;
  }
}

export const services = ServiceLocator.getInstance();
