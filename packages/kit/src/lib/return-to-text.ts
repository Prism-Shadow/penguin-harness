"use client"

import * as React from "react"

/**
 * Whoever opens a menu or a list at the message box with the mouse goes on writing after it: when
 * it closes, the text has the keyboard. Left on the button that opened it, the next letter would go
 * nowhere, and the next key of any kind would draw a focus ring that nobody asked for. A button
 * reached with the keyboard keeps its focus, and so does one tapped, where the text would call up
 * the on-screen keyboard.
 */
export function useReturnToText(ref: React.RefObject<HTMLElement | null>) {
  React.useEffect(() => {
    const area = ref.current
    if (!area) return
    let pressed: HTMLElement | null = null

    const giveBack = (from: HTMLElement) => {
      pressed = null
      // Text being selected on the page would lose its selection to the field.
      if (document.querySelector(":active") || !document.getSelection()?.isCollapsed) return from.blur()
      let near: HTMLElement | null = area
      let text: HTMLTextAreaElement | null = null
      while (near && !text) {
        text = near.querySelector<HTMLTextAreaElement>('[data-slot="prompt-input-textarea"]')
        near = near.parentElement
      }
      if (text && !text.disabled) text.focus({ preventScroll: true })
    }

    const press = (event: PointerEvent) => {
      const button = event.target instanceof Element ? event.target.closest<HTMLElement>("button, a, [tabindex]") : null
      pressed = event.pointerType === "mouse" ? button : null
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === "Tab" || area.contains(event.target as Node)) pressed = null
    }
    // A press on the button moves focus there too, while it is held; that is not a return.
    const focus = (event: FocusEvent) => {
      if (pressed && event.target === pressed && !pressed.matches(":active")) giveBack(pressed)
    }
    // A second press closed what the first one opened.
    const click = () => {
      const button = pressed
      requestAnimationFrame(() => {
        if (!button || button !== pressed || button !== document.activeElement) return
        if (button.getAttribute("aria-expanded") === "false") giveBack(button)
      })
    }

    area.addEventListener("pointerdown", press, true)
    area.addEventListener("focusin", focus)
    area.addEventListener("click", click)
    document.addEventListener("keydown", key, true)
    return () => {
      area.removeEventListener("pointerdown", press, true)
      area.removeEventListener("focusin", focus)
      area.removeEventListener("click", click)
      document.removeEventListener("keydown", key, true)
    }
  }, [ref])
}
