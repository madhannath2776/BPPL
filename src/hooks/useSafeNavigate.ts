import { useCallback, useContext } from 'react'
import { UNSAFE_NavigationContext } from 'react-router-dom'

export function useSafeNavigate() {
  const navCtx = useContext(UNSAFE_NavigationContext)

  return useCallback(
    (to: string) => {
      if (navCtx?.navigator) {
        navCtx.navigator.push(to)
      }
    },
    [navCtx]
  )
}
