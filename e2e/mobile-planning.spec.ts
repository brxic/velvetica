import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('velvetia.guide-seen.v1', 'true'))
  if (process.env.VELVETIA_LIVE_MAP !== '1') await page.route('**/styles/ch.swisstopo.lightbasemap.vt/style.json', (route) => route.fulfill({ json: { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#fafafa' } }] } }))
  await page.goto('/')
})

test('mobile sheet minimises by drag, keeps inputs and scroll position, and leaves the map usable', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'Mobile sheet only')
  const panel = page.locator('#planner-controls')
  const scroll = page.locator('.planner-scroll')
  await page.getByRole('button', { name: 'Von A nach B', exact: true }).click()
  await scroll.evaluate((el) => { el.scrollTop = 180 })
  const originalScroll = await scroll.evaluate((el) => el.scrollTop)
  const head = page.locator('.planner-sheet-head')
  const before = await head.boundingBox()
  await scroll.evaluate((el) => { el.scrollTop = 240 })
  expect((await head.boundingBox())!.y).toBe(before!.y)
  expect(await page.locator('.planner-scroll-frame').evaluate((el) => getComputedStyle(el).paddingTop)).toBe('0px')
  const handle = page.getByRole('button', { name: 'Planung minimieren' })
  const bounds = (await handle.boundingBox())!
  await page.mouse.move(bounds.x + 40, bounds.y + 30)
  await page.mouse.down()
  await page.mouse.move(bounds.x + 40, bounds.y + 130, { steps: 6 })
  await page.mouse.up()
  await expect(panel).toHaveClass(/is-peek/)
  expect((await panel.boundingBox())!.height).toBeLessThanOrEqual(66)
  await expect(scroll).toHaveAttribute('inert', '')
  const canvas = page.locator('.maplibregl-canvas')
  await expect(canvas).toBeVisible()
  await page.mouse.move(210, 220)
  await page.mouse.wheel(0, -150)
  await expect(panel).toHaveClass(/is-peek/)
  await page.screenshot({ path: info.outputPath('planning-map-peek.png') })
  await page.getByRole('button', { name: 'Planung aufklappen' }).click()
  await expect(panel).not.toHaveClass(/is-peek/)
  expect(await scroll.evaluate((el) => el.scrollTop)).toBeGreaterThanOrEqual(originalScroll)
  await expect(page.getByRole('combobox', { name: 'Zielort suchen' })).toHaveCount(1)
  await page.getByRole('button', { name: 'Planung minimieren', exact: true }).click()
  await expect(panel).toHaveClass(/is-peek/)
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click()
  await expect(panel).not.toHaveClass(/is-peek/)
  // Also exercise native touch pointer capture, not just mouse emulation.
  const touch = await page.context().newCDPSession(page)
  const grip = (await handle.boundingBox())!
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: grip.x + 40, y: grip.y + 25 }] })
  for (const distance of [15, 35, 65, 90]) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: grip.x + 40, y: grip.y + 25 + distance }] })
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(panel).toHaveClass(/is-peek/)
  await touch.detach()
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click()
  // A desktop resize must not leave the form inert after minimising on mobile.
  await page.getByRole('button', { name: 'Planung minimieren', exact: true }).click()
  await page.setViewportSize({ width: 1440, height: 1000 })
  await expect(scroll).not.toHaveAttribute('inert', '')
  await expect(page.getByRole('button', { name: 'Von A nach B', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('small mobile header keeps branding and primary actions; secondary settings use the menu', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'Mobile navigation only')
  await page.setViewportSize({ width: 320, height: 667 })
  await expect(page.locator('.brand-wordmark')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Dunkles Design', exact: true })).toBeVisible()
  for (const selector of ['.brand', '.account-button', '.mobile-saved-button', '.desktop-setting']) {
    for (const element of await page.locator(selector).all()) {
      const box = (await element.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(320)
    }
  }
  await expect(page.getByRole('button', { name: 'So funktioniert’s' })).toBeVisible()
  await page.getByRole('button', { name: 'Dunkles Design' }).click()
  await expect(page.locator('.app-shell')).toHaveClass(/theme-dark/)
  await page.screenshot({ path: info.outputPath('mobile-menu-dark.png') })
  await page.getByRole('button', { name: 'Sprache wechseln' }).click()
  await expect(page.getByRole('button', { name: 'Switch language' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Your next ride' })).toBeVisible()
})

test('supplies can be chosen before planning and only query the resulting route', async ({ page }) => {
  const requests: string[][] = []
  await page.route('**/api/pois/nearby', (route) => {
    requests.push(route.request().postDataJSON().categories)
    return route.fulfill({ json: { pois: [], truncated: false, corridorM: 500, source: { regionId: 'ch', snapshotAt: '2026-08-14T20:21:03Z', importedAt: '2026-10-18T12:00:00Z' } } })
  })
  await page.getByLabel('Verpflegung auf der Karte').check()
  await expect(page.getByText('Wird nach der Routenberechnung angezeigt.')).toBeVisible()
  const supplies = page.getByRole('region', { name: 'Verpflegung', exact: true })
  await supplies.getByRole('button', { name: 'Lebensmittel', exact: true }).click()
  expect(requests).toEqual([])
  await page.route('**/api/places/search?**', (route) => route.fulfill({ json: { results: [{ label: 'Bern, Schweiz', coordinate: [7.4474, 46.948] }] } }))
  await page.getByRole('combobox', { name: 'Startort suchen' }).fill('Bern')
  await page.getByRole('option', { name: 'Bern, Schweiz', exact: true }).click()
  await page.getByRole('button', { name: 'Route planen', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Routenname', exact: true })).toBeVisible()
  await expect.poll(() => requests.length).toBe(1)
  expect(requests[0]).toEqual(['water', 'food'])
  await page.getByRole('button', { name: 'Weitere Routenaktionen' }).click(); await page.getByRole('menuitem', { name: 'Planungseinstellungen' }).click()
  await page.getByRole('button', { name: 'Orte und Zwischenstopps ansehen' }).click()
  await expect(page.getByRole('region', { name: 'Versorgung entlang der Route' })).toBeVisible()
})

test('elevation selection stays circular at every profile aspect ratio', async ({ page }, info) => {
  await page.getByLabel('GPX-Datei auswählen').setInputFiles('test-fixtures/bern-import.gpx')
  await page.getByRole('button', { name: 'Hinweis schliessen' }).click()
  const details = page.getByRole('button', { name: 'Details', exact: true })
  if (info.project.name === 'mobile') await details.click()
  const profile = page.getByRole('slider', { name: /Höhenprofil/ })
  await profile.press('Home')
  await profile.press('ArrowRight')
  const dot = page.locator('.elevation-cursor-dot')
  const box = (await dot.boundingBox())!
  expect(box.width).toBeCloseTo(box.height, 1)
  expect(box.width).toBe(9)
  if (process.env.VELVETIA_LIVE_MAP === '1') await page.waitForLoadState('networkidle')
  await page.screenshot({ path: info.outputPath('elevation-cursor-fixed.png') })
  if (info.project.name === 'desktop') await details.click()
  const expanded = page.getByRole('slider', { name: /Höhenprofil/ }).last()
  await expanded.press('End')
  const finalDot = (await page.locator('.elevation-cursor-dot').last().boundingBox())!
  expect(finalDot.width).toBeCloseTo(finalDot.height, 1)
})

test('mobile form remains reachable on small, landscape and keyboard-sized viewports', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'Mobile viewport cases only')
  await page.route('**/api/places/search?**', (route) => route.fulfill({ json: { results: [{ label: 'Bern, Schweiz', coordinate: [7.4474, 46.948] }] } }))
  await page.getByRole('combobox', { name: 'Startort suchen' }).fill('Bern')
  await page.getByRole('option', { name: 'Bern, Schweiz', exact: true }).click()
  for (const viewport of [{ width: 390, height: 667 }, { width: 800, height: 390 }, { width: 390, height: 420 }]) {
    await page.setViewportSize(viewport)
    const panel = page.locator('#planner-controls')
    const box = (await panel.boundingBox())!
    const header = (await page.locator('.topbar').boundingBox())!
    expect(box.y).toBeGreaterThanOrEqual(header.y + header.height)
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1)
    await expect(page.getByRole('combobox', { name: 'Startort suchen' })).toHaveValue('Bern, Schweiz')
    await page.getByRole('button', { name: 'Erweiterte Wünsche' }).click()
    const preference = page.getByRole('combobox', { name: 'Untergrund' })
    await preference.scrollIntoViewIfNeeded()
    await expect(preference).toBeVisible()
    const head = await page.locator('.planner-sheet-head').boundingBox()
    const expanded = (await panel.boundingBox())!
    expect(head!.y).toBeCloseTo(expanded.y + 1, 0)
    if (process.env.VELVETIA_LIVE_MAP === '1') await page.waitForLoadState('networkidle')
    await page.screenshot({ path: info.outputPath(`planning-${viewport.width}-${viewport.height}.png`) })
    await page.getByRole('button', { name: 'Erweiterte Wünsche' }).click()
    await page.getByRole('button', { name: 'Planung minimieren', exact: true }).click()
    const collapsed = (await panel.boundingBox())!
    expect(collapsed.height).toBeLessThanOrEqual(66)
    await page.getByRole('button', { name: 'Öffnen', exact: true }).click()
  }
})
