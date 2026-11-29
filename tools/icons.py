"""Make a site's icons and link-preview image from the artist's logo.

    python3 tools/icons.py LOGO.svg --out brand/          your logo, light on the site's dark ink
    python3 tools/icons.py LOGO.svg --out brand/ --keep   keep the logo's own colours
    python3 tools/icons.py --out public/                  the neutral Mycel mark (the defaults in public/)
    python3 tools/mycel.py brand brand/                   then upload them to the site (R2 brand/)

Needs: pip install pillow, and cairosvg or resvg-py to draw SVG.
Writes favicon.svg, favicon.ico, apple-touch-icon.png, icon-192.png, icon-512.png, icon-maskable-512.png and og.png.
A logo with fine lines can disappear at 16 px; if it does, draw a simpler mark for small sizes and pass it with --small.
"""
import argparse, io, re
from pathlib import Path
from PIL import Image

INK, PAPER, DIM = '#121311', '#e6e4dc', '#252926'   # the site's dark background, its text colour, and dark text on light

# The neutral mark: three nodes joined by threads, like a few roots of a mycelium.
MARK = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g fill="none" stroke="#000" stroke-width="7" stroke-linecap="round">'
        '<path d="M50 50L22 26M50 50L80 34M50 50L44 84"/></g><g fill="#000"><circle cx="50" cy="50" r="12"/><circle cx="22" cy="26" r="8"/>'
        '<circle cx="80" cy="34" r="8"/><circle cx="44" cy="84" r="8"/></g></svg>')


def render(markup):
    try:
        import cairosvg
        return cairosvg.svg2png(bytestring=markup.encode())
    except ImportError:
        import resvg_py
        return bytes(resvg_py.svg_to_bytes(svg_string=markup))


def parts(svg_text):
    """the logo's viewBox (x, y, w, h) and its inner markup"""
    m = re.search(r'<svg\b([^>]*)>(.*)</svg>', svg_text, re.S)
    if not m:
        raise SystemExit('That file does not look like an SVG.')
    head, body = m.groups()
    vb = re.search(r'viewBox="([^"]+)"', head)
    if vb:
        box = [float(v) for v in re.split(r'[\s,]+', vb.group(1).strip())]
    else:
        num = lambda k: float(re.sub(r'[^\d.]', '', re.search(k + r'="([^"]+)"', head).group(1)))
        box = [0, 0, num('width'), num('height')]
    return box, body


def recolour(body, colour):
    """one colour for every shape, so any logo reads on the dark ink (gradients and images stay as they are)"""
    body = re.sub(r'(fill|stroke)="(?!none)[^"]*"', lambda m: f'{m.group(1)}="{colour}"', body)
    body = re.sub(r'(fill|stroke)\s*:\s*(?!none)[^;"]+', lambda m: f'{m.group(1)}:{colour}', body)
    return f'<g fill="{colour}">{body}</g>'


def place(logo, size, share, fg, bg, radius=0, keep=False):
    """the logo centred on a canvas: share = the logo's larger side as a share of the canvas's smaller side"""
    w, h = (size, size) if isinstance(size, int) else size
    (x0, y0, lw, lh), body = logo
    scale = min(w, h) * share / max(lw, lh)
    tx, ty = (w - lw * scale) / 2, (h - lh * scale) / 2
    back = f'<rect width="{w}" height="{h}" rx="{radius}" fill="{bg}"/>' if bg else ''
    inner = body if keep else recolour(body, fg)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="{w}" height="{h}" viewBox="0 0 {w} {h}">{back}'
            f'<g transform="translate({tx:.2f} {ty:.2f}) scale({scale:.5f}) translate({-x0} {-y0})">{inner}</g></svg>')


def main():
    ap = argparse.ArgumentParser(description='Site icons and link preview from a logo.')
    ap.add_argument('logo', nargs='?', help='the logo as SVG (leave out for the neutral mark)')
    ap.add_argument('--small', help='a simpler SVG for the 16-48 px browser tab icons')
    ap.add_argument('--out', default='brand', help='folder to write to (default: brand/)')
    ap.add_argument('--keep', action='store_true', help="keep the logo's own colours instead of light on dark")
    ap.add_argument('--ink', default=INK, help='background colour')
    ap.add_argument('--paper', default=PAPER, help='logo colour on the background')
    a = ap.parse_args()
    big = parts(Path(a.logo).read_text() if a.logo else MARK)
    small = parts(Path(a.small).read_text()) if a.small else big
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    put = lambda name, markup: (out / name).write_bytes(render(markup))
    put('apple-touch-icon.png', place(big, 180, .64, a.paper, a.ink, keep=a.keep))        # iOS rounds the corners itself
    put('icon-192.png', place(big, 192, .66, a.paper, a.ink, keep=a.keep))
    put('icon-512.png', place(big, 512, .66, a.paper, a.ink, keep=a.keep))
    put('icon-maskable-512.png', place(big, 512, .50, a.paper, a.ink, keep=a.keep))       # inside Android's 80% safe circle
    put('og.png', place(big, (1200, 630), .62, a.paper, a.ink, keep=a.keep))              # WhatsApp, iMessage, Slack, social
    # browser tab: an SVG that follows the system's light or dark setting, plus .ico for old browsers and search results
    tab = place(small, 64, .92, 'currentColor', None, keep=a.keep).replace('viewBox="0 0 64 64">',
        f'viewBox="0 0 64 64"><style>svg{{color:{DIM}}}@media(prefers-color-scheme:dark){{svg{{color:{a.paper}}}}}</style>', 1)
    (out / 'favicon.svg').write_text(tab)
    frames = [Image.open(io.BytesIO(render(place(small, n, .84, a.paper, a.ink, radius=n * .18, keep=a.keep)))) for n in (16, 32, 48)]
    frames[2].save(out / 'favicon.ico', sizes=[(16, 16), (32, 32), (48, 48)], append_images=frames[:2])
    for f in sorted(out.iterdir()):
        if f.suffix in ('.png', '.svg', '.ico'):
            print(f'{f.name:24} {f.stat().st_size / 1024:6.1f} KB')


if __name__ == '__main__':
    main()
