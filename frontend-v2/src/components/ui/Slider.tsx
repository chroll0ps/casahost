'use client';

import * as React from "react"
import * as SliderPrimitives from "@radix-ui/react-slider"
import { cn } from "@/lib/utils"

const Slider = React.forwardRef<
  React.ElementRef<typeof SliderPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof SliderPrimitives.Root>
>(({ className, ...props }, ref) => (
  <SliderPrimitives.Root
    ref={ref}
    className={cn(
      "relative flex w-full touch-none select-none items-center",
      className
    )}
    {...props}
  >
    <SliderPrimitives.Track className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-gray-200 dark:bg-[#2E2E36]">
      <SliderPrimitives.Range className="absolute h-full bg-[#4F46E5]" />
    </SliderPrimitives.Track>
    <SliderPrimitives.Thumb 
      aria-label={props["aria-label"] || "Value slider"}
      className="block h-4 w-4 rounded-full border border-gray-200 dark:border-[#2E2E36] bg-white dark:bg-[#1A1A1E] shadow-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5] disabled:pointer-events-none disabled:opacity-50 cursor-pointer" 
    />
  </SliderPrimitives.Root>
))
Slider.displayName = SliderPrimitives.Root.displayName

export { Slider }
