import { expect, test } from 'vite-plus/test'

import { dayText, languageText, moneyText, saleText, sizeText, soonText, systemsText } from '../../../src/page/formats.ts'

test('a price is written as its country does, without empty cents or marks between thousands', () => {
  expect([[4.99, 'USD'], [20, 'USD'], [1480, 'JPY'], [19.9, 'EUR'], [2.5, 'CAD'], [0, 'EUR']].map(([amount, currency]) => moneyText(amount as number, currency as string)))
    .toEqual(['$4.99', '$20', '¥1480', '€19.90', 'CA$2.50', 'Free'])
})

test('a sale says how much less, and nothing without one', () => {
  expect(saleText({ amount: 7.99, fullAmount: 19.99 })).toBe('-60%')
  expect(saleText({ amount: 0, fullAmount: 5 })).toBe('-100%')
  expect(saleText({ amount: 5, fullAmount: 5 })).toBeUndefined()
})

test('a day stays that day wherever the reader is, and a month or a year says no more than it is', () => {
  expect(dayText('2018-01-25')).toBe('Jan 25, 2018')
  expect(['2027-01-01', '2027-01', '2027'].map(dayText)).toEqual(['Jan 1, 2027', 'January 2027', '2027'])
})

test('the last day of a sale has its year where nobody would guess it', () => {
  const now = Date.parse('2026-12-31T23:00:00Z')
  expect(['2027-01-01', '2026-12-30', '2027-10-26'].map(day => soonText(day, now))).toEqual(['Jan 1', 'Dec 30', 'Oct 26'])
  expect(['2027-12-31', '2124-12-05'].map(day => soonText(day, now))).toEqual(['Dec 31, 2027', 'Dec 5, 2124'])
  expect(soonText('2124-12-05')).toBe('Dec 5, 2124')
})

test('a size is short and never less than its unit', () => {
  expect([0, 500, 2_048, 1_048_575, 1_048_576, 645_922_816, 1_610_612_736, 123_480_309_760, 5e15].map(sizeText))
    .toEqual(['0 KB', '0.5 KB', '2 KB', '1024 KB', '1 MB', '616 MB', '1.5 GB', '115 GB', '4547 TB'])
})

test('a language has its name, and an unknown tag stays as it is', () => {
  expect(['en', 'pt-BR', 'zh-Hans', 'ja', 'qqq', 'not a tag'].map(languageText)).toEqual(['English', 'Brazilian Portuguese', 'Simplified Chinese', 'Japanese', 'qqq', 'not a tag'])
})

test('systems are named in one order, whatever that of the store is', () => {
  expect([['WINDOWS', 'LINUX', 'MACOS'], ['MACOS', 'WINDOWS'], ['WEB'], []].map(systems => systemsText(systems as []))).toEqual(['Windows, macOS, Linux', 'Windows, macOS', 'Browser', ''])
})
