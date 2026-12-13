import assert from 'node:assert/strict'
import test from 'node:test'

import { assertProductionSiteOrigin } from './assert-site-origin.mjs'

test('accepts an https origin', () => {
  assert.equal(
    assertProductionSiteOrigin({ NEXT_PUBLIC_FRONTEND_URL: 'https://www.prismpro.live' }),
    'https://www.prismpro.live',
  )
})

test('accepts a bare domain and the SITE_URL fallback', () => {
  assert.equal(assertProductionSiteOrigin({ NEXT_PUBLIC_SITE_URL: 'www.prismpro.live' }), 'https://www.prismpro.live')
})

test('rejects missing, empty, http, localhost and invalid origins', () => {
  for (const env of [
    {},
    { NEXT_PUBLIC_FRONTEND_URL: '  ' },
    { NEXT_PUBLIC_FRONTEND_URL: 'http://www.prismpro.live' },
    { NEXT_PUBLIC_FRONTEND_URL: 'https://localhost:3000' },
    { NEXT_PUBLIC_FRONTEND_URL: 'http://localhost:3000' },
    { NEXT_PUBLIC_FRONTEND_URL: 'https://' },
    { NEXT_PUBLIC_FRONTEND_URL: 'ftp://www.prismpro.live' },
  ]) {
    assert.throws(() => assertProductionSiteOrigin(env), /public https origin/, JSON.stringify(env))
  }
})

test('matches runtime: an invalid FRONTEND_URL falls back to a valid SITE_URL', () => {
  assert.equal(
    assertProductionSiteOrigin({
      NEXT_PUBLIC_FRONTEND_URL: 'https://',
      NEXT_PUBLIC_SITE_URL: 'https://www.prismpro.live',
    }),
    'https://www.prismpro.live',
  )
})
