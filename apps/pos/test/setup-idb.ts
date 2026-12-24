import 'fake-indexeddb/auto'
import { configure } from '@testing-library/react'

// Under `pnpm test:db` every package runs at once; findBy/waitFor need room.
configure({ asyncUtilTimeout: 8_000 })
