import {
  useConfirmAiDraft,
  useCreateAiExtraction,
  useDiscardAiDraft,
  useGetAiDraft,
} from '@repo/api-client/hooks'
import type {
  ConfirmAiDraft200,
  ConfirmAiDraftMutationRequest,
  GetAiDraft200,
} from '@repo/api-client/models'
import { Button } from '@repo/ui/components/button'
import { Input } from '@repo/ui/components/input'
import { Money, NoWrap } from '@repo/ui/components/money'
import { cn } from '@repo/ui/lib/utils'
import { Link, useNavigate } from '@tanstack/react-router'
import { Camera, TriangleAlert } from 'lucide-react'
import { type ReactNode, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AiErrorNote } from '@/components/ai/ai-error-note'
import { Panel, PILL, TableSkeleton } from '@/components/page'
import {
  type AiErrorKey,
  fileToBase64,
  IMAGE_TYPES,
  MAX_IMAGE_BYTES,
} from '@/lib/ai'
import { apiProblem } from '@/lib/api-error'
import { parseDecimal, toDraft } from '@/lib/number-input'

type Payload = Extract<GetAiDraft200['payload'], { lines: unknown }>

/** What each line of the draft is while the person edits it. */
interface LineState {
  lineId: number
  include: boolean
  name: string
  unit: 'UNIT' | 'KG'
  barcode: string
  size: string
  color: string
  quantity: string
  cost: string
  price: string
  match: Payload['lines'][number]['match']
  needsReview: string[]
}

const quantityText = (milli: number | null) =>
  milli === null ? '' : toDraft(milli, 3).replace(/,?0+$/, '')

function toLines(payload: Payload): LineState[] {
  return payload.lines.map(line => ({
    lineId: line.lineId,
    include: true,
    name: line.name ?? '',
    unit: line.unit,
    barcode: line.barcode ?? '',
    size: line.size ?? '',
    color: line.color ?? '',
    quantity: quantityText(line.quantityMilli),
    cost: toDraft(line.unitCostCents, 2),
    // Only a price printed on a label comes pre-filled: the AI never invents one.
    price: toDraft(line.labelPriceCents, 2),
    match: line.match,
    needsReview: line.needsReview,
  }))
}

function isReadingPayload(
  payload: GetAiDraft200['payload'],
): payload is Payload {
  return 'lines' in payload
}

/** Upload, review and confirm: nothing is saved before "Confirmar". */
export function PhotoImport({ draftId }: { draftId?: string }) {
  const { t } = useTranslation('assistant')
  const navigate = useNavigate()
  const inputId = useId()
  const fileRef = useRef<HTMLInputElement>(null)
  const extract = useCreateAiExtraction()
  const [problem, setProblem] = useState<unknown>(null)
  const [localError, setLocalError] = useState<AiErrorKey | null>(null)

  const setDraft = (id: string | undefined) =>
    void navigate({
      to: '/ai',
      search: { tab: 'photo', ...(id && { draft: id }) },
      replace: true,
    })

  async function onFile(file: File | undefined) {
    if (!file) return
    setProblem(null)
    setLocalError(null)
    // The same checks the API makes, so a wrong file never leaves the browser.
    if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) {
      setLocalError('notAnImage')
      return
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setLocalError('tooLarge')
      return
    }
    try {
      const res = await extract.mutateAsync({
        data: { dataBase64: await fileToBase64(file) },
      })
      setDraft(res.data.id)
    } catch (error) {
      setProblem(error)
    }
  }

  return (
    <div className="grid gap-4">
      {!draftId && (
        <Panel className="grid justify-items-start gap-3 p-5">
          <div className="grid gap-1">
            <h2 className="font-semibold text-sm">{t('photo.title')}</h2>
            <p className="max-w-xl text-muted-foreground text-sm">
              {t('photo.help')}
            </p>
          </div>
          <input
            ref={fileRef}
            id={inputId}
            type="file"
            accept={IMAGE_TYPES.join(',')}
            className="sr-only"
            aria-label={t('photo.file')}
            onChange={event => {
              void onFile(event.target.files?.[0])
              event.target.value = ''
            }}
          />
          <Button
            type="button"
            className={PILL}
            disabled={extract.isPending}
            onClick={() => fileRef.current?.click()}
          >
            <Camera aria-hidden className="size-4" />
            {extract.isPending ? t('photo.reading') : t('photo.choose')}
          </Button>
          <p className="text-muted-foreground text-xs">{t('photo.privacy')}</p>
          {localError && (
            <p
              role="alert"
              data-error={localError}
              className="text-destructive text-sm"
            >
              {t(`errors.${localError}`)}
            </p>
          )}
          {problem !== null && <AiErrorNote error={problem} />}
        </Panel>
      )}
      {draftId && (
        <DraftReview draftId={draftId} onClose={() => setDraft(undefined)} />
      )}
    </div>
  )
}

