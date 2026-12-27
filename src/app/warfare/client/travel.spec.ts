import { keepPlace, markInside, placeFromUrl } from './travel';

describe('where the address puts you', () => {
  const was = location.href;
  afterEach(() => { markInside(true); markInside(false); history.replaceState(history.state, '', was); });

  it('is Haven, or the place it names', () => {
    keepPlace('war');
    expect(placeFromUrl()).toBe('war');
    keepPlace('raid');
    expect(placeFromUrl()).toBe('raid');
  });

  it('leads back into the raid the page was closed in, once, while the server still holds it', () => {
    keepPlace('war');
    markInside(true);
    expect([placeFromUrl(), placeFromUrl()]).toEqual(['raid', 'war']);
    localStorage.setItem('xw.inside', String(Date.now() - 30_000));
    expect(placeFromUrl()).withContext('too late').toBe('war');
    markInside(false); markInside(true); markInside(false);
    expect(placeFromUrl()).withContext('that raid is over').toBe('war');
  });
});
