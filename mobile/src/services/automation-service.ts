/** Owner Automation directory service over the existing Rule contracts. */
import { apiClient } from '../api/client';
import {
  AutomationDetailDto,
  AutomationExecutionPage,
  AutomationSummaryDto,
  CreateAutomationRequest,
  UpdateAutomationRequest,
} from '../types/automation';

function assertProperty<T extends { propertyId: number }>(value: T, propertyId: number, message: string): T {
  if (value.propertyId !== propertyId) throw new Error(message);
  return value;
}

export class AutomationService {
  async getAutomationsForProperty(propertyId: number): Promise<AutomationSummaryDto[]> {
    const automations = await apiClient.get<AutomationSummaryDto[]>('/api/owner/rules', {
      params: { propertyId },
    });
    return automations.map((automation) => assertProperty(
      automation,
      propertyId,
      'The selected automation is not available for this property.'
    ));
  }

  async getAutomationForProperty(propertyId: number, automationId: number): Promise<AutomationDetailDto> {
    const automation = await apiClient.get<AutomationDetailDto>(`/api/owner/rules/${automationId}`);
    return assertProperty(automation, propertyId, 'The selected automation is not available for this property.');
  }

  async updateAutomation(automationId: number, request: UpdateAutomationRequest): Promise<AutomationDetailDto> {
    const updated = await apiClient.put<AutomationDetailDto>(`/api/owner/rules/${automationId}`, request);
    return assertProperty(updated, request.propertyId, 'The updated automation is not available for this property.');
  }

  async createAutomation(request: CreateAutomationRequest): Promise<AutomationDetailDto> {
    const created = await apiClient.post<AutomationDetailDto>('/api/owner/rules', request);
    return assertProperty(created, request.propertyId, 'The created automation is not available for this property.');
  }

  async deleteAutomation(automationId: number): Promise<void> {
    await apiClient.delete(`/api/owner/rules/${automationId}`);
  }

  async getExecutionsForProperty(
    propertyId: number,
    params: { automationId?: number; page?: number; limit?: number } = {}
  ): Promise<AutomationExecutionPage> {
    const page = await apiClient.get<AutomationExecutionPage>('/api/owner/rule-executions', {
      params: {
        propertyId,
        ruleId: params.automationId,
        page: params.page ?? 0,
        limit: params.limit ?? 5,
      },
    });
    page.content.forEach((execution) => assertProperty(
      execution,
      propertyId,
      'The selected automation activity is not available for this property.'
    ));
    return page;
  }
}

export const automationService = new AutomationService();