function DraftReview({
  draftId,
  onClose,
}: {
  draftId: string
  onClose: () => void
}) {
  const { t } = useTranslation('assistant')
  const query = useGetAiDraft(draftId, { query: { retry: false } })
  const draft = query.data?.data

  if (query.isPending) {
    return (
      <Panel>
        <TableSkeleton />
      </Panel>
    )
  }
  if (query.isError || !draft) {
    return (
      <div className="grid gap-3">
        <AiErrorNote error={query.error} />
        <Button
          variant="secondary"
          className={cn(PILL, 'w-fit')}
          onClick={onClose}
        >
          {t('photo.sendAnother')}
        </Button>
      </div>
    )
  }
  if (!isReadingPayload(draft.payload)) {
    return (
      <div className="grid gap-3">
        <AiErrorNote error={{ response: { status: 404 } }} />
        <Button
          variant="secondary"
          className={cn(PILL, 'w-fit')}
          onClick={onClose}
        >
          {t('photo.sendAnother')}
        </Button>
      </div>
    )
  }
  if (draft.status !== 'PENDING') {
    return (
      <Panel className="grid justify-items-start gap-3 p-5" role="status">
        <p className="text-sm">
          {t(
            draft.status === 'CONFIRMED'
              ? 'photo.alreadyConfirmedDraft'
              : 'photo.closedDraft',
          )}
        </p>
        <Button variant="secondary" className={PILL} onClick={onClose}>
          {t('photo.sendAnother')}
        </Button>
      </Panel>
    )
  }
  return (
    <ReviewForm
      key={draft.id}
      draftId={draft.id}
      payload={draft.payload}
      onClose={onClose}
    />
  )
}

