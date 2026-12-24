import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@repo/ui/components/tabs'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { AiOff } from '@/components/ai/ai-off'
import { AskStore } from '@/components/ai/chat'
import { PhotoImport } from '@/components/ai/photo-import'
import { Restock } from '@/components/ai/restock'
import { UsageCard } from '@/components/ai/usage-card'
import { useAiStatus } from '@/components/ai/use-ai-status'
import {
  ErrorState,
  Page,
  PageHead,
  Panel,
  TableSkeleton,
} from '@/components/page'
import { RoleGate } from '@/components/role-gate'

const searchSchema = z.object({
  tab: z.enum(['chat', 'photo', 'restock']).optional().catch(undefined),
  draft: z.string().uuid().optional().catch(undefined),
})

export const Route = createFileRoute('/_app/ai')({
  validateSearch: searchSchema,
  component: () => (
    <RoleGate allow="manager">
      <AssistantPage />
    </RoleGate>
  ),
})

function AssistantPage() {
  const { t } = useTranslation('assistant')
  const search = Route.useSearch()
  const navigate = useNavigate()
  const { status, enabled, isPending, isError, refetch } = useAiStatus()
  const tab = search.tab ?? 'chat'

  return (
    <Page>
      <PageHead title={t('title')} subtitle={t('subtitle')} />
      {isPending ? (
        <Panel>
          <TableSkeleton />
        </Panel>
      ) : isError ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : !enabled || !status ? (
        <AiOff />
      ) : (
        <>
          <UsageCard status={status} />
          <Tabs
            value={tab}
            onValueChange={value =>
              void navigate({
                to: '/ai',
                search: { tab: value as 'chat' | 'photo' | 'restock' },
              })
            }
          >
            <TabsList className="flex w-full flex-wrap justify-start gap-1">
              {(['chat', 'photo', 'restock'] as const).map(id => (
                <TabsTrigger
                  key={id}
                  value={id}
                  className="press h-9 rounded-full px-4"
                >
                  {t(`tabs.${id}`)}
                </TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value="chat">
              <AskStore />
            </TabsContent>
            <TabsContent value="photo">
              <PhotoImport draftId={search.draft} />
            </TabsContent>
            <TabsContent value="restock">
              <Restock />
            </TabsContent>
          </Tabs>
        </>
      )}
    </Page>
  )
}
