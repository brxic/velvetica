import { test, expect, type Page } from '@playwright/test'

async function openPlanner(page: Page) {
  await page.addInitScript(() => localStorage.setItem('velvetia.guide-seen.v1', 'true'))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Deine nächste Tour' })).toBeVisible()
}

async function searchStart(page: Page) {
  await page.route('**/api/places/search?**', (route) => route.fulfill({ json: { results: [{ label: 'Basel, Schweiz', coordinate: [7.5886, 47.5596] }] } }))
  // Search's API shape is deliberately verified by choosing a rendered result.
  await page.getByRole('combobox', { name: 'Startort suchen' }).fill('Basel')
  await page.getByRole('option', { name: 'Basel, Schweiz', exact: true }).click()
}

test('GPX import → rename → local save → reopen → export; responsive details', async ({ page }, testInfo) => {
  await openPlanner(page)
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'GPX importieren' }).click()
  await (await chooser).setFiles('test-fixtures/bern-import.gpx')
  const name = page.getByRole('textbox', { name: 'Routenname', exact: true })
  await expect(name).toBeVisible()
  await name.fill('Meine Aare-Runde')
  await page.getByRole('button', { name: 'Route speichern', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('auf diesem Gerät')
  const details = page.getByRole('region', { name: 'Routenzusammenfassung' })
  const dimensions = await details.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth, height: el.getBoundingClientRect().height, screen: innerHeight }))
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.client + 1)
  expect(dimensions.height).toBeLessThanOrEqual(dimensions.screen - (testInfo.project.name === 'mobile' ? 140 : 120))
  if (testInfo.project.name === 'mobile') {
    await expect(details.locator('.metric-grid > div')).toHaveCount(3)
    await expect(details.getByRole('textbox', { name: 'Routenbeschreibung' })).not.toBeVisible()
    const description = details.locator('.route-description-disclosure > summary')
    await description.click()
    await expect(details.getByRole('textbox', { name: 'Routenbeschreibung' })).toBeVisible()
    await description.click()
    await page.getByRole('button', { name: 'Details', exact: true }).click()
    await expect(details.getByText('Höhenprofil & Steigung')).toBeVisible()
    await page.getByRole('button', { name: 'Übersicht', exact: true }).click()
    await page.getByRole('button', { name: 'Weitere Routenaktionen' }).click()
  } else {
    await page.getByRole('button', { name: 'Details', exact: true }).click()
    await expect(details.getByText('Höhenprofil & Steigung')).toBeVisible()
    await page.getByRole('button', { name: 'Übersicht', exact: true }).click()
  }
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole(testInfo.project.name === 'mobile' ? 'menuitem' : 'button', { name: 'GPX exportieren', exact: true }).click()
  expect((await downloadPromise).suggestedFilename()).toBe('meine-aare-runde.gpx')
  const mobileLibrary = page.locator('.mobile-saved-button')
  if (await mobileLibrary.isVisible()) await mobileLibrary.click()
  else await page.locator('.workspace-navigation').getByRole('button', { name: /Meine Routen/ }).click()
  await page.getByRole('button', { name: /Meine Aare-Runde/ }).click()
  await expect(name).toHaveValue('Meine Aare-Runde')
  if (testInfo.project.name === 'mobile') {
    const summary = page.getByRole('region', { name: 'Routenzusammenfassung' })
    const body = summary.locator('.workspace-route-body')
    const before = (await body.boundingBox())!.height
    const gripBox = (await summary.getByRole('button', { name: 'Route minimieren' }).boundingBox())!
    await page.mouse.move(gripBox.x + 40, gripBox.y + 20); await page.mouse.down(); await page.mouse.move(gripBox.x + 40, gripBox.y - 85, { steps: 6 }); await page.mouse.up()
    await expect.poll(async () => (await body.boundingBox())!.height).toBeGreaterThan(before + 30)
    const enlargedGrip = (await summary.getByRole('button', { name: 'Route minimieren' }).boundingBox())!
    await page.mouse.move(enlargedGrip.x + 40, enlargedGrip.y + 20); await page.mouse.down(); await page.mouse.move(enlargedGrip.x + 40, enlargedGrip.y + 90, { steps: 6 }); await page.mouse.up()
    await expect.poll(async () => (await body.boundingBox())!.height).toBeLessThanOrEqual(before + 1)
    const handle = page.getByRole('button', { name: 'Route minimieren', exact: true })
    const grip = (await handle.boundingBox())!
    await page.mouse.move(grip.x + 40, grip.y + 25)
    await page.mouse.down()
    await page.mouse.move(grip.x + 40, grip.y + 110, { steps: 6 })
    await page.mouse.up()
    await expect(name).not.toBeVisible()
    const expand = page.getByRole('button', { name: 'Route aufklappen', exact: true })
    await expand.click()
    await expect(name).toHaveValue('Meine Aare-Runde')
    await page.goBack()
    await expect(expand).toBeVisible()
    await expand.click()
    await expect(name).toHaveValue('Meine Aare-Runde')
  }
  const dismissNotice = page.getByRole('button', { name: 'Hinweis schliessen' })
  if (await dismissNotice.isVisible()) await dismissNotice.click()
  await page.screenshot({ path: `test-results/velvetia-${testInfo.project.name}.png`, fullPage: true })
})

