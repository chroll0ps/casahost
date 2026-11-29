'use client';

import ReactECharts from 'echarts-for-react';

const text = '#737A94';
const purple = '#5148EF';

export function StatusDonut({ items, center, label = 'Total' }: { items: { name: string; value: number; color?: string }[]; center: number | string; label?: string }) {
  const total = items.reduce((sum, item) => sum + item.value, 0);
  const chartItems = total ? items : [{ name: 'No data', value: 1, color: '#EAEBF2' }];
  return <ReactECharts style={{ height: 170, width: '100%' }} opts={{ renderer: 'svg' }} option={{ animation: false, tooltip: { trigger: 'item' }, legend: { right: 0, top: 'center', orient: 'vertical', itemWidth: 8, itemHeight: 8, icon: 'circle', textStyle: { color: text, fontSize: 10 }, formatter: (name: string) => { const item = items.find((entry) => entry.name === name); return `${name}    ${item?.value ?? 0}`; } }, series: [{ type: 'pie', radius: ['55%', '76%'], center: ['33%', '50%'], startAngle: 90, silent: total === 0, label: { show: true, position: 'center', formatter: `{value|${center}}\n{label|${label}}`, rich: { value: { color: '#161A34', fontSize: 20, fontWeight: 700, lineHeight: 26 }, label: { color: text, fontSize: 10 } } }, data: chartItems.map((item, index) => ({ value: item.value, name: item.name, itemStyle: { color: item.color ?? [purple, '#918AF4', '#C7C4F7', '#FF8292', '#C7CBD6'][index % 5], borderWidth: 2, borderColor: '#fff' } })) }] }} />;
}

export function ActivityBars({ rows }: { rows: { label: string; granted: number; denied: number }[] }) {
  return <ReactECharts style={{ height: 190, width: '100%' }} opts={{ renderer: 'svg' }} option={{ animation: false, grid: { left: 34, right: 12, top: 12, bottom: 28 }, tooltip: { trigger: 'axis' }, legend: { bottom: 0, itemWidth: 8, itemHeight: 8, icon: 'circle', textStyle: { color: text, fontSize: 9 } }, xAxis: { type: 'category', data: rows.map((row) => row.label), axisLine: { lineStyle: { color: '#E6E8EF' } }, axisTick: { show: false }, axisLabel: { color: text, fontSize: 9 } }, yAxis: { type: 'value', splitLine: { lineStyle: { color: '#ECEEF4' } }, axisLabel: { color: text, fontSize: 9 } }, series: [{ name: 'Granted', type: 'bar', stack: 'total', data: rows.map((row) => row.granted), itemStyle: { color: purple, borderRadius: [4, 4, 0, 0] }, barMaxWidth: 24 }, { name: 'Denied', type: 'bar', stack: 'total', data: rows.map((row) => row.denied), itemStyle: { color: '#FF8090', borderRadius: [4, 4, 0, 0] }, barMaxWidth: 24 }] }} />;
}
