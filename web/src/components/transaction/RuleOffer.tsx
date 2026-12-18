import { Toast } from '@base-ui/react/toast'
import { ListFilterPlus, X } from 'lucide-react'
import { category } from '@/utils/categories'
import type { Catalog } from '@/utils/ledger'
import s from '@/components/transaction/RuleOffer.module.css'

export function RuleOffer({ catalog }: { catalog: Catalog }) {
  const { toasts } = Toast.useToastManager<{ category: string }>()
  return (
    <Toast.Portal>
      <Toast.Viewport className={s.viewport} aria-label="Rule suggestions">
        {toasts.map((toast) => (
          <Toast.Root key={toast.id} toast={toast} className={s.offer} swipeDirection="down">
            <div title={String(toast.title)}>
              <Toast.Title className={s.name} />
              <Toast.Description className={s.category}>
                {category(toast.data!.category, catalog).label}
              </Toast.Description>
            </div>
            <Toast.Action className={s.create} aria-haspopup="dialog">
              <ListFilterPlus size={16} aria-hidden />
              Create rule
            </Toast.Action>
            <Toast.Close
              className={s.dismiss}
              aria-hidden={false}
              aria-label="Dismiss rule suggestion"
              title="Dismiss"
            >
              <X size={17} aria-hidden />
            </Toast.Close>
          </Toast.Root>
        ))}
      </Toast.Viewport>
    </Toast.Portal>
  )
}
