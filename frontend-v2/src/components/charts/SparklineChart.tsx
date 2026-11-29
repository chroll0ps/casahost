import React, { useMemo } from 'react';
import dynamic from 'next/dynamic';

const ReactECharts = dynamic(() => import('echarts-for-react'), {
  ssr: false,
  loading: () => <div className="w-full h-full animate-pulse bg-gray-100/50 rounded" />
});

interface SparklineChartProps {
  data: number[];
  color: string;
  type?: 'line' | 'bar';
  className?: string;
}

export function SparklineChart({ data, color, type = 'line', className }: SparklineChartProps) {
  const options = useMemo(() => {
    const prefersReducedMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    return {
      animation: !prefersReducedMotion,
      tooltip: {
        show: false,
      },
      grid: {
        left: 0,
        right: 0,
        top: 5,
        bottom: 5,
      },
      xAxis: {
        type: 'category',
        show: false,
        boundaryGap: false,
      },
      yAxis: {
        type: 'value',
        show: false,
        min: 'dataMin',
        max: 'dataMax',
      },
      series: [
        {
          data,
          type,
          smooth: true,
          showSymbol: false,
          lineStyle: {
            color,
            width: 2,
          },
          itemStyle: {
            color,
          },
          areaStyle: type === 'line' ? {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: `${color}40` }, // 25% opacity
                { offset: 1, color: `${color}00` }  // 0% opacity
              ],
            },
          } : undefined,
        },
      ],
    };
  }, [data, color, type]);

  return (
    <div className={`w-full h-full ${className || ''}`} aria-hidden="true">
      <ReactECharts 
        option={options} 
        notMerge={true} 
        lazyUpdate={true} 
        style={{ height: '100%', width: '100%' }} 
      />
    </div>
  );
}
