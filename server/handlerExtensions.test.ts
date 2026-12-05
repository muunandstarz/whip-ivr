import { describe, expect, it } from 'vitest';
import { AGENT_EXTENSIONS, getHandlerExtension, HANDLER_EXTENSION_DIRECTORY } from '../shared/handlerExtensions';

describe('verified new handler contact metadata', () => {
  it.each([
    ['Monique Scott', 2149108, '043'],
    ['Tanasia Hall', 2149109, '053'],
  ] as const)('resolves %s to the exact verified Aircall identity and leading-zero extension', (name, id, extension) => {
    expect(getHandlerExtension(name)).toBe(extension);
    expect(getHandlerExtension(`  ${name.toUpperCase()}  `)).toBe(extension);
    expect(AGENT_EXTENSIONS[id]).toBe(extension);
    expect(HANDLER_EXTENSION_DIRECTORY.find(row => row.aircallUserId === id)).toMatchObject({ extension, names: [name] });
  });
  it('does not merge the superseded welcome name into the new identity', () => {
    expect(getHandlerExtension('Tanasia Brown')).toBeNull();
    expect(getHandlerExtension('Tanasia')).toBeNull();
    expect(getHandlerExtension('Monique')).toBeNull();
  });
  it('retains unique identity/extension entries and existing confirmed aliases', () => {
    expect(new Set(HANDLER_EXTENSION_DIRECTORY.map(row => row.aircallUserId)).size).toBe(HANDLER_EXTENSION_DIRECTORY.length);
    expect(new Set(HANDLER_EXTENSION_DIRECTORY.map(row => row.extension)).size).toBe(HANDLER_EXTENSION_DIRECTORY.length);
    expect(getHandlerExtension('MJ Badua')).toBe('041');
    expect(getHandlerExtension('Carlito Legarde Jr.')).toBe('325');
    expect(getHandlerExtension('Giovanni Cabrera')).toBe('996');
  });
});
