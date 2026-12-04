import { describe, expect, it } from 'vitest';
import { artistPageLayout, groupShowsByYear } from '@/relisten/pages/artist/artist_page_layout';

const show = (displayDate: string) => ({ displayDate });

describe('artistPageLayout', () => {
  it('opens an artist with 24 shows on the compact page', () => {
    expect(artistPageLayout(24)).toBe('compact');
  });

  it('opens an artist with 25 shows on the year list', () => {
    expect(artistPageLayout(25)).toBe('years');
  });
});

describe('groupShowsByYear', () => {
  it('groups shows into one section per year, in date order', () => {
    const sections = groupShowsByYear([
      show('1978-01-02'),
      show('1977-05-08'),
      show('1978-12-31'),
      show('1977-05-09'),
    ]);

    expect(sections.map((section) => section.sectionTitle)).toEqual(['1977', '1978']);
    expect(sections.map((section) => section.data.map((row) => row.displayDate))).toEqual([
      ['1977-05-08', '1977-05-09'],
      ['1978-01-02', '1978-12-31'],
    ]);
  });
});
