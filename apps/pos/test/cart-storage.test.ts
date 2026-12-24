import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { useCart } from '@/hooks/use-cart'
import type { CartLine } from '@/lib/cart'
import {
  cartStorageKey,
  loadCart,
  pruneOldCarts,
  saveCart,
} from '@/lib/cart-storage'

const key = cartStorageKey('store-1', 'session-1')

const line: CartLine = {
  variantId: 'v1',
  name: 'Camiseta',
  color: null,
  size: 'M',
  variantName: 'M',
  unit: 'UNIT',
  priceCents: 4990,
  stockMilli: 5000,
  quantityMilli: 2000,
  discountCents: 0,
  imageUrl: null,
}

beforeEach(() => localStorage.clear())

describe('cart storage', () => {
  it('keeps the cart and the sales on hold across a reload', () => {
    const first = renderHook(() => useCart(key))
    act(() => {
      first.result.current.dispatch({ type: 'add', line })
      first.result.current.dispatch({ type: 'hold' })
      first.result.current.dispatch({
        type: 'add',
        line: { ...line, variantId: 'v2' },
      })
    })
    first.unmount()

    const second = renderHook(() => useCart(key))
    expect(second.result.current.lines.map(item => item.variantId)).toEqual([
      'v2',
    ])
    expect(second.result.current.held).toHaveLength(1)
    expect(second.result.current.held[0]?.number).toBe(1)
    expect(second.result.current.nextNumber).toBe(2)
  })

  it('removes the entry once nothing is left to keep', () => {
    const { result } = renderHook(() => useCart(key))
    act(() => {
      result.current.dispatch({ type: 'add', line })
    })
    expect(localStorage.getItem(key)).not.toBeNull()
    act(() => {
      result.current.dispatch({ type: 'clear' })
    })
    expect(localStorage.getItem(key)).toBeNull()
  })

  it('starts empty on a broken or foreign value', () => {
    localStorage.setItem(key, '{not json')
    expect(loadCart(key).lines).toEqual([])
    localStorage.setItem(key, JSON.stringify({ lines: [{ variantId: 1 }] }))
    expect(loadCart(key).lines).toEqual([])
  })

  it('does not share a cart between cash sessions', () => {
    saveCart(key, {
      lines: [line],
      orderDiscountCents: 0,
      held: [],
      nextNumber: 1,
    })
    expect(loadCart(cartStorageKey('store-1', 'session-2')).lines).toEqual([])
  })
})

describe('pruneOldCarts', () => {
  it('drops carts of earlier sessions of the store and keeps the rest', () => {
    const old = cartStorageKey('store-1', 'session-0')
    const otherStore = cartStorageKey('store-2', 'session-9')
    localStorage.setItem(old, '{}')
    localStorage.setItem(key, '{}')
    localStorage.setItem(otherStore, '{}')
    localStorage.setItem('unrelated', '1')
    pruneOldCarts('store-1', key)
    expect(localStorage.getItem(old)).toBeNull()
    expect(localStorage.getItem(key)).toBe('{}')
    expect(localStorage.getItem(otherStore)).toBe('{}')
    expect(localStorage.getItem('unrelated')).toBe('1')
  })
})
