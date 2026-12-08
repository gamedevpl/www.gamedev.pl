import { describe, expect, it } from 'vitest';
import { parseGamePublisher } from './game-publisher.js';

const DECLARED = JSON.stringify({
  engine: { modules: [] },
  publisher: {
    legalName: 'TANCZYK Grzegorz Tańczyk',
    legalNameEn: 'TANCZYK Grzegorz Tanczyk',
    registrationNumber: '5361755484',
    registeredAddress: '  ul. Zawodzie 20,\n 80-726 Gdańsk ',
  },
});

describe('parseGamePublisher', () => {
  it('reads a complete declaration', () => {
    expect(parseGamePublisher(DECLARED)).toEqual({
      legalName: 'TANCZYK Grzegorz Tańczyk',
      legalNameEn: 'TANCZYK Grzegorz Tanczyk',
      registrationNumber: '5361755484',
      registeredAddress: 'ul. Zawodzie 20, 80-726 Gdańsk',
    });
  });

  it('reads a partial, malformed or missing declaration as none', () => {
    const partial = JSON.stringify({ publisher: { legalName: 'X', legalNameEn: 'X', registrationNumber: '1' } });
    expect(parseGamePublisher(partial)).toBeNull();
    expect(parseGamePublisher(JSON.stringify({ publisher: 'X' }))).toBeNull();
    expect(parseGamePublisher('{not json')).toBeNull();
    expect(parseGamePublisher(JSON.stringify({ engine: {} }))).toBeNull();
    expect(parseGamePublisher(null)).toBeNull();
  });
});
