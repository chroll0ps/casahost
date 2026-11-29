/**
 * CASAHOST Owner Mobile — Bottom Tab Navigator
 * 
 * Configures the primary four navigation destinations with the floating dark capsule
 * CasaBottomNavigation component. Tab screens in M1 are foundation placeholders.
 */

import React from 'react';
import { createBottomTabNavigator, BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { CasaBottomNavigation } from '../design-system';
import { MainTabParamList } from './types';

import { DashboardScreen } from '../screens/home/DashboardScreen';
import { RoomsScreen } from '../screens/rooms/RoomsScreen';
import { AutomationScreen } from '../screens/automations/AutomationScreen';
import { ScheduleScreen } from '../screens/schedules/ScheduleScreen';
import { ProfileScreen } from '../screens/profile/ProfileScreen';

const Tab = createBottomTabNavigator<MainTabParamList>();

export const BottomTabNavigator: React.FC = () => {
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
      }}
      tabBar={(props: BottomTabBarProps) => {
        const currentRoute = props.state.routes[props.state.index].name;
        return (
          <CasaBottomNavigation
            activeKey={currentRoute}
            onSelect={(key) => props.navigation.navigate(key)}
          />
        );
      }}
    >
      <Tab.Screen name="Home" component={DashboardScreen} />
      <Tab.Screen name="Rooms" component={RoomsScreen} />
      <Tab.Screen name="Automations" component={AutomationScreen} />
      <Tab.Screen name="Schedule" component={ScheduleScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
};
