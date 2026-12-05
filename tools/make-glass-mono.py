"""
Writes android/app/src/main/assets/www/theme-glass-auto.css: the monochrome half of the glass theme.

Every widget stylesheet hard-codes its own accent colours (a purple progress bar, a green play button, pink weekend
days...). Rather than chase them one by one, this reads the panel's stylesheets, finds every declaration with a
chromatic colour literal, and writes the same rule scoped to html[data-theme="glass"] with each colour swapped for a
grey of the same luminance and alpha. Reds are left alone: they mark errors and things that need attention.
Colours set from JavaScript (inline styles, CSS variables) are not seen here; theme-glass.css handles those by hand
and is loaded after this file, so its rules win.

    python tools/make-glass-mono.py          # rewrite the file
    python tools/make-glass-mono.py --check  # exit 1 if the file is out of date (for CI)
"""
import colorsys
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WWW = ROOT / 'android/app/src/main/assets/www'
SOURCES = ['style.css', 'controls.css']
OUT = WWW / 'theme-glass-auto.css'
SCOPE = 'html[data-theme="glass"]'

# properties whose value can carry a colour; custom properties (--x) are included too
COLOR_PROPS = re.compile(r'^(color|background(-color|-image)?|border(-(top|right|bottom|left|block|inline)(-(start|end))?)?(-color)?'
                         r'|outline(-color)?|box-shadow|text-shadow|fill|stroke|filter|caret-color|accent-color'
                         r'|text-decoration(-color)?|column-rule(-color)?|--[\w-]+)$')
# at-rules whose blocks hold ordinary rules; anything else (@keyframes, @font-face, @property) is skipped
NESTED_AT = ('@media', '@supports', '@container', '@layer')

HEX = r'#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b'
FUNC = r'(?:rgba?|hsla?)\([^()]*\)'
COLOR = re.compile(f'{HEX}|{FUNC}')


def parse_color(tok):
    """(r, g, b, a) with r, g, b in 0..255, or None for a form we do not read (var() inside, keywords...)."""
    if tok.startswith('#'):
        h = tok[1:]
        if len(h) in (3, 4):
            h = ''.join(c * 2 for c in h)
        r, g, b = (int(h[i:i + 2], 16) for i in (0, 2, 4))
        a = int(h[6:8], 16) / 255 if len(h) == 8 else 1.0
        return r, g, b, a
    m = re.match(r'(rgba?|hsla?)\((.*)\)$', tok)
    if not m or 'var(' in tok:
        return None
    parts = [p for p in re.split(r'[\s,/]+', m.group(2).strip()) if p]
    if len(parts) < 3:
        return None

    def num(p, scale):
        return float(p[:-1]) * scale / 100 if p.endswith('%') else float(p.rstrip('deg'))

    try:
        a = num(parts[3], 1) if len(parts) > 3 else 1.0
        if m.group(1).startswith('rgb'):
            r, g, b = (num(p, 255) for p in parts[:3])
        else:
            hue, s, li = num(parts[0], 1) / 360, num(parts[1], 1), num(parts[2], 1)
            s, li = (s / 100 if s > 1 else s), (li / 100 if li > 1 else li)
            r, g, b = (c * 255 for c in colorsys.hls_to_rgb(hue % 1, li, s))
    except ValueError:
        return None
    return r, g, b, a


def mono(tok):
    """The grey that stands in for a colour token, or None to leave the token as it is."""
    c = parse_color(tok)
    if c is None:
        return None
    r, g, b, a = c
    if max(r, g, b) - min(r, g, b) < 24:  # already grey enough
        return None
    h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
    if (h < 0.04 or h > 0.95) and s > 0.45:  # red: kept, it is the theme's one signal colour
        return None
    y = round(0.2126 * r + 0.7152 * g + 0.0722 * b)
    y = max(y, 150) if y > 90 else y  # a bright accent stays bright on dark glass, a dark tint stays dark
    return f'rgba({y}, {y}, {y}, {round(a, 3):g})'


