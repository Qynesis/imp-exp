/** The signed-in app: the app's own screens (Shell), reading and changing the books on exin-be. */
import { BooksBridge } from '@/core/books/BooksBridge'
import { useStore } from '@/core/store/context'
import { UIProvider } from '@/ui'
import { Splash } from './Loading'
import { Shell } from './Shell'

function Ready() {
  const { phase } = useStore()
  return phase === 'ready' ? <Shell /> : <Splash text="Opening your books" />
}

/**
 * Sheets, toasts and dialogs are drawn by UIProvider, outside the screen that opened them. They read
 * the books too, so their provider must sit INSIDE the bridge – otherwise every sheet fails with
 * "useStore must be used inside <StoreProvider>" and takes the whole app down.
 */
export default function SignedIn() {
  return (
    <BooksBridge>
      <UIProvider>
        <Ready />
      </UIProvider>
    </BooksBridge>
  )
}
