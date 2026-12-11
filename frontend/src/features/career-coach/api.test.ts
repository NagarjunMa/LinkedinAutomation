import { describe, expect, it, vi } from 'vitest';
import { readTurn } from './api';

function stream(...chunks: string[]) {
  return new Response(new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    },
  }), { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } });
}

describe('Career turn stream', () => {
  it('reads split event frames, announces progress, and returns the current retry version', async () => {
    const progress = vi.fn();
    await expect(readTurn(stream(
      'event: analysis.progress\r\ndata: {"type":"analysis.pro',
      'gress"}\r\n\r',
      '\ndata: {"type":"turn.interrupted","key":"same-key","state_version":2,"can_retry":true}\r\n\r\n',
    ), progress)).resolves.toEqual({ type: 'turn.interrupted', key: 'same-key', state_version: 2, can_retry: true });
    expect(progress).toHaveBeenCalledOnce();
  });

  it('treats a dropped stream as an uncertain turn rather than a completed one', async () => {
    await expect(readTurn(stream('data: {"type":"turn.started"}\n\n'), vi.fn())).rejects.toThrow('closed before');
  });

  it('rejects a malformed terminal event and a non-stream response', async () => {
    await expect(readTurn(stream(
      'data: {"type":"turn.interrupted","key":"same-key","state_version":"2","can_retry":true}\n\n',
    ), vi.fn())).rejects.toThrow('closed before');
    await expect(readTurn(Response.json({}), vi.fn())).rejects.toThrow('Expected a Career turn stream');
  });

  it('hands the saved coach reply over as soon as its event arrives', async () => {
    const reply = {
      key: 'turn-key', content: 'What did you build?', position: 2, role: 'assistant',
      processing_status: 'complete', created_at: '2026-12-11T10:00:00Z',
    };
    const order: string[] = [];
    const state = { session_id: 'session', owner_id: 'owner' };
    await expect(readTurn(stream(
      `data: ${JSON.stringify({ type: 'assistant.message', message: reply })}\n\n`,
      `data: ${JSON.stringify({ type: 'turn.completed', state })}\n\n`,
    ), vi.fn(), message => order.push(`reply:${message.content}`))).resolves.toEqual({ type: 'turn.completed', state });
    expect(order).toEqual(['reply:What did you build?']);
  });

  it('ignores a malformed coach reply event and still waits for the outcome', async () => {
    const onReply = vi.fn();
    const state = { session_id: 'session', owner_id: 'owner' };
    await expect(readTurn(stream(
      'data: {"type":"assistant.message","message":{"key":"turn-key","role":"assistant"}}\n\n',
      `data: ${JSON.stringify({ type: 'turn.completed', state })}\n\n`,
    ), vi.fn(), onReply)).resolves.toEqual({ type: 'turn.completed', state });
    expect(onReply).not.toHaveBeenCalled();
  });

  it('keeps the saved reply carried by a replayed turn', async () => {
    const state = { session_id: 'session', owner_id: 'owner' };
    const message = {
      key: 'turn-key', content: 'Recovered question', position: 4, role: 'assistant',
      processing_status: 'complete', created_at: '2026-12-11T10:00:00Z',
    };
    await expect(readTurn(stream(`data: ${JSON.stringify({ type: 'turn.replayed', state, message, recovered: true })}\n\n`), vi.fn()))
      .resolves.toEqual({ type: 'turn.replayed', state, message, recovered: true });
  });

  it('still recovers a replayed turn whose message cannot be read', async () => {
    const state = { session_id: 'session', owner_id: 'owner' };
    await expect(readTurn(stream(`data: ${JSON.stringify({
      type: 'turn.replayed', state, recovered: true, message: { key: 'turn-key', role: 'assistant', processing_status: 'archived' },
    })}\n\n`), vi.fn())).resolves.toEqual({ type: 'turn.replayed', state, recovered: true });
  });

  it('reads pending and replay as distinct server outcomes', async () => {
    await expect(readTurn(stream('data: {"type":"turn.pending","key":"same-key"}\n\n'), vi.fn()))
      .resolves.toEqual({ type: 'turn.pending', key: 'same-key' });
    const state = { session_id: 'session', owner_id: 'owner' };
    await expect(readTurn(stream(`data: ${JSON.stringify({ type: 'turn.replayed', state, recovered: false })}\n\n`), vi.fn()))
      .resolves.toEqual({ type: 'turn.replayed', state, recovered: false });
  });
});