function ReviewForm({
  draftId,
  payload,
  onClose,
}: {
  draftId: string
  payload: Payload
  onClose: () => void
}) {
  const { t } = useTranslation('assistant')
  const confirm = useConfirmAiDraft()
  const discard = useDiscardAiDraft()
  const [lines, setLines] = useState(() => toLines(payload))
  const [invoice, setInvoice] = useState(payload.invoiceNumber ?? '')
  const [problem, setProblem] = useState<unknown>(null)
  const [missing, setMissing] = useState<number[]>([])
  const [done, setDone] = useState<ConfirmAiDraft200 | null>(null)

  const patch = (lineId: number, change: Partial<LineState>) =>
    setLines(list =>
      list.map(line =>
        line.lineId === lineId ? { ...line, ...change } : line,
      ),
    )

  if (payload.documentType === 'unrecognized' || payload.lines.length === 0) {
    return (
      <Panel className="grid justify-items-start gap-3 p-5">
        <AiErrorNote
          error={{ response: { status: 422, data: { code: 'notRecognized' } } }}
        />
        <Button
          variant="secondary"
          className={PILL}
          onClick={() => discard.mutate({ draftId }, { onSettled: onClose })}
        >
          {t('photo.discard')}
        </Button>
      </Panel>
    )
  }

  if (done) {
    return (
      <Panel
        data-testid="photo-done"
        className="grid justify-items-start gap-3 p-5"
        role="status"
      >
        <h2 className="font-semibold text-sm">
          {t(done.alreadyConfirmed ? 'photo.alreadyConfirmed' : 'photo.saved')}
        </h2>
        <p className="text-muted-foreground text-sm">
          {t('photo.result', {
            created: done.createdVariantIds.length,
            received: done.receivedVariantIds.length,
          })}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild className={PILL}>
            <Link to="/stock" search={{ tab: 'purchases' }}>
              {t('photo.seePurchases')}
            </Link>
          </Button>
          <Button variant="secondary" className={PILL} onClick={onClose}>
            {t('photo.sendAnother')}
          </Button>
        </div>
      </Panel>
    )
  }

  const included = lines.filter(line => line.include)

  async function onConfirm() {
    setProblem(null)
    const needsPrice = included
      .filter(line => !line.match && !((parseDecimal(line.price, 2) ?? 0) >= 1))
      .map(line => line.lineId)
    setMissing(needsPrice)
    if (needsPrice.length > 0) return

    const body: ConfirmAiDraftMutationRequest = {
      supplierId: payload.supplierMatch?.id ?? null,
      invoiceNumber: invoice.trim() === '' ? null : invoice.trim(),
      lines: lines.map(line => {
        const quantityMilli = parseDecimal(line.quantity, 3) ?? 0
        const unitCostCents = parseDecimal(line.cost, 2) ?? 0
        if (!line.include) {
          return {
            lineId: line.lineId,
            include: false,
            quantityMilli: 0,
            unitCostCents: 0,
          }
        }
        return {
          lineId: line.lineId,
          include: true,
          variantId: line.match?.variantId ?? null,
          ...(line.name.trim() !== '' && { name: line.name.trim() }),
          unit: line.unit,
          barcode: line.barcode.trim() || null,
          size: line.size.trim() || null,
          color: line.color.trim() || null,
          quantityMilli,
          unitCostCents,
          ...(!line.match && {
            priceCents: parseDecimal(line.price, 2) ?? null,
          }),
        }
      }),
    }
    try {
      const res = await confirm.mutateAsync({ draftId, data: body })
      setDone(res.data)
    } catch (error) {
      setProblem(error)
      // A refused confirmation keeps what was typed: nothing is lost.
      void apiProblem(error)
    }
  }

  const warnings = payload.warnings.filter(
    // The server sentence for this is shown as the highlighted total below.
    warning =>
      !/does not match the invoice total|soma dos itens não bate/i.test(
        warning,
      ),
  )

  return (
    <div className="grid gap-4" data-testid="draft-review">
      <Panel className="grid gap-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid gap-0.5">
            <h2 className="font-semibold text-sm">
              {t(`photo.documentType.${payload.documentType}`)}
            </h2>
            <p className="text-muted-foreground text-xs">
              {payload.supplierMatch
                ? t('photo.supplierKnown', { name: payload.supplierMatch.name })
                : payload.supplierName
                  ? t('photo.supplierNew', { name: payload.supplierName })
                  : t('photo.supplierNone')}
            </p>
          </div>
          <div className="grid gap-1 text-xs">
            <span className="text-muted-foreground">
              {t('photo.invoiceNumber')}
            </span>
            <Input
              aria-label={t('photo.invoiceNumber')}
              value={invoice}
              maxLength={60}
              onChange={event => setInvoice(event.target.value)}
              className="w-44"
            />
          </div>
        </div>
        {(payload.invoiceTotalCents !== null ||
          payload.itemsTotalCents !== null) && (
          <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
            {payload.invoiceTotalCents !== null && (
              <div className="flex gap-2">
                <dt className="text-muted-foreground">
                  {t('photo.invoiceTotal')}
                </dt>
                <dd>
                  <Money cents={payload.invoiceTotalCents} />
                </dd>
              </div>
            )}
            {payload.itemsTotalCents !== null && (
              <div className="flex gap-2">
                <dt className="text-muted-foreground">
                  {t('photo.itemsTotal')}
                </dt>
                <dd>
                  <Money cents={payload.itemsTotalCents} />
                </dd>
              </div>
            )}
          </dl>
        )}
        {payload.totalMatches === false && (
          <p
            role="alert"
            data-testid="total-mismatch"
            className="flex items-start gap-2 rounded-md border border-warning/50 p-3 text-sm text-warning"
          >
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            {t('photo.totalMismatch')}
          </p>
        )}
        {warnings.length > 0 && (
          <ul className="list-disc pl-5 text-muted-foreground text-xs">
            {warnings.map(warning => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        )}
        <p className="text-muted-foreground text-xs">
          {t('photo.nothingSaved')}
        </p>
      </Panel>

      <ul className="grid gap-3" aria-label={t('photo.lines')}>
        {lines.map(line => {
          const flagged = line.needsReview.length > 0
          const noPrice = missing.includes(line.lineId)
          return (
            <li
              key={line.lineId}
              data-testid="draft-line"
              data-review={flagged ? 'true' : undefined}
              className={cn(
                'grid gap-3 rounded-lg border bg-card p-3 md:grid-cols-[auto_minmax(0,2fr)_repeat(3,minmax(0,1fr))] md:items-end',
                flagged ? 'border-warning/60' : 'border-border',
                !line.include && 'opacity-60',
              )}
            >
              <label className="flex items-center gap-2 text-sm md:pb-2.5">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={line.include}
                  onChange={event =>
                    patch(line.lineId, { include: event.target.checked })
                  }
                />
                <span className="md:sr-only">{t('photo.include')}</span>
              </label>
              <div className="grid gap-1.5">
                <Field label={t('photo.name')}>
                  <Input
                    aria-label={t('photo.name')}
                    value={line.name}
                    maxLength={120}
                    disabled={!line.include || !!line.match}
                    onChange={event =>
                      patch(line.lineId, { name: event.target.value })
                    }
                  />
                </Field>
                <p className="flex flex-wrap items-center gap-2 text-xs">
                  <span
                    data-testid="line-kind"
                    className="rounded-full border border-border px-2 py-0.5"
                  >
                    {line.match ? t('photo.existing') : t('photo.new')}
                  </span>
                  {line.match && (
                    <span className="text-muted-foreground">
                      {line.match.productName} · {line.match.variantName}
                    </span>
                  )}
                  {flagged && (
                    <span className="text-warning">
                      {t('photo.review', {
                        fields: line.needsReview
                          .map(field => t(`photo.fields.${field}`, field))
                          .join(', '),
                      })}
                    </span>
                  )}
                </p>
              </div>
              <Field label={t('photo.quantity')}>
                <Input
                  aria-label={t('photo.quantity')}
                  inputMode="decimal"
                  value={line.quantity}
                  disabled={!line.include}
                  onChange={event =>
                    patch(line.lineId, { quantity: event.target.value })
                  }
                  aria-invalid={parseDecimal(line.quantity, 3) === undefined}
                />
              </Field>
              <Field label={t('photo.unitCost')}>
                <Input
                  aria-label={t('photo.unitCost')}
                  inputMode="decimal"
                  value={line.cost}
                  disabled={!line.include}
                  onChange={event =>
                    patch(line.lineId, { cost: event.target.value })
                  }
                  aria-invalid={parseDecimal(line.cost, 2) === undefined}
                />
              </Field>
              {line.match ? (
                <div className="hidden md:block" />
              ) : (
                <Field label={t('photo.price')}>
                  <Input
                    aria-label={t('photo.price')}
                    inputMode="decimal"
                    value={line.price}
                    disabled={!line.include}
                    placeholder={t('photo.pricePlaceholder')}
                    onChange={event =>
                      patch(line.lineId, { price: event.target.value })
                    }
                    aria-invalid={noPrice}
                  />
                  {noPrice && (
                    <span role="alert" className="text-destructive text-xs">
                      {t('errors.priceRequired')}
                    </span>
                  )}
                </Field>
              )}
            </li>
          )
        })}
      </ul>

      {problem !== null && <AiErrorNote error={problem} />}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          className={PILL}
          disabled={included.length === 0 || confirm.isPending}
          onClick={() => void onConfirm()}
        >
          {confirm.isPending ? t('photo.confirming') : t('photo.confirm')}
        </Button>
        <Button
          variant="secondary"
          className={PILL}
          disabled={confirm.isPending || discard.isPending}
          onClick={() => discard.mutate({ draftId }, { onSettled: onClose })}
        >
          {t('photo.discard')}
        </Button>
        <NoWrap className="text-muted-foreground text-xs">
          {t('photo.included', { count: included.length, total: lines.length })}
        </NoWrap>
      </div>
    </div>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 text-xs">
      <span className="text-muted-foreground">{label}</span>
      {children}
    </div>
  )
}
