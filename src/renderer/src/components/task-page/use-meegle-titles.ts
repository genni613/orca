import { useState, useEffect } from 'react'
export function useMeegleTitles(scope: string, keysToLoad: string[]) {
  const [titles, setTitles] = useState<Record<string, string>>({})
  const missing = [...new Set(keysToLoad)]
    .filter((key) => !titles[key])
    .slice(0, 50)
    .join(',')
  useEffect(() => {
    const api = window.api?.meegle
    if (!missing || !api?.titles) {
      return
    }
    let active = true
    const keys = missing.split(',')
    const timer = setTimeout(() => {
      void api
        .titles(scope, keys)
        .then((result) => {
          if (active && 'value' in result) {
            setTitles((old) => ({
              ...old,
              ...Object.fromEntries(keys.map((k) => [k, result.value[k] || '飞书文档']))
            }))
          }
        })
        .catch(() => undefined)
    }, 180)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [scope, missing])
  return titles
}
