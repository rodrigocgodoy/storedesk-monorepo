import NiceModal, { useModal } from '@ebay/nice-modal-react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useCreateSupplier, useUpdateSupplier } from '@repo/api-client/hooks'
import type { ListSuppliers200 } from '@repo/api-client/models'
import { Button } from '@repo/ui/components/button'
import { Field, FieldError, FieldLabel } from '@repo/ui/components/field'
import { Input } from '@repo/ui/components/input'
import { Textarea } from '@repo/ui/components/textarea'
import { useQueryClient } from '@tanstack/react-query'
import { Controller, useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { z } from 'zod'
import { SideSheet } from '@/components/side-sheet'
import { errorMessage } from '@/lib/api-error'

export const MODAL_ID = 'supplier'

export type Supplier = ListSuppliers200['items'][number]

const digits = (value: string) => value.replace(/\D/g, '')

const schema = z.object({
  name: z.string().trim().min(1, 'suppliers.errors.name').max(200),
  document: z
    .string()
    .refine(
      value => [0, 11, 14].includes(digits(value).length),
      'suppliers.errors.document',
    ),
  phone: z.string().max(30),
  email: z
    .string()
    .trim()
    .refine(
      value => value === '' || z.email().safeParse(value).success,
      'suppliers.errors.email',
    ),
  notes: z.string().max(1000),
  contactName: z.string().max(200),
  whatsapp: z
    .string()
    .refine(
      value => value === '' || /^\d{10,15}$/.test(digits(value)),
      'suppliers.errors.whatsapp',
    ),
  leadTimeDays: z
    .string()
    .trim()
    .refine(
      value =>
        value === '' ||
        (/^\d+$/.test(value) && Number(value) >= 0 && Number(value) <= 365),
      'suppliers.errors.leadTime',
    ),
})

type SupplierValues = z.infer<typeof schema>

export const SupplierModal = NiceModal.create(
  ({ supplier }: { supplier?: Supplier }) => {
    const modal = useModal()
    const { t } = useTranslation('backoffice')
    const queryClient = useQueryClient()
    const create = useCreateSupplier()
    const update = useUpdateSupplier()
    const form = useForm<SupplierValues>({
      resolver: zodResolver(schema),
      defaultValues: {
        name: supplier?.name ?? '',
        document: supplier?.document ?? '',
        phone: supplier?.phone ?? '',
        email: supplier?.email ?? '',
        notes: supplier?.notes ?? '',
        contactName: supplier?.contactName ?? '',
        whatsapp: supplier?.whatsapp ?? '',
        leadTimeDays: supplier?.leadTimeDays?.toString() ?? '',
      },
    })

    const onSubmit = form.handleSubmit(async values => {
      const data = {
        name: values.name.trim(),
        document: digits(values.document) || null,
        phone: values.phone.trim() || null,
        email: values.email || null,
        notes: values.notes.trim() || null,
        contactName: values.contactName.trim() || null,
        whatsapp: digits(values.whatsapp) || null,
        leadTimeDays: values.leadTimeDays ? Number(values.leadTimeDays) : null,
      }
      try {
        if (supplier) {
          await update.mutateAsync({ supplierId: supplier.id, data })
        } else {
          await create.mutateAsync({ data })
        }
        await queryClient.invalidateQueries()
        toast.success(t('suppliers.saved'))
        modal.remove()
      } catch (error) {
        form.setError('root', {
          message: errorMessage(error, t('state.saveError')),
        })
      }
    })

    const fields = [
      ['name', 'text'],
      ['document', 'text'],
      ['phone', 'tel'],
      ['email', 'email'],
      ['contactName', 'text'],
      ['whatsapp', 'tel'],
      ['leadTimeDays', 'text'],
    ] as const

    return (
      <SideSheet
        open={modal.visible}
        onClose={() => modal.remove()}
        title={t(supplier ? 'suppliers.edit' : 'suppliers.new')}
        description={t('suppliers.sheetDescription')}
      >
        <form
          onSubmit={onSubmit}
          noValidate
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5">
            {fields.map(([name, type]) => (
              <Controller
                key={name}
                control={form.control}
                name={name}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor={`supplier-${name}`}>
                      {t(`suppliers.fields.${name}`)}
                    </FieldLabel>
                    <Input
                      {...field}
                      id={`supplier-${name}`}
                      type={type}
                      inputMode={
                        name === 'leadTimeDays' ? 'numeric' : undefined
                      }
                      aria-invalid={fieldState.invalid}
                    />
                    <FieldError
                      errors={[
                        fieldState.error?.message
                          ? {
                              message: t(
                                fieldState.error
                                  .message as 'suppliers.errors.name',
                              ),
                            }
                          : undefined,
                      ]}
                    />
                  </Field>
                )}
              />
            ))}
            <Controller
              control={form.control}
              name="notes"
              render={({ field }) => (
                <Field>
                  <FieldLabel htmlFor="supplier-notes">
                    {t('suppliers.fields.notes')}
                  </FieldLabel>
                  <Textarea {...field} id="supplier-notes" maxLength={1000} />
                </Field>
              )}
            />
            <FieldError errors={[form.formState.errors.root]} />
          </div>
          <footer className="flex justify-end border-border border-t p-5">
            <Button
              type="submit"
              className="press h-[38px] rounded-full px-4"
              disabled={form.formState.isSubmitting}
            >
              {t('suppliers.save')}
            </Button>
          </footer>
        </form>
      </SideSheet>
    )
  },
)
