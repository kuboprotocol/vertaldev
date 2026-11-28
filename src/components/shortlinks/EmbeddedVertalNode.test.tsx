import { describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'

vi.mock('@/lib/vertalNodeEmbedded', () => ({ getEmbeddedNodeBridge: () => null }))
vi.mock('@/components/shortlinks/VertalNodeCard', () => ({ default: () => <div data-testid="card" /> }))

import EmbeddedVertalNode from './EmbeddedVertalNode'

describe('EmbeddedVertalNode', () => {
  it('não aparece sem a ponte do SDK embutido (web, iOS ou flag desligado)', () => {
    const { container } = render(<EmbeddedVertalNode />)
    expect(container.innerHTML).toBe('')
  })
})
