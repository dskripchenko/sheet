export interface MenuItem {
  label?: string
  /** Shown at the right: a shortcut. */
  hint?: string
  disabled?: boolean
  checked?: boolean
  divider?: boolean
  danger?: boolean
  /** A colour swatch shown before the label. */
  swatch?: string
  action?: () => void
}
