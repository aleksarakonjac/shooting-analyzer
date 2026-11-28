import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const html = readFileSync('supabase/templates/recovery.html', 'utf8');
const all = (re: RegExp) => [...html.matchAll(re)].map((m) => m[1]);
const LINK = '{{ .SiteURL }}/nova-lozinka?token_hash={{ .TokenHash }}';

describe('recovery mail template', () => {
  it('points every link at the new password page', () => {
    const links = all(/href="([^"]*)"/g);
    expect(links.length).toBeGreaterThan(0);
    expect(new Set(links)).toEqual(new Set([LINK]));
  });

  it('shows the link as text too, for a mail client that drops the button', () => {
    expect(html).toContain(`>${LINK}</a>`);
  });

  // A fixed address, so the logo also shows where {{ .SiteURL }} is not filled in, such as the dashboard preview.
  it('loads the full wordmark from a fixed public address, with a text fallback', () => {
    expect(all(/<img[^>]*\ssrc="([^"]*)"/g)).toEqual(['https://zeroin.pro/logo-wordmark.png']);
    expect(html).toMatch(/<img[^>]*\salt="ZeroIn"/);
  });

  it('shows the wordmark at the shape of the file', () => {
    // PNG stores its width and height as the first two fields of the header chunk.
    const png = readFileSync('public/logo-wordmark.png');
    const [, width, height] = html.match(/<img[^>]*\swidth="(\d+)" height="(\d+)"/) ?? [];
    expect(Number(width) / Number(height)).toBeCloseTo(png.readUInt32BE(16) / png.readUInt32BE(20), 5);
  });

  it('has no second written name under the logo', () => {
    expect(html).not.toContain('ZERO<span');
  });
});
