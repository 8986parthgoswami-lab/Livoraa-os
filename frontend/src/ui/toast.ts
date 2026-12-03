import { createContext, useContext } from 'react'

export const ToastContext = createContext<(text: string) => void>(() => {})

/** Say that something worked. Errors stay next to the form instead, so they are not missed. */
export const useToast = () => useContext(ToastContext)
