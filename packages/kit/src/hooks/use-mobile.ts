import { mediaHook } from "../lib/media"

const MOBILE_BREAKPOINT = 768

export const useIsMobile = mediaHook(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`, () => window.innerWidth < MOBILE_BREAKPOINT)
