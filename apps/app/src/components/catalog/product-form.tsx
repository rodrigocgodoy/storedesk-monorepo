import { zodResolver } from '@hookform/resolvers/zod'
import {
  useArchiveProduct,
  useGenerateBarcode,
  useListCategories,
  useListSuppliers,
  useRestoreProduct,
} from '@repo/api-client/hooks'
import { Button } from '@repo/ui/components/button'
import { Field, FieldError, FieldLabel } from '@repo/ui/components/field'
import { Input } from '@repo/ui/components/input'
import { NativeSelect } from '@repo/ui/components/native-select'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { ChevronLeft, Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { MoneyInput } from '@/components/decimal-input'
import { Page, PageHead, Panel, PILL, Tag } from '@/components/page'
import { apiProblem, errorMessage } from '@/lib/api-error'
import { findBarcodeOwner } from '@/lib/barcode'
import {
  fetchSuggestion,
  firstCode,
  type Suggestion,
  suggestedName,
  suggestionError,
} from '@/lib/barcode-suggestion'
import { formatCents, margin } from '@/lib/money'
import { useStoreRole } from '@/lib/use-store-role'
import {
  axisValues,
  BARCODE_PATTERN,
  parseBarcodes,
  type VariantRow,
} from '@/lib/variant-grid'
import { openConfirm, openCreateCategory } from '@/stores/modals/open-modals'
import { PhotoInput } from './photo-input'
import {
  liveVariants,
  type ProductDetail,
  type ProductValues,
  productSchema,
  toValues,
} from './product-values'
import { fetchProduct, type PendingPhotos, saveProduct } from './save-product'
import { type Lookup, SuggestionNotice } from './suggestion-notice'
import { PhotoError } from './upload-photo'
import { VariantGrid } from './variant-grid'

export function ProductForm({
  product,
  barcode,
}: {
  product?: ProductDetail
  /** Scanned on the list: goes on the first variant of a new product. */
  barcode?: string
}) {
  const { t } = useTranslation('backoffice')
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const categories = useListCategories()
  const suppliers = useListSuppliers({ pageSize: 100 })
  const archive = useArchiveProduct()
  const restore = useRestoreProduct()
  const generate = useGenerateBarcode()
  const { canManage } = useStoreRole()
  const [photos, setPhotos] = useState<PendingPhotos>({})
  const [lookup, setLookup] = useState<Lookup | null>(null)
  const lookupId = useRef(0)
  const autoLookedUp = useRef(false)

  // Codes another variant holds, by row; `text` drops the message once edited.
  const [taken, setTaken] = useState<
    Record<string, { text: string; message: string }>
  >({})

  const form = useForm<ProductValues>({
    resolver: zodResolver(productSchema),
    defaultValues: toValues(product, barcode),
  })
  const [name, unit, priceCents, costCents, rows] = useWatch({
    control: form.control,
    name: ['name', 'unit', 'priceCents', 'costCents', 'variants'],
  })

  const archived = !!product?.archivedAt
  const current = product ? liveVariants(product) : []
  const colors = axisValues(rows, 'color')
  const profit =
    priceCents === null ? undefined : margin(priceCents, costCents ?? undefined)

  const pick = (slot: string) => (file: File) =>
    setPhotos(previous => ({ ...previous, [slot]: file }))

  /** A picked file is dropped; otherwise the stored photo is marked to go. */
  const clear = (slot: string) => () =>
    setPhotos(previous => {
      if (!previous[slot]) return { ...previous, [slot]: null }
      const { [slot]: _dropped, ...rest } = previous
      return rest
    })

  const pendingRowPhoto = (row: VariantRow) =>
    `row:${row.key}` in photos
      ? photos[`row:${row.key}`]
      : photos[`color:${row.color}`]

  function photoMessage(error: unknown): string {
    if (apiProblem(error).status === 503) return t('form.photos.noStorage')
    if (error instanceof PhotoError) return t(`form.photos.${error.reason}`)
    return errorMessage(error, t('form.photos.upload'))
  }

  /** Puts the suggested name in; a name the user typed is only replaced if they agree. */
  async function applyName(suggestion: Suggestion) {
    const next = suggestedName(suggestion)
    const typed = form.getValues('name').trim()
    if (typed.toLowerCase() === next.toLowerCase()) return
    if (typed) {
      const replace = await openConfirm({
        title: t('form.suggest.replaceTitle'),
        description: t('form.suggest.replaceDescription', {
          current: typed,
          suggested: next,
        }),
        confirmLabel: t('form.suggest.replaceConfirm'),
      })
      if (!replace) return
    }
    form.setValue('name', next, { shouldDirty: true, shouldValidate: true })
  }

  async function fillFromBarcode(code = firstCode(form.getValues('variants'))) {
    if (!code) return setLookup({ kind: 'error', key: 'needCode' })
    const id = ++lookupId.current
    setLookup({ kind: 'loading', code })
    try {
      const suggestion = await fetchSuggestion(code)
      if (id !== lookupId.current) return
      setLookup({ kind: 'ok', data: suggestion })
      await applyName(suggestion)
    } catch (error) {
      if (id !== lookupId.current) return
      setLookup({ kind: 'error', key: suggestionError(error) })
    }
  }

  // A new product opened from "add by barcode" looks the scanned code up once.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per opened form
  useEffect(() => {
    if (!barcode || product || !canManage || autoLookedUp.current) return
    autoLookedUp.current = true
    fillFromBarcode(barcode)
  }, [canManage])

  /** Saved variants that have no code yet: the only ones that can get one. */
  const withoutCode = canManage
    ? rows.filter(
        row =>
          row.variantId &&
          !row.barcodes.trim() &&
          current.find(v => v.id === row.variantId)?.barcodes.length === 0,
      )
    : []

  async function generateCodes() {
    const codes = new Map<string, string>()
    let failure: unknown
    for (const row of withoutCode) {
      try {
        const { data } = await generate.mutateAsync({
          variantId: row.variantId as string,
        })
        const code = data.variants.find(v => v.id === row.variantId)
          ?.barcodes[0]?.code
        if (code) codes.set(row.key, code)
      } catch (error) {
        failure = error
        break
      }
    }
    // Only the code field of those rows changes: the rest of the form is kept.
    const adopt = (found: Map<string, string>) =>
      form.setValue(
        'variants',
        form
          .getValues('variants')
          .map(row =>
            found.has(row.key) && !row.barcodes.trim()
              ? { ...row, barcodes: found.get(row.key) as string }
              : row,
          ),
      )
    adopt(codes)
    if (failure && product) {
      // 409: another session gave the variant a code meanwhile. Show what is stored.
      if (apiProblem(failure).status === 409) {
        const saved = liveVariants(await fetchProduct(product.id))
        adopt(
          new Map(
            rows.flatMap(row => {
              const code = saved.find(v => v.id === row.variantId)?.barcodes[0]
              return code ? [[row.key, code.code] as const] : []
            }),
          ),
        )
      }
      toast.error(errorMessage(failure, t('form.generate.failed')))
    }
    if (codes.size)
      toast.success(t('form.generate.done', { count: codes.size }))
    await queryClient.invalidateQueries()
  }

  async function checkBarcodes(row: VariantRow) {
    for (const code of parseBarcodes(row.barcodes)) {
      if (!BARCODE_PATTERN.test(code)) continue
      // A failed lookup is not an error here: saving still validates.
      const owner = await findBarcodeOwner(code).catch(() => null)
      if (owner && owner.variantId !== row.variantId) {
        const message = t('form.errors.barcodeTaken', {
          code,
          product: owner.productName,
        })
        setTaken(previous => ({
          ...previous,
          [row.key]: { text: row.barcodes, message },
        }))
        return
      }
    }
  }

  const onSubmit = form.handleSubmit(async values => {
    try {
      const { productId, photoError } = await saveProduct({
        values,
        product,
        photos,
        onCreated: (key, variantId) =>
          form.setValue(
            'variants',
            form
              .getValues('variants')
              .map(row => (row.key === key ? { ...row, variantId } : row)),
          ),
      })
      await queryClient.invalidateQueries()
      setPhotos({})
      if (photoError) {
        toast.warning(t('form.savedWithoutPhotos'), {
          description: photoMessage(photoError),
          duration: 10_000,
        })
      } else {
        toast.success(t('form.saved'))
      }
      if (product) form.reset(toValues(await fetchProduct(productId)))
      else {
        navigate({ to: '/products/$productId', params: { productId } })
      }
    } catch (error) {
      // Part of an edit may already be stored: reload what the API has.
      await queryClient.invalidateQueries()
      toast.error(errorMessage(error, t('state.saveError')))
      if (apiProblem(error).status === 409) {
        await Promise.all(form.getValues('variants').map(checkBarcodes))
      }
    }
  })

  async function toggleArchive() {
    if (!product) return
    if (!archived) {
      const confirmed = await openConfirm({
        title: t('form.archive.title'),
        description: t('form.archive.description'),
        confirmLabel: t('form.archive.confirm'),
      })
      if (!confirmed) return
    }
    try {
      const action = archived ? restore : archive
      await action.mutateAsync({ productId: product.id })
      await queryClient.invalidateQueries()
      form.reset(toValues(await fetchProduct(product.id)))
      toast.success(t(archived ? 'form.restored' : 'form.archived'))
    } catch (error) {
      toast.error(errorMessage(error, t('state.saveError')))
    }
  }

  const errors = form.formState.errors
  const rowErrors = Object.fromEntries(
    rows.map((row, index) => {
      const message = errors.variants?.[index]?.message
      const conflict = taken[row.key]
      return [
        row.key,
        message
          ? t(message as 'form.errors.sku')
          : conflict?.text === row.barcodes
            ? conflict.message
            : undefined,
      ]
    }),
  )
  const translated = (error?: { message?: string }) =>
    error?.message
      ? [{ message: t(error.message as 'form.errors.name') }]
      : undefined

  return (
    <Page>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <PageHead
          back={
            <Link
              to="/products"
              className="inline-flex items-center gap-1 text-muted-foreground text-xs hover:text-foreground"
            >
              <ChevronLeft aria-hidden className="size-3.5" />
              {t('products.title')}
            </Link>
          }
          title={product ? product.name : t('form.newTitle')}
          subtitle={
            archived && <Tag tone="muted">{t('products.archived')}</Tag>
          }
        >
          {product && (
            <Button
              type="button"
              variant="ghost"
              className={PILL}
              onClick={toggleArchive}
              disabled={archive.isPending || restore.isPending}
            >
              {t(archived ? 'form.restore' : 'form.archive.action')}
            </Button>
          )}
          {!archived && (
            <>
              <Button
                type="button"
                variant="secondary"
                className={PILL}
                onClick={() => {
                  setPhotos({})
                  if (product) form.reset(toValues(product))
                  else navigate({ to: '/products' })
                }}
              >
                {t('form.discard')}
              </Button>
              <Button
                type="submit"
                className={PILL}
                disabled={form.formState.isSubmitting}
              >
                {t(form.formState.isSubmitting ? 'form.saving' : 'form.save')}
              </Button>
            </>
          )}
        </PageHead>

        <fieldset disabled={archived} className="flex min-w-0 flex-col gap-4">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
            <Panel className="grid content-start gap-4 p-4 sm:grid-cols-2">
              <Controller
                control={form.control}
                name="name"
                render={({ field, fieldState }) => (
                  <Field
                    data-invalid={fieldState.invalid}
                    className="sm:col-span-2"
                  >
                    <FieldLabel htmlFor="product-name">
                      {t('form.name')}
                    </FieldLabel>
                    <Input
                      {...field}
                      id="product-name"
                      maxLength={200}
                      aria-invalid={fieldState.invalid}
                    />
                    <FieldError errors={translated(fieldState.error)} />
                  </Field>
                )}
              />
              {lookup && <SuggestionNotice lookup={lookup} />}
              <Controller
                control={form.control}
                name="categoryId"
                render={({ field }) => (
                  <Field>
                    <FieldLabel htmlFor="product-category">
                      {t('products.columns.category')}
                    </FieldLabel>
                    <div className="flex gap-2">
                      <NativeSelect {...field} id="product-category">
                        <option value="">{t('form.noCategory')}</option>
                        {categories.data?.data.items.map(category => (
                          <option key={category.id} value={category.id}>
                            {category.name}
                          </option>
                        ))}
                      </NativeSelect>
                      <Button
                        type="button"
                        variant="secondary"
                        size="icon"
                        className="press shrink-0"
                        aria-label={t('category.title')}
                        onClick={async () =>
                          field.onChange(await openCreateCategory())
                        }
                      >
                        <Plus aria-hidden className="size-4" />
                      </Button>
                    </div>
                  </Field>
                )}
              />
              <Controller
                control={form.control}
                name="supplierId"
                render={({ field }) => (
                  <Field>
                    <FieldLabel htmlFor="product-supplier">
                      {t('products.columns.supplier')}
                    </FieldLabel>
                    <NativeSelect {...field} id="product-supplier">
                      <option value="">{t('form.noSupplier')}</option>
                      {suppliers.data?.data.items.map(supplier => (
                        <option key={supplier.id} value={supplier.id}>
                          {supplier.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                )}
              />
              <Controller
                control={form.control}
                name="priceCents"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor="product-price">
                      {t('form.price')}
                    </FieldLabel>
                    <MoneyInput
                      id="product-price"
                      placeholder="R$ 0,00"
                      ref={field.ref}
                      value={field.value}
                      onValueChange={field.onChange}
                      onBlur={field.onBlur}
                      aria-invalid={fieldState.invalid}
                    />
                    <FieldError errors={translated(fieldState.error)} />
                  </Field>
                )}
              />
              <Controller
                control={form.control}
                name="costCents"
                render={({ field }) => (
                  <Field>
                    <FieldLabel htmlFor="product-cost">
                      {t('form.cost')}
                    </FieldLabel>
                    <MoneyInput
                      id="product-cost"
                      placeholder="R$ 0,00"
                      value={field.value}
                      onValueChange={field.onChange}
                    />
                  </Field>
                )}
              />
              <Controller
                control={form.control}
                name="unit"
                render={({ field }) => (
                  <Field>
                    <FieldLabel htmlFor="product-unit">
                      {t('form.unit')}
                    </FieldLabel>
                    <NativeSelect
                      {...field}
                      id="product-unit"
                      disabled={!!product}
                    >
                      <option value="UNIT">{t('form.units.UNIT')}</option>
                      <option value="KG">{t('form.units.KG')}</option>
                    </NativeSelect>
                  </Field>
                )}
              />
              <div className="flex flex-col gap-1">
                <span className="text-muted-foreground text-xs">
                  {t(unit === 'KG' ? 'form.profitKg' : 'form.profit')}
                </span>
                <span className="font-[650] text-primary text-xl">
                  {profit ? formatCents(profit.profitCents) : '—'}
                </span>
                {profit?.percent != null && (
                  <span className="text-muted-foreground text-xs">
                    {t('form.marginPercent', { percent: profit.percent })}
                  </span>
                )}
              </div>
            </Panel>

            <Panel className="flex flex-col gap-3 p-4">
              <h2 className="font-[640] text-md">{t('form.photos.title')}</h2>
              <p className="text-muted-foreground text-xs">
                {t('form.photos.hint')}
              </p>
              <div className="flex flex-wrap gap-3">
                {[
                  {
                    slot: 'main',
                    label: t('form.photos.main'),
                    url: product?.imageUrl,
                  },
                  ...colors.map(color => ({
                    slot: `color:${color}`,
                    label: color,
                    url: current.find(
                      v => v.attributes?.color === color && v.imageUrl,
                    )?.imageUrl,
                  })),
                ].map(({ slot, label, url }) => (
                  <span key={slot} className="flex w-20 flex-col gap-1">
                    <PhotoInput
                      label={label}
                      current={url}
                      file={photos[slot]}
                      onPick={pick(slot)}
                      onClear={clear(slot)}
                      className="size-20"
                    />
                    <span className="truncate text-center text-muted-foreground text-xs">
                      {label}
                    </span>
                  </span>
                ))}
              </div>
            </Panel>
          </div>

          <Panel className="pt-4 pb-1">
            <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
              <h2 className="mr-auto font-[640] text-md">
                {t('form.variants')}
              </h2>
              {canManage && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="rounded-full"
                    disabled={lookup?.kind === 'loading'}
                    onClick={() => fillFromBarcode()}
                  >
                    {t('form.fillFromBarcode')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="rounded-full"
                    disabled={withoutCode.length === 0 || generate.isPending}
                    title={
                      withoutCode.length === 0
                        ? t('form.generate.hint')
                        : undefined
                    }
                    onClick={generateCodes}
                  >
                    {t('form.internalCode')}
                  </Button>
                </>
              )}
            </div>
            <Controller
              control={form.control}
              name="variants"
              render={({ field }) => (
                <VariantGrid
                  rows={field.value}
                  onChange={field.onChange}
                  productName={name}
                  priceCents={priceCents}
                  costCents={costCents}
                  unit={unit}
                  errors={rowErrors}
                  onBarcodeCommit={checkBarcodes}
                  balances={
                    new Map(current.map(v => [v.id, v.quantityMilli] as const))
                  }
                  confirmRemoval={() =>
                    openConfirm({
                      title: t('form.removeVariant.title'),
                      description: t('form.removeVariant.description'),
                      confirmLabel: t('form.removeVariant.confirm'),
                    })
                  }
                  renderPhoto={row => (
                    <PhotoInput
                      label={
                        [row.color, row.size].filter(Boolean).join(' ') ||
                        t('form.grid.single')
                      }
                      current={
                        current.find(v => v.id === row.variantId)?.imageUrl
                      }
                      file={pendingRowPhoto(row)}
                      onPick={pick(`row:${row.key}`)}
                      onClear={clear(`row:${row.key}`)}
                      className="size-9"
                    />
                  )}
                />
              )}
            />
          </Panel>
        </fieldset>
      </form>
    </Page>
  )
}
