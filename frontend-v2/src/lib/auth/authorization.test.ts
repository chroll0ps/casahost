import { describe, it, expect } from "vitest";
import { 
  evaluateCapability, 
  canViewProperty,
  canExecuteDeviceCommand
} from "./authorization";
import { OwnerAuthorizationContext } from "@/types/permissions";

const MOCK_TENANT_ID = "tenant-1";
const OTHER_TENANT_ID = "tenant-2";
const PROPERTY_ID = "house-1";

const mockContext: OwnerAuthorizationContext = {
  userId: "user-1",
  tenantId: MOCK_TENANT_ID,
  activePropertyId: PROPERTY_ID,
  memberships: [
    { tenantId: MOCK_TENANT_ID, membershipType: "TENANT_OWNER", propertyIds: [PROPERTY_ID] }
  ],
  permissions: [
    { capability: "canViewProperty", scope: "PROPERTY", effect: "ALLOW" },
    { capability: "canViewDevice", scope: "DEVICE", effect: "ALLOW" },
    { capability: "canControlDevice", scope: "DEVICE", effect: "ALLOW" },
    { capability: "canExecuteCommand:UNLOCK", scope: "COMMAND", effect: "DENY" }, // explicit deny
    { capability: "canExecuteCommand:LOCK", scope: "COMMAND", effect: "ALLOW" },
  ]
};

describe("Authorization Engine", () => {
  
  describe("Tenant Isolation", () => {
    it("should allow access when tenant IDs match", () => {
      const result = canViewProperty(mockContext, { id: PROPERTY_ID, tenantId: MOCK_TENANT_ID } as any);
      expect(result).toBe(true);
    });

    it("should deny access when tenant IDs mismatch (Cross-Tenant Attempt)", () => {
      const result = canViewProperty(mockContext, { id: "house-2", tenantId: OTHER_TENANT_ID } as any);
      expect(result).toBe(false);
    });
  });

  describe("Explicit Deny Precedence", () => {
    it("should deny capability if an explicit DENY exists", () => {
      const result = evaluateCapability(mockContext, "canExecuteCommand:UNLOCK", "COMMAND");
      expect(result).toBe(false);
    });

    it("should allow capability if explicitly ALLOWED and not denied", () => {
      const result = evaluateCapability(mockContext, "canExecuteCommand:LOCK", "COMMAND");
      expect(result).toBe(true);
    });
  });

  describe("Device Commands", () => {
    it("should allow allowed commands", () => {
      const result = canExecuteDeviceCommand(mockContext, { id: "dev-1", tenantId: MOCK_TENANT_ID } as any, "LOCK");
      expect(result).toBe(true);
    });
    
    it("should deny explicitly denied commands", () => {
      const result = canExecuteDeviceCommand(mockContext, { id: "dev-1", tenantId: MOCK_TENANT_ID } as any, "UNLOCK");
      expect(result).toBe(false);
    });
  });
  
});
