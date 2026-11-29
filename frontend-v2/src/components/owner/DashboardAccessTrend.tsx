'use client';

import ReactECharts from 'echarts-for-react';
import type { AccessAttempt } from '@/lib/guest-access/api';

export type DailyAccessActivity = { key: string; label: string; dateLabel: string; granted: number; denied: number };

function localDayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function accessActivityWindow(now: number | Date) {
  const end = new Date(now);
  const start = new Date(end);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - 6);
  return { from: start.toISOString(), to: end.toISOString() };
}

export function buildDailyAccessActivity(attempts: AccessAttempt[], now: number | Date): DailyAccessActivity[] {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - 6);
  const rows = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return { key: localDayKey(day), label: new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(day), dateLabel: new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(day), granted: 0, denied: 0 };
  });
  const indexed = new Map(rows.map((row) => [row.key, row]));
  attempts.forEach((attempt) => {
    const attemptedAt = new Date(attempt.attemptedAt);
    if (Number.isNaN(attemptedAt.getTime())) return;
    const row = indexed.get(localDayKey(attemptedAt));
    if (!row) return;
    if (attempt.decision === 'GRANTED') row.granted += 1;
    else row.denied += 1;
  });
  return rows;
}

export function DashboardAccessTrend({ rows }: { rows: DailyAccessActivity[] }) {
  const text = '#737A94';
  return <div className="relative" aria-label="Daily access activity for the last seven calendar days">
    <ReactECharts style={{ height: 190, width: '100%' }} opts={{ renderer: 'svg' }} option={{
      animation: false,
      color: ['#5148EF', '#FF8090'],
      grid: { left: 34, right: 12, top: 38, bottom: 30 },
      tooltip: { trigger: 'axis', backgroundColor: '#FFFFFF', borderColor: '#E6E8EF', borderWidth: 1, textStyle: { color: '#161A34', fontSize: 10 }, formatter: (points: Array<{ seriesName: string; value: number; dataIndex: number; marker: string }>) => { const row = rows[points[0]?.dataIndex ?? 0]; return [`<strong>${row?.dateLabel ?? ''}</strong>`, ...points.map((point) => `${point.marker} ${point.seriesName}: ${point.value}`)].join('<br/>'); } },
      legend: { left: 0, top: 4, itemWidth: 8, itemHeight: 8, icon: 'circle', textStyle: { color: text, fontSize: 9 } },
      xAxis: { type: 'category', boundaryGap: false, data: rows.map((row) => `${row.label}\n${row.dateLabel}`), axisLine: { lineStyle: { color: '#E6E8EF' } }, axisTick: { show: false }, axisLabel: { color: text, fontSize: 8, lineHeight: 12 } },
      yAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: '#ECEEF4', type: 'dashed' } }, axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: text, fontSize: 8 } },
      series: [
        { name: 'Granted', type: 'line', smooth: 0.35, symbol: 'circle', symbolSize: 6, showSymbol: false, emphasis: { focus: 'series' }, lineStyle: { width: 2.2 }, itemStyle: { color: '#5148EF', borderColor: '#fff', borderWidth: 2 }, areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: 'rgba(81,72,239,.24)' }, { offset: 1, color: 'rgba(81,72,239,.015)' }] } }, data: rows.map((row) => row.granted) },
        { name: 'Denied', type: 'line', smooth: 0.35, symbol: 'circle', symbolSize: 6, showSymbol: false, emphasis: { focus: 'series' }, lineStyle: { width: 2 }, itemStyle: { color: '#FF8090', borderColor: '#fff', borderWidth: 2 }, areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: 'rgba(255,128,144,.16)' }, { offset: 1, color: 'rgba(255,128,144,.01)' }] } }, data: rows.map((row) => row.denied) },
      ],
    }} />
    <ul className="sr-only">{rows.map((row) => <li key={row.key}>{row.dateLabel}: {row.granted} granted, {row.denied} denied</li>)}</ul>
  </div>;
}
