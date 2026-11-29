export type MockFailureOutcome = 
  | "SUCCESS"
  | "401"
  | "403"
  | "404"
  | "409"
  | "500"
  | "OFFLINE"
  | "TIMEOUT"
  | "REJECTED";

export interface MockScenarioConfig {
  latencyMs: number;
  responseStatus: MockFailureOutcome;
  commandOutcome: MockFailureOutcome;
  realtimeConnected: boolean;
}

let activeScenario: MockScenarioConfig = {
  latencyMs: 300,
  responseStatus: "SUCCESS",
  commandOutcome: "SUCCESS",
  realtimeConnected: true,
};

export const MockScenario = {
  get(): MockScenarioConfig {
    return { ...activeScenario };
  },
  
  set(config: Partial<MockScenarioConfig>) {
    activeScenario = { ...activeScenario, ...config };
  },

  reset() {
    activeScenario = {
      latencyMs: 300,
      responseStatus: "SUCCESS",
      commandOutcome: "SUCCESS",
      realtimeConnected: true,
    };
  },

  async delay(): Promise<void> {
    if (activeScenario.latencyMs > 0) {
      await new Promise(resolve => setTimeout(resolve, activeScenario.latencyMs));
    }
  },

  async applyNetworkConditions(): Promise<void> {
    await this.delay();
    
    if (activeScenario.responseStatus === "OFFLINE") {
      throw new Error("Network offline");
    }
    
    if (activeScenario.responseStatus !== "SUCCESS") {
      const error: any = new Error(`HTTP Error ${activeScenario.responseStatus}`);
      error.status = parseInt(activeScenario.responseStatus, 10);
      throw error;
    }
  }
};
