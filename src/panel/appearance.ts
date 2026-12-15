export type Appearance = 'system' | 'dark' | 'light'

export function readAppearance(value: unknown): Appearance {
  return value === 'dark' || value === 'light' ? value : 'system'
}

export function applyAppearance(value: Appearance, root = document.documentElement, systemDark = matchMedia('(prefers-color-scheme: dark)').matches): void {
  root.dataset.appearance = value
  root.classList.toggle('light', value === 'light' || value === 'system' && !systemDark)
}
