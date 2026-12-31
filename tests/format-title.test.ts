import { describe, expect, it } from 'vitest';
import { formatMessageTitle } from '../src/lib/formatTitle.ts';

describe('formatMessageTitle', () => {
  it('converts all-caps titles to title case', () => {
    expect(
      formatMessageTitle(
        'MY CHURCH WAS BUILT UPON THE TRUTH AND NOTHING BUT THE TRUTH SHOULD SPILL FROM HER LIPS'
      )
    ).toBe(
      'My Church Was Built Upon The Truth And Nothing But The Truth Should Spill From Her Lips'
    );
  });

  it('handles quotes, apostrophes, hyphens, numbers, and preserved tokens', () => {
    expect(formatMessageTitle('DON’T ALLOW THE 1ST WARNINGS FOR THE USA')).toBe(
      'Don’t Allow The 1st Warnings For The USA'
    );
    expect(formatMessageTitle('‘LIBERATORS’ IN MIDDLE EAST: ‘VICTIM SOUL’')).toBe(
      '‘Liberators’ In Middle East: ‘Victim Soul’'
    );
    expect(formatMessageTitle('I CAN’T BEAR THIS – POPE BENEDICT XVI & ANTI-CHRIST')).toBe(
      'I Can’t Bear This – Pope Benedict XVI & Anti-Christ'
    );
  });

  it('leaves non-all-caps titles unchanged', () => {
    expect(formatMessageTitle('First Message From The Virgin Mary')).toBe(
      'First Message From The Virgin Mary'
    );
    expect(
      formatMessageTitle(
        'Never before, since My Crucifixion, has Christianity endured such persecution'
      )
    ).toBe('Never before, since My Crucifixion, has Christianity endured such persecution');
  });
});
