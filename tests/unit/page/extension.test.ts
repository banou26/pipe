import { expect, test } from 'vite-plus/test'

import { canAddExtension, canGetDesktop, letIn } from '../../../src/page/extension.ts'

const [windows, mac, android] = ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'Mozilla/5.0 (Linux; Android 10; K)']
const [chrome, safari] = ['AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0', 'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1']

test('FKN Desktop is there for Windows and Linux alone', () => {
  const browsers: [userAgent: string, can: boolean][] = [
    [`${windows} ${chrome} Safari/537.36`, true],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0', true],
    [`${mac} ${chrome} Safari/537.36`, false],
    [`${android} ${chrome} Mobile Safari/537.36`, false],
  ]
  expect(browsers.map(([userAgent]) => [userAgent, canGetDesktop({ userAgent })])).toEqual(browsers)
})

test('Chromium and Firefox on a computer can add the extension, and no phone, tablet or Safari', () => {
  const browsers: [userAgent: string, maxTouchPoints: number, can: boolean][] = [
    [`${windows} ${chrome} Safari/537.36`, 0, true],
    // A laptop can have a touch screen.
    [`${windows} ${chrome} Safari/537.36 Edg/143.0.0.0`, 10, true],
    [`${mac} ${chrome} Safari/537.36`, 0, true],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0', 0, true],
    [`${mac} ${safari} Safari/605.1.15`, 0, false],
    [`Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) ${safari} Mobile/15E148 Safari/604.1`, 5, false],
    // An iPad that asks for the pages of a computer.
    [`${mac} ${chrome} Safari/537.36`, 5, false],
    [`${android} ${chrome} Mobile Safari/537.36`, 5, false],
    [`${android} ${chrome} Safari/537.36`, 5, false],
    ['Mozilla/5.0 (Android 16; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0', 5, false],
  ]
  expect(browsers.map(([userAgent, maxTouchPoints]) => [userAgent, maxTouchPoints, canAddExtension({ userAgent, maxTouchPoints })])).toEqual(browsers)
})

test('a site that wants to look at somebody first is a refusal of its own', () => {
  const answer = new Response('a page')
  expect(letIn(answer)).toBe(answer)
  const looks = new Response('<title>Just a moment...</title>', { status: 403, headers: { 'cf-mitigated': 'challenge' } })
  expect(() => letIn(looks)).toThrow(expect.objectContaining({ name: 'NeedsVisit' }))
})
