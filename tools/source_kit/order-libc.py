"""Put the files inside Emscripten's libc.a in the order of libc-order.txt. Nothing inside the files changes.
   order-libc.py <libc.a> <libc-order.txt> <new libc.a>      (then run llvm-ranlib on the new one)
Emscripten adds them in the order the computer lists them, and the linker follows that order."""
import sys

src, listing, out = sys.argv[1:4]
order = {name: i for i, name in enumerate(open(listing).read().split())}
data = open(src, 'rb').read()
assert data[:8] == b'!<arch>\n', 'not a library'
at, names, special, members = 8, b'', [], []
while at < len(data):
    head = data[at:at + 60]
    size = int(head[48:58])
    raw, body, field = data[at:at + 60 + size + size % 2], data[at + 60:at + 60 + size], head[:16].rstrip()
    at += len(raw)
    if field in (b'/', b'/SYM64/'):
        continue   # the index: llvm-ranlib makes it again
    if field == b'//':
        names = body
        special.append(raw)
        continue
    if field.startswith(b'#1/'):
        name = body[:int(field[3:])].rstrip(b'\0').decode()
    elif field[:1] == b'/':
        name = names[int(field[1:]):].split(b'/\n')[0].decode()
    else:
        name = field.rstrip(b'/').decode()
    if not name.startswith('__.SYMDEF'):
        members.append((name, raw))
if sorted(n for n, _ in members) != sorted(order):
    sys.exit('libc.a does not hold the files in libc-order.txt. Is this Emscripten 2.0.8?')
members.sort(key=lambda m: order[m[0]])
with open(out, 'wb') as f:
    f.write(b'!<arch>\n' + b''.join(special) + b''.join(raw for _, raw in members))
