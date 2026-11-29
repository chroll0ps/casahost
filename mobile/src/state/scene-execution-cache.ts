import { QueryClient, QueryKey } from '@tanstack/react-query';
import { sceneKeys } from './scene-keys';
import { PageResponse, SceneExecutionDto, SceneExecutionSummaryDto } from '../types/scene';

type CachedExecutionPage = {
  queryKey: QueryKey;
  data: PageResponse<SceneExecutionSummaryDto>;
  params: Record<string, unknown>;
  pageNumber: number;
  pageSize: number;
};

/** Reconciles the canonical scene POST response into already-loaded history pages. */
export function cacheSubmittedSceneExecution(
  queryClient: QueryClient,
  execution: SceneExecutionDto,
): void {
  queryClient.setQueryData(sceneKeys.execution(execution.propertyId, execution.executionId), execution);

  const summary: SceneExecutionSummaryDto = {
    executionId: execution.executionId,
    sceneId: execution.sceneId,
    sceneName: execution.sceneName,
    propertyId: execution.propertyId,
    requestedByUserId: execution.requestedByUserId,
    status: execution.status,
    totalActions: execution.totalActions,
    completedActions: execution.completedActions,
    failedActions: execution.failedActions,
    requestedAt: execution.requestedAt,
    startedAt: execution.startedAt,
    completedAt: execution.completedAt,
    failureCode: execution.failureCode,
  };

  const groups = new Map<string, Map<number, CachedExecutionPage>>();
  const prefix = ['owner', 'properties', execution.propertyId, 'scene-executions'] as const;
  for (const [queryKey, data] of queryClient.getQueriesData<PageResponse<SceneExecutionSummaryDto>>({
    queryKey: prefix,
  })) {
    if (!data || !Array.isArray(data.content)) continue;
    const sceneScope = queryKey[4];
    if (sceneScope !== 'all' && Number(sceneScope) !== execution.sceneId) continue;
    const params = queryKey[5] && typeof queryKey[5] === 'object'
      ? queryKey[5] as Record<string, unknown>
      : {};
    if (params.status && params.status !== execution.status) continue;

    const pageNumber = data.page?.number ?? data.number ?? (typeof params.page === 'number' ? params.page : 0);
    const pageSize = data.page?.size ?? data.size ?? (typeof params.limit === 'number' ? params.limit : 20);
    const groupKey = JSON.stringify({ sceneScope, status: params.status ?? null, pageSize });
    const pages = groups.get(groupKey) ?? new Map<number, CachedExecutionPage>();
    pages.set(pageNumber, { queryKey, data, params, pageNumber, pageSize });
    groups.set(groupKey, pages);
  }

  for (const pages of groups.values()) {
    const ordered = [...pages.values()].sort((left, right) => left.pageNumber - right.pageNumber);
    const existing = ordered.find((entry) => entry.data.content.some(
      (row) => row.executionId === execution.executionId,
    ));
    if (existing) {
      let retained = false;
      for (const entry of ordered) {
        let changed = false;
        const content = entry.data.content.flatMap((row) => {
          if (row.executionId !== execution.executionId) return [row];
          if (retained) return [];
          retained = true;
          changed = true;
          return [{ ...row, ...summary }];
        });
        if (changed || content.length !== entry.data.content.length) {
          queryClient.setQueryData(entry.queryKey, { ...entry.data, content });
        }
      }
      continue;
    }

    const first = pages.get(0);
    if (!first) continue;
    const currentTotal = first.data.page?.totalElements ?? first.data.totalElements ?? first.data.content.length;
    const nextTotal = currentTotal + 1;
    const nextTotalPages = Math.ceil(nextTotal / first.pageSize);
    let carry: SceneExecutionSummaryDto | undefined = summary;
    let expectedPage = 0;

    for (const entry of ordered) {
      if (entry.pageNumber !== expectedPage) break;
      const uniqueRows = entry.data.content.filter((row) => row.executionId !== execution.executionId);
      const content: SceneExecutionSummaryDto[] = carry ? [carry, ...uniqueRows] : uniqueRows;
      const overflow: SceneExecutionSummaryDto | undefined = content.length > entry.pageSize
        ? content.pop()
        : undefined;
      const nestedPage = entry.data.page
        ? {
          ...entry.data.page,
          number: entry.pageNumber,
          size: entry.pageSize,
          totalElements: nextTotal,
          totalPages: nextTotalPages,
        }
        : undefined;
      queryClient.setQueryData<PageResponse<SceneExecutionSummaryDto>>(entry.queryKey, {
        ...entry.data,
        content,
        ...(nestedPage ? { page: nestedPage } : {}),
        ...(entry.data.totalElements !== undefined ? { totalElements: nextTotal } : {}),
        ...(entry.data.totalPages !== undefined ? { totalPages: nextTotalPages } : {}),
        ...(entry.data.number !== undefined ? { number: entry.pageNumber } : {}),
        ...(entry.data.size !== undefined ? { size: entry.pageSize } : {}),
      });
      carry = overflow;
      expectedPage += 1;
    }
  }
}
