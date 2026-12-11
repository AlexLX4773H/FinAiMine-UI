import { describe, expect, it } from 'vitest';
import { bandFor, effectiveDock, effectiveSidebar } from './bands';

describe('bandFor', () => {
  it('maps widths to the §7.4 bands at their edges', () => {
    expect(bandFor(1440)).toBe('wide');
    expect(bandFor(1439)).toBe('desktop');
    expect(bandFor(1200)).toBe('desktop');
    expect(bandFor(1199)).toBe('compact');
    expect(bandFor(960)).toBe('compact');
    expect(bandFor(959)).toBe('mobile');
    expect(bandFor(390)).toBe('mobile');
  });
});

describe('band defaults (pref "auto")', () => {
  it('wide: expanded sidebar, open dock', () => {
    expect(effectiveSidebar('wide', 'auto')).toBe('expanded');
    expect(effectiveDock('wide', 'auto')).toBe('open');
  });
  it('desktop: rail sidebar, open dock', () => {
    expect(effectiveSidebar('desktop', 'auto')).toBe('rail');
    expect(effectiveDock('desktop', 'auto')).toBe('open');
  });
  it('compact: rail sidebar, closed dock', () => {
    expect(effectiveSidebar('compact', 'auto')).toBe('rail');
    expect(effectiveDock('compact', 'auto')).toBe('closed');
  });
  it('mobile: hidden sidebar, dock is a page', () => {
    expect(effectiveSidebar('mobile', 'auto')).toBe('hidden');
    expect(effectiveDock('mobile', 'auto')).toBe('page');
  });
});

describe('manual preferences', () => {
  it('override the default on wide, desktop and compact', () => {
    expect(effectiveSidebar('desktop', 'expanded')).toBe('expanded');
    expect(effectiveSidebar('wide', 'rail')).toBe('rail');
    expect(effectiveSidebar('compact', 'expanded')).toBe('expanded');
    expect(effectiveDock('wide', 'closed')).toBe('closed');
    expect(effectiveDock('desktop', 'closed')).toBe('closed');
  });
  it('compact is a drawer: only session state opens it, and a saved "open" reads as closed', () => {
    expect(effectiveDock('compact', 'open')).toBe('closed');
    expect(effectiveDock('compact', 'auto')).toBe('closed');
    expect(effectiveDock('compact', 'closed')).toBe('closed');
    expect(effectiveDock('compact', 'auto', true)).toBe('overlay');
    expect(effectiveDock('compact', 'closed', true)).toBe('overlay');
    expect(effectiveDock('desktop', 'closed', true)).toBe('closed');
  });
  it('never apply on mobile', () => {
    expect(effectiveSidebar('mobile', 'expanded')).toBe('hidden');
    expect(effectiveSidebar('mobile', 'rail')).toBe('hidden');
    expect(effectiveDock('mobile', 'open')).toBe('page');
    expect(effectiveDock('mobile', 'closed')).toBe('page');
  });
});
