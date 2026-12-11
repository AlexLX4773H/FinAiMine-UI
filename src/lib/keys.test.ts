import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { isTypingTarget, useShortcut } from './keys';

function element(html: string): Element {
  const host = document.createElement('div');
  host.innerHTML = html;
  return host.firstElementChild as Element;
}

describe('isTypingTarget', () => {
  it('is true for text inputs, textareas, selects and contenteditable', () => {
    expect(isTypingTarget(element('<input type="text">'))).toBe(true);
    expect(isTypingTarget(element('<input>'))).toBe(true);
    expect(isTypingTarget(element('<input type="search">'))).toBe(true);
    expect(isTypingTarget(element('<input type="number">'))).toBe(true);
    expect(isTypingTarget(element('<textarea></textarea>'))).toBe(true);
    expect(isTypingTarget(element('<select><option>a</option></select>'))).toBe(true);
    expect(isTypingTarget(element('<div contenteditable="true"></div>'))).toBe(true);
    expect(isTypingTarget(element('<div contenteditable></div>'))).toBe(true);
  });
  it('is false for buttons, checkboxes, plain elements and null', () => {
    expect(isTypingTarget(element('<button>go</button>'))).toBe(false);
    expect(isTypingTarget(element('<input type="checkbox">'))).toBe(false);
    expect(isTypingTarget(element('<input type="radio">'))).toBe(false);
    expect(isTypingTarget(element('<div contenteditable="false"></div>'))).toBe(false);
    expect(isTypingTarget(element('<div></div>'))).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

interface Props {
  combo: string;
  handler: () => void;
  allowInFields?: boolean;
  enabled?: boolean;
}

function mount(initial: Props) {
  return renderHook((props: Props) => useShortcut(props.combo, props.handler, { allowInFields: props.allowInFields, enabled: props.enabled }), {
    initialProps: initial,
  });
}

function key(target: EventTarget, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

describe('useShortcut', () => {
  it('"mod+b" fires on Ctrl B and on Cmd B, and prevents the default', () => {
    const handler = vi.fn();
    mount({ combo: 'mod+b', handler });
    const ctrl = key(document.body, { key: 'b', ctrlKey: true });
    const meta = key(document.body, { key: 'b', metaKey: true });
    expect(handler).toHaveBeenCalledTimes(2);
    expect(ctrl.defaultPrevented).toBe(true);
    expect(meta.defaultPrevented).toBe(true);
  });

  it('"mod+." matches the period key', () => {
    const handler = vi.fn();
    mount({ combo: 'mod+.', handler });
    key(document.body, { key: '.', ctrlKey: true });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('ignores other keys, a missing modifier and extra modifiers', () => {
    const handler = vi.fn();
    mount({ combo: 'mod+b', handler });
    key(document.body, { key: 'b' });
    key(document.body, { key: 'c', ctrlKey: true });
    key(document.body, { key: 'b', ctrlKey: true, altKey: true });
    key(document.body, { key: 'b', ctrlKey: true, shiftKey: true });
    expect(handler).not.toHaveBeenCalled();
  });

  it('does not fire from a text field, and leaves the event alone, unless allowInFields', () => {
    const field = document.createElement('input');
    document.body.append(field);
    const handler = vi.fn();
    const { rerender } = mount({ combo: 'mod+b', handler });
    const blocked = key(field, { key: 'b', ctrlKey: true });
    expect(handler).not.toHaveBeenCalled();
    expect(blocked.defaultPrevented).toBe(false);

    rerender({ combo: 'mod+b', handler, allowInFields: true });
    key(field, { key: 'b', ctrlKey: true });
    expect(handler).toHaveBeenCalledTimes(1);
    field.remove();
  });

  it('does nothing, and prevents nothing, while disabled', () => {
    const handler = vi.fn();
    const { rerender } = mount({ combo: 'mod+b', handler, enabled: false });
    const off = key(document.body, { key: 'b', ctrlKey: true });
    expect(handler).not.toHaveBeenCalled();
    expect(off.defaultPrevented).toBe(false);
    rerender({ combo: 'mod+b', handler, enabled: true });
    key(document.body, { key: 'b', ctrlKey: true });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('ignores auto-repeat', () => {
    const handler = vi.fn();
    mount({ combo: 'mod+b', handler });
    key(document.body, { key: 'b', ctrlKey: true, repeat: true });
    expect(handler).not.toHaveBeenCalled();
  });

  it('does nothing for an event something earlier already handled', () => {
    const handler = vi.fn();
    mount({ combo: 'escape', handler });
    const earlier = (event: Event) => event.preventDefault();
    document.addEventListener('keydown', earlier, true);
    key(document.body, { key: 'Escape' });
    document.removeEventListener('keydown', earlier, true);
    expect(handler).not.toHaveBeenCalled();
  });

  it('matches Escape', () => {
    const handler = vi.fn();
    mount({ combo: 'escape', handler });
    key(document.body, { key: 'Escape' });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('calls the latest handler and stops listening on unmount', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender, unmount } = mount({ combo: 'mod+b', handler: first });
    rerender({ combo: 'mod+b', handler: second });
    key(document.body, { key: 'b', ctrlKey: true });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    unmount();
    key(document.body, { key: 'b', ctrlKey: true });
    expect(second).toHaveBeenCalledTimes(1);
  });
});