test('one-way hides distance; planning failure keeps input and offers a retry', async ({ page }) => {
  await openPlanner(page)
  await page.getByRole('button', { name: 'Von A nach B', exact: true }).click()
  await expect(page.getByRole('slider', { name: /Distanz/ })).toHaveCount(0)
  await expect(page.getByRole('combobox', { name: 'Zielort suchen' })).toBeVisible()
  await page.getByRole('button', { name: 'Rundtour', exact: true }).click()
  await searchStart(page)
  await page.getByRole('button', { name: 'Route planen', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Routenname', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Weitere Routenaktionen' }).click(); await page.getByRole('menuitem', { name: 'Planungseinstellungen' }).click()
  await page.route('**/api/routes/plan', (route) => route.fulfill({ status: 422, json: { code: 'ROUTE_FAILED' } }))
  await page.getByRole('button', { name: 'Route planen', exact: true }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Entwurf verwerfen' }).click()
  await expect(page.getByRole('status')).toContainText('nicht berechnet')
  await expect(page.getByRole('textbox', { name: 'Routenname', exact: true })).toBeVisible()
})

test('library filters, keyboard dismissal and theme survive reload', async ({ page }) => {
  await openPlanner(page)
  if (await page.getByRole('button', { name: 'App-Menü' }).isVisible()) {
    await page.getByRole('button', { name: 'App-Menü' }).click()
    await page.getByRole('menuitem', { name: 'Dunkles Design' }).click()
  } else await page.getByRole('button', { name: 'Dunkles Design' }).click()
  await page.reload()
  await expect(page.locator('.app-shell')).toHaveClass(/theme-dark/)
  const library = page.getByRole('button', { name: 'Meine Routen', exact: true }).last()
  if (await library.isVisible()) await library.click()
  else await page.locator('.workspace-navigation').getByRole('button', { name: /Meine Routen/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Meine Routen' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'Noch keine gespeicherten Routen' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
})

test('malformed GPX is rejected with a readable message', async ({ page }) => {
  await openPlanner(page)
  await page.getByLabel('GPX-Datei auswählen').setInputFiles({ name: 'unsafe.gpx', mimeType: 'application/xml', buffer: Buffer.from('<!DOCTYPE gpx [<!ENTITY x SYSTEM "file:///etc/passwd">]><gpx>&x;</gpx>') })
  await expect(page.getByRole('status')).toContainText('XML-Deklarationen')
})

test('choose start and destination on the map and return to planning', async ({ page }) => {
  await page.route('**/styles/ch.swisstopo.lightbasemap.vt/style.json', (route) => route.fulfill({
    json: { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#fafafa' } }] },
  }))
  await openPlanner(page)
  await expect(page.locator('.map-status')).toHaveCount(0)
  await page.getByRole('button', { name: 'Von A nach B', exact: true }).click()
  const map = page.locator('.maplibregl-canvas')
  await page.getByRole('button', { name: 'Start auf Karte wählen' }).click()
  await expect(page.getByText('Tippe auf den Startpunkt.')).toBeVisible()
  await map.click({ position: { x: 170, y: 200 } })
  await expect(page.getByRole('combobox', { name: 'Startort suchen' })).toHaveValue('Start')
  await page.getByRole('button', { name: 'Ziel auf Karte wählen' }).click()
  await page.getByRole('button', { name: 'Zurück zur Planung' }).click()
  await expect(page.getByRole('combobox', { name: 'Zielort suchen' })).toHaveValue('')
  await page.getByRole('button', { name: 'Ziel auf Karte wählen' }).click()
  await map.click({ position: { x: 230, y: 260 } })
  await expect(page.getByRole('combobox', { name: 'Zielort suchen' })).toHaveValue('Ziel')
})

test('search and map selection share a waypoint preview before changing the route', async ({ page }) => {
  await page.route('**/styles/ch.swisstopo.lightbasemap.vt/style.json', (route) => route.fulfill({
    json: { version: 8, sources: {}, layers: [{ id: 'background', type: 'background' }] },
  }))
  await openPlanner(page)
  await expect(page.locator('.map-status')).toHaveCount(0)
  await searchStart(page)
  await page.getByRole('button', { name: 'Route planen', exact: true }).click()
  const summary = page.getByRole('region', { name: 'Routenzusammenfassung' })
  const name = summary.getByRole('textbox', { name: 'Routenname' })
  await name.fill('Meine Testtour')
  const add = summary.getByRole('button', { name: 'Zwischenstopp hinzufügen' })
  const dialog = page.getByRole('dialog', { name: 'Zwischenstopp', exact: true })
  await add.click()
  await page.route('**/api/places/search?**', (route) => route.fulfill({ json: { results: [{ label: 'Binningen (BL)', coordinate: [7.568, 47.54] }] } }))
  await dialog.getByRole('combobox').fill('Binningen')
  await page.getByRole('option', { name: 'Binningen (BL)' }).click()
  await expect(dialog.getByRole('heading', { name: 'Routenvorschau' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Verwerfen' }).click()
  await expect(name).toHaveValue('Meine Testtour')
  await expect(summary.getByRole('button', { name: 'Letzten Stopp rückgängig' })).toHaveCount(0)
  await add.click()
  await dialog.getByRole('button', { name: 'Auf Karte wählen' }).click()
  await page.locator('.maplibregl-canvas').click({ position: { x: 170, y: 210 } })
  await expect(dialog.getByRole('heading', { name: 'Routenvorschau' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Stopp übernehmen' }).click()
  await expect(name).toHaveValue('Meine Testtour')
  await summary.getByRole('button', { name: 'Letzten Stopp rückgängig' }).click()
  await expect(summary.getByRole('button', { name: 'Letzten Stopp rückgängig' })).toHaveCount(0)
})
