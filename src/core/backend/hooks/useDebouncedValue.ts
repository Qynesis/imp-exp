import { useEffect, useState } from 'react'

/**
 * The value, but only after it stopped changing for `ms`. Use it for search boxes so typing
 * "rahim" sends one request, not five:
 *
 *   const q = useDebouncedValue(search, 300)
 *   const { data } = useGetUsersQuery({ q: q || undefined, page })
 */
export function useDebouncedValue<T>(value: T, ms = 300): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return debounced
}
