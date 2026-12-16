import { describe, expect, it, vi } from 'vitest'
import { retryFileOperation } from '../server/local'

describe('local file persistence', () => {
  it('retries temporary sharing violations without changing the write', async () => {
    const replace = vi
      .fn()
      .mockRejectedValueOnce({ code: 'EPERM' })
      .mockRejectedValueOnce({ code: 'EBUSY' })
      .mockRejectedValueOnce({ code: 'EACCES' })
      .mockResolvedValueOnce('saved')
    expect(await retryFileOperation(replace)).toBe('saved')
    expect(replace).toHaveBeenCalledTimes(4)
  })
  it('surfaces unrelated filesystem errors immediately', async () => {
    const replace = vi.fn().mockRejectedValue({ code: 'ENOSPC' })
    await expect(retryFileOperation(replace)).rejects.toMatchObject({ code: 'ENOSPC' })
    expect(replace).toHaveBeenCalledOnce()
  })
})
