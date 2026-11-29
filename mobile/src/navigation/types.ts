
/**
 * CASAHOST Owner Mobile — Typed Navigation Graph
 */

import { NavigatorScreenParams } from '@react-navigation/native';

export type MainTabParamList = {
  Home: undefined;
  Rooms: undefined;
  Automations: undefined;
  Schedule: undefined;
  Profile: undefined;
};

export type RootStackParamList = {
  Main: NavigatorScreenParams<MainTabParamList>;
  AuthStub: undefined;
  Login: undefined;
  Activation: undefined;
  LocalUnlock: undefined;
  QrScanner: { returnToTemporaryCode?: boolean } | undefined;
  WebLoginApproval: { challengeId: string };
  WebSignInCode: { challengeId?: string } | undefined;
  MyProperties: undefined;
  RoomDetails: { roomId: number };
  AllDevices: { propertyId?: number; roomId?: number } | undefined;
  Activity: undefined;
  ActivityDetails: { propertyId: number; activityKey: string };
  SecuritySessions: undefined;
  DeviceDetails: { deviceId: number };
  Scenes: undefined;
  SceneCreate: { propertyId?: number } | undefined;
  SceneEdit: { sceneId: number; propertyId?: number };
  SceneDetails: { sceneId: number; propertyId?: number };
  AutomationCreate: { propertyId?: number } | undefined;
  AutomationEdit: { automationId: number; propertyId?: number };
  AutomationDetails: { automationId: number; propertyId?: number };
  ScheduleCreate: { propertyId?: number } | undefined;
  ScheduleEdit: { scheduleId: number; propertyId?: number };
  ScheduleDetails: { scheduleId: number; propertyId?: number };
  Recommendations: undefined;
  Assistant: undefined;
  Showcase: undefined; // Temporary M1 Design System Showcase
};

declare global {
  namespace ReactNavigation {
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    interface RootParamList extends RootStackParamList {}
  }
}
