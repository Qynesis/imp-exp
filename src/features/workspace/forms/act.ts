/** One-click actions on a row (archive, delete, undo): ask first when it matters, then say what happened. */
import { errorMessage } from '@/core/backend'
import { useConfirm, useToast } from '@/ui'

export function useAct() {
  const confirm = useConfirm()
  const toast = useToast()
  return async (call: () => { unwrap(): Promise<unknown> }, done: string, ask?: { title: string; message?: string; confirmLabel?: string; destructive?: boolean }) => {
    if (ask && !(await confirm(ask))) return
    try {
      await call().unwrap()
      toast(done)
    } catch (e) {
      toast(errorMessage(e))
    }
  }
}
