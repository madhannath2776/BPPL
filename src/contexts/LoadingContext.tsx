import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'

interface LoadingContextValue {
  isGlobalLoading: boolean
  loadingLabel: string | undefined
  fullscreenMountedCount: number
  beginLoading: (label?: string) => void
  endLoading: () => void
  runWithLoading: <T>(label: string, fn: () => Promise<T>) => Promise<T>
  registerFullscreenLoader: () => () => void
}

const LoadingContext = createContext<LoadingContextValue | null>(null)

export function LoadingProvider({ children }: { children: React.ReactNode }) {
  const activeCountRef = useRef(0)
  const fullscreenCountRef = useRef(0)
  const [isGlobalLoading, setIsGlobalLoading] = useState(false)
  const [loadingLabel, setLoadingLabel] = useState<string | undefined>(undefined)
  const [fullscreenMountedCount, setFullscreenMountedCount] = useState(0)

  const beginLoading = useCallback((label?: string) => {
    activeCountRef.current += 1
    if (label) setLoadingLabel(label)
    setIsGlobalLoading(true)
  }, [])

  const endLoading = useCallback(() => {
    activeCountRef.current = Math.max(0, activeCountRef.current - 1)
    if (activeCountRef.current === 0) {
      setIsGlobalLoading(false)
      setLoadingLabel(undefined)
    }
  }, [])

  const runWithLoading = useCallback(
    async <T,>(label: string, fn: () => Promise<T>): Promise<T> => {
      beginLoading(label)
      try {
        return await fn()
      } finally {
        endLoading()
      }
    },
    [beginLoading, endLoading]
  )

  const registerFullscreenLoader = useCallback(() => {
    fullscreenCountRef.current += 1
    setFullscreenMountedCount(fullscreenCountRef.current)
    return () => {
      fullscreenCountRef.current = Math.max(0, fullscreenCountRef.current - 1)
      setFullscreenMountedCount(fullscreenCountRef.current)
    }
  }, [])

  const value = useMemo(
    () => ({
      isGlobalLoading,
      loadingLabel,
      fullscreenMountedCount,
      beginLoading,
      endLoading,
      runWithLoading,
      registerFullscreenLoader,
    }),
    [isGlobalLoading, loadingLabel, fullscreenMountedCount, beginLoading, endLoading, runWithLoading, registerFullscreenLoader]
  )

  return <LoadingContext.Provider value={value}>{children}</LoadingContext.Provider>
}

export function useLoading() {
  const ctx = useContext(LoadingContext)
  if (!ctx) {
    return {
      isGlobalLoading: false,
      loadingLabel: undefined,
      fullscreenMountedCount: 0,
      beginLoading: () => {},
      endLoading: () => {},
      runWithLoading: async <T,>(_label: string, fn: () => Promise<T>) => fn(),
      registerFullscreenLoader: () => () => {},
    }
  }
  return ctx
}
