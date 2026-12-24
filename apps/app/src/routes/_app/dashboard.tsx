import { createFileRoute, redirect } from '@tanstack/react-router'

/** The old address of the home screen: kept for links and bookmarks. */
export const Route = createFileRoute('/_app/dashboard')({
  beforeLoad: () => {
    throw redirect({ to: '/' })
  },
})
