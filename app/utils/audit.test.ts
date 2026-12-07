import assert from 'node:assert/strict'
import test from 'node:test'
import { auditFailed, auditKeypath, auditLabelKey } from './audit'

test('channel tag changes read as "actor, action, tag"', () => {
  for (const [action, outcome, key] of [
    ['channel-tag-add', 'added', 'administration.addedChannelTag'],
    ['channel-tag-rename', 'renamed', 'administration.renamedChannelTag'],
    ['channel-tag-remove', 'removed', 'administration.removedChannelTag'],
  ] as const) {
    assert.equal(auditLabelKey({ action, outcome }), key)
    assert.equal(auditKeypath({ action, outcome }), 'administration.auditBotSuccess')
  }
})

test('refused and failed channel tag changes are attempts', () => {
  for (const outcome of [
    'refused',
    'failed',
    'failed: off the list, some channels not yet updated',
  ])
    assert.equal(
      auditKeypath({ action: 'channel-tag-remove', outcome }),
      'administration.auditBotFailed',
      outcome,
    )
  assert.equal(auditFailed({ action: 'channel-tag-add', outcome: 'added' }), false)
})
