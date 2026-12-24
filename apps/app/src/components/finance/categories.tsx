import {
  useCreateFinancialCategory,
  useListFinancialCategories,
  useUpdateFinancialCategory,
} from '@repo/api-client/hooks'
import type { ListFinancialCategories200 } from '@repo/api-client/models'
import { Button } from '@repo/ui/components/button'
import { Input } from '@repo/ui/components/input'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ErrorState, Panel, TableSkeleton } from '@/components/page'
import { errorMessage } from '@/lib/api-error'
import { useReloadFinance } from '@/lib/finance'
import { loadFailed } from '@/lib/load-failed'

type Category = ListFinancialCategories200['items'][number]
const BUTTON = 'press rounded-full'

/** Saves, then reloads. A refusal shows under the field. */
function useSave() {
  const { t } = useTranslation('backoffice')
  const reload = useReloadFinance()
  const [error, setError] = useState<string>()

  async function save(run: () => Promise<unknown>) {
    setError(undefined)
    try {
      await run()
    } catch (failure) {
      setError(errorMessage(failure, t('state.saveError')))
      return false
    }
    toast.success(t('finance.settings.saved'))
    await reload()
    return true
  }
  return { error, save }
}

function Row({ category }: { category: Category }) {
  const { t } = useTranslation('backoffice')
  const update = useUpdateFinancialCategory()
  const { error, save } = useSave()
  const [name, setName] = useState<string>()
  const patch = (data: { name?: string; archived?: boolean }) =>
    save(() => update.mutateAsync({ categoryId: category.id, data }))

  return (
    <li className="py-2">
      {name === undefined ? (
        <span className="flex items-center gap-2">
          <span
            className={
              category.archived ? 'text-muted-foreground line-through' : ''
            }
          >
            {category.name}
          </span>
          <span className="ml-auto flex gap-1">
            <Button
              size="sm"
              variant="ghost"
              className={BUTTON}
              onClick={() => setName(category.name)}
            >
              {t('finance.settings.rename')}
            </Button>
            {/* Default categories cannot be archived. */}
            {!category.systemKey && (
              <Button
                size="sm"
                variant="ghost"
                className={BUTTON}
                disabled={update.isPending}
                onClick={() => patch({ archived: !category.archived })}
              >
                {t(
                  category.archived
                    ? 'finance.settings.restore'
                    : 'finance.settings.archive',
                )}
              </Button>
            )}
          </span>
        </span>
      ) : (
        <form
          className="flex gap-2"
          onSubmit={async event => {
            event.preventDefault()
            if (!name.trim()) return
            if (await patch({ name: name.trim() })) setName(undefined)
          }}
        >
          <Input
            aria-label={t('finance.settings.name')}
            maxLength={60}
            value={name}
            onChange={event => setName(event.target.value)}
          />
          <Button type="submit" size="sm" className={BUTTON}>
            {t('finance.entries.save')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className={BUTTON}
            onClick={() => setName(undefined)}
          >
            {t('actions.cancel')}
          </Button>
        </form>
      )}
      {error && (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      )}
    </li>
  )
}

function Group({ kind, items }: { kind: Category['kind']; items: Category[] }) {
  const { t } = useTranslation('backoffice')
  const create = useCreateFinancialCategory()
  const { error, save } = useSave()
  const [name, setName] = useState('')

  return (
    <Panel className="p-5 text-sm">
      <h2 className="font-semibold">{t(`finance.settings.kinds.${kind}`)}</h2>
      <ul className="divide-y divide-border">
        {items.map(category => (
          <Row key={category.id} category={category} />
        ))}
      </ul>
      <form
        className="flex gap-2 pt-3"
        onSubmit={async event => {
          event.preventDefault()
          if (!name.trim()) return
          const data = { name: name.trim(), kind }
          if (await save(() => create.mutateAsync({ data }))) setName('')
        }}
      >
        <Input
          aria-label={t(`finance.settings.newCategory.${kind}`)}
          placeholder={t(`finance.settings.newCategory.${kind}`)}
          maxLength={60}
          value={name}
          onChange={event => setName(event.target.value)}
        />
        <Button
          type="submit"
          variant="secondary"
          className={BUTTON}
          disabled={!name.trim() || create.isPending}
        >
          {t('finance.settings.add')}
        </Button>
      </form>
      {error && (
        <p role="alert" className="pt-1 text-destructive text-xs">
          {error}
        </p>
      )}
    </Panel>
  )
}

export function Categories() {
  const query = useListFinancialCategories({ includeArchived: 'true' })
  const items = query.data?.data.items

  if (loadFailed(query)) {
    return (
      <Panel>
        <ErrorState onRetry={() => query.refetch()} />
      </Panel>
    )
  }
  if (!items) {
    return (
      <Panel>
        <TableSkeleton />
      </Panel>
    )
  }
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      {(['EXPENSE', 'INCOME'] as const).map(kind => (
        <Group
          key={kind}
          kind={kind}
          items={items.filter(item => item.kind === kind)}
        />
      ))}
    </div>
  )
}