def unglow(prop, val, changed):
    """Shadows and drop-shadow() filters in a chromatic colour are glows: the glass theme draws none, so those layers
    are dropped (not greyed). Neutral layers (a black drop, a white top edge) are kept as they are."""
    important = '!important' in val
    val = val.replace('!important', '').strip()
    if prop == 'filter':
        funcs = re.findall(r'[\w-]+\((?:[^()]|\([^()]*\))*\)', val)
        keep = [f for f in funcs if not (f.startswith('drop-shadow') and any(mono(t) for t in COLOR.findall(f)))]
        if len(keep) == len(funcs):
            return val
        changed[0] = True
        out = ' '.join(keep) or 'none'
    else:
        layers = split_top(val, ',')
        keep = [l.strip() for l in layers if not any(mono(t) for t in COLOR.findall(l))]
        if len(keep) == len(layers):
            return val
        changed[0] = True
        out = ', '.join(keep) or 'none'
    return out + (' !important' if important else '')


def split_top(s, sep):
    """Splits on sep outside parentheses and quotes."""
    out, depth, cur, quote = [], 0, [], None
    for ch in s:
        if quote:
            cur.append(ch)
            if ch == quote:
                quote = None
            continue
        if ch in '"\'':
            quote = ch
        elif ch == '(':
            depth += 1
        elif ch == ')':
            depth -= 1
        elif ch == sep and depth == 0:
            out.append(''.join(cur))
            cur = []
            continue
        cur.append(ch)
    out.append(''.join(cur))
    return out


def blocks(css):
    """Yields (prelude, body) for each top-level block of css."""
    i, n = 0, len(css)
    while i < n:
        j = css.find('{', i)
        if j < 0:
            return
        depth, k = 1, j + 1
        while k < n and depth:
            if css[k] == '{':
                depth += 1
            elif css[k] == '}':
                depth -= 1
            k += 1
        yield css[i:j].strip(), css[j + 1:k - 1]
        i = k


def scope(selector_list):
    out = []
    for sel in split_top(selector_list, ','):
        sel = sel.strip()
        if not sel or 'data-theme' in sel or sel.startswith(':root'):
            continue  # another theme's rule, or the root variables theme-glass.css sets itself
        if re.match(r'html(?![\w-])', sel):
            out.append(SCOPE + sel[4:])
        else:
            out.append(f'{SCOPE} {sel}')
    return out


def convert(css, indent=''):
    out = []
    for prelude, body in blocks(css):
        if prelude.startswith('@'):
            if prelude.startswith(NESTED_AT):
                inner = convert(body, indent + '  ')
                if inner:
                    out.append(f'{indent}{prelude} {{\n' + '\n'.join(inner) + f'\n{indent}}}')
            continue
        decls = []
        for d in split_top(body, ';'):
            if ':' not in d:
                continue
            prop, val = (x.strip() for x in d.split(':', 1))
            if not COLOR_PROPS.match(prop):
                continue
            changed = [False]

            def swap(m):
                g = mono(m.group(0))
                if g is None:
                    return m.group(0)
                changed[0] = True
                return g

            if prop in ('box-shadow', 'text-shadow', 'filter'):
                new = unglow(prop, val, changed)
            else:
                new = COLOR.sub(swap, val)
            if changed[0]:
                decls.append(f'{prop}: {new}')
        sels = scope(prelude)
        if decls and sels:
            out.append(f'{indent}' + f',\n{indent}'.join(sels) + ' { ' + '; '.join(decls) + '; }')
    return out


def build():
    parts = ['/* Generated by tools/make-glass-mono.py from ' + ', '.join(SOURCES) + ': do not edit by hand.\n'
             '   The glass theme\'s monochrome pass: every hard-coded accent colour, re-set as a grey of the same\n'
             '   luminance under html[data-theme="glass"]. Reds are kept as the one signal colour. */']
    for name in SOURCES:
        css = re.sub(r'/\*.*?\*/', '', (WWW / name).read_text(encoding='utf-8'), flags=re.S)
        rules = convert(css)
        parts.append(f'\n/* ---------- {name} ({len(rules)} rules) ---------- */')
        parts.extend(rules)
    return '\n'.join(parts) + '\n'


if __name__ == '__main__':
    text = build()
    if '--check' in sys.argv:
        current = OUT.read_text(encoding='utf-8') if OUT.exists() else ''
        sys.exit(0 if current == text else 1)
    OUT.write_text(text, encoding='utf-8', newline='\n')
    print(f'wrote {OUT.relative_to(ROOT)}')
