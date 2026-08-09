import type { VariantProps } from "class-variance-authority"
import { cva } from "class-variance-authority"

export { default as Button } from "./Button.vue"

/**
 * Threads-style buttons rather than shadcn's defaults.
 *
 * What carries the look:
 *  - a 12px radius (`rounded-xl`), not 6px — soft, but nothing like a pill
 *  - 48px tall, semibold at 15px, so a primary action reads as a solid slab
 *  - press feedback is a scale-and-dim, not a colour shift. In a monochrome
 *    palette there is no second shade to move to, and the squeeze is what makes
 *    a tap feel acknowledged
 *  - hover is gated to real pointers. On iOS a tap leaves `:hover` stuck until
 *    something else is touched, so a plain `hover:` would freeze a button in its
 *    hover state after every press — the same bug the calendar day cells had.
 */
const HOVER = "[@media(hover:hover)and(pointer:fine)]:hover"

export const buttonVariants = cva(
  [
    "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap",
    "rounded-xl text-[15px] font-semibold leading-none",
    "transition-[transform,opacity,background-color,border-color] duration-150 ease-out",
    "active:scale-[0.98]",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
    "disabled:pointer-events-none disabled:opacity-40 disabled:active:scale-100",
    "[&_svg]:pointer-events-none [&_svg]:size-[18px] [&_svg]:shrink-0",
  ].join(" "),
  {
    variants: {
      variant: {
        default: `bg-primary text-primary-foreground active:opacity-85 ${HOVER}:opacity-90`,
        destructive: `bg-destructive text-destructive-foreground active:opacity-85 ${HOVER}:opacity-90`,
        outline: `border border-border bg-transparent text-fg active:bg-secondary ${HOVER}:bg-secondary`,
        secondary: `bg-secondary text-secondary-foreground active:opacity-85 ${HOVER}:bg-secondary/80`,
        ghost: `text-fg-muted active:bg-secondary ${HOVER}:bg-secondary ${HOVER}:text-fg`,
        link: `text-fg underline-offset-4 active:opacity-70 ${HOVER}:underline`,
      },
      size: {
        "default": "h-12 px-5",
        "sm": "h-9 rounded-lg px-3.5 text-sm",
        "lg": "h-14 px-6 text-base",
        "icon": "h-12 w-12",
        "icon-sm": "size-9 rounded-lg",
        "icon-lg": "size-14",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
)

export type ButtonVariants = VariantProps<typeof buttonVariants>
