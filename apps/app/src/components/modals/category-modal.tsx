import NiceModal, { useModal } from '@ebay/nice-modal-react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useCreateCategory } from '@repo/api-client/hooks'
import { Button } from '@repo/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog'
import { Field, FieldError, FieldLabel } from '@repo/ui/components/field'
import { Input } from '@repo/ui/components/input'
import { useQueryClient } from '@tanstack/react-query'
import { Controller, useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { errorMessage } from '@/lib/api-error'

export const MODAL_ID = 'create-category'

const schema = z.object({
  name: z.string().trim().min(1, 'category.required').max(100),
})

/** Resolves with the id of the new category. */
export const CategoryModal = NiceModal.create(() => {
  const modal = useModal()
  const { t } = useTranslation('backoffice')
  const queryClient = useQueryClient()
  const create = useCreateCategory()
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { name: '' },
  })

  const onSubmit = form.handleSubmit(async ({ name }) => {
    try {
      const { data } = await create.mutateAsync({ data: { name } })
      await queryClient.invalidateQueries()
      modal.resolve(data.id)
      modal.remove()
    } catch (error) {
      form.setError('name', {
        message: errorMessage(error, t('state.saveError')),
      })
    }
  })

  return (
    <Dialog open={modal.visible} onOpenChange={open => !open && modal.remove()}>
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('category.title')}</DialogTitle>
          <DialogDescription>{t('category.description')}</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={event => {
            // The dialog lives inside the product form's React tree.
            event.stopPropagation()
            onSubmit(event)
          }}
          className="flex flex-col gap-4"
        >
          <Controller
            control={form.control}
            name="name"
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor="category-name">
                  {t('category.name')}
                </FieldLabel>
                <Input
                  {...field}
                  id="category-name"
                  autoFocus
                  aria-invalid={fieldState.invalid}
                />
                <FieldError
                  errors={[
                    fieldState.error && {
                      message:
                        fieldState.error.message === 'category.required'
                          ? t('category.required')
                          : fieldState.error.message,
                    },
                  ]}
                />
              </Field>
            )}
          />
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              className="press rounded-full"
              onClick={() => modal.remove()}
            >
              {t('actions.cancel')}
            </Button>
            <Button
              type="submit"
              className="press rounded-full"
              disabled={form.formState.isSubmitting}
            >
              {t('category.create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
})
