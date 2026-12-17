import { expect, type Page } from '@playwright/test'

// The test server only builds offline fixtures. Report the stage and sanitized UI
// error at the point of failure instead of waiting on a navigation that cannot occur.
export async function waitForLocalPreview(page: Page) {
  const progress = page.locator('.work-steps li')
  const failure = page.getByRole('heading', {
    name: /制作を完了できませんでした|制作情報を開けませんでした/,
  })
  const ready = page.getByRole('button', { name: 'プレイする', exact: true })
  try {
    await expect(ready.or(failure)).toBeVisible({ timeout: 30000 })
  } catch (error) {
    const steps = await progress.evaluateAll((items) => items.map((item) => item.className))
    throw new Error('Local preview not ready. Build steps ' + JSON.stringify(steps), { cause: error })
  }
  if (await failure.isVisible()) {
    const detail = await page
      .locator('.work-panel p.muted,.empty p')
      .first()
      .textContent({ timeout: 1500 })
      .catch(() => '')
    throw new Error('Local preview failed. ' + detail)
  }
  await expect(page).toHaveURL(/\/preview\/[a-f0-9]{24}\/[a-f0-9]{40}$/)
}
