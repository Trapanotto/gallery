"""Verlustarme GLB-Kompression fuer die Galerie-Modelle (nur Python-Stdlib).

Was es tut:
  1. NORMAL float32 VEC3 -> BYTE normalized mit 4-Byte-Stride
     (12 -> 4 Byte/Vertex, Fehler < 0.4 Grad; braucht KHR_mesh_quantization,
     wird gesetzt; three.js kann das nativ, kein Decoder noetig)
  2. POSITION float32 VEC3 -> USHORT (12 -> 6 Byte/Vertex)
     NUR MIT --positions: pro Mesh ein Grid, Kompensation in die
     Node-Matrix. ACHTUNG: unverträglich mit transform-bakendem Merging
     (mergeSpatialStatic/applyMatrix4 rundet Meter-Werte in Integers) -
     Standard ist AUS.
  3. TEXCOORD_0 wird entfernt, wenn das Primitive-Material keine Textur nutzt
  4. Byte-identische Bild-bufferViews werden dedupliziert (verlustfrei)
  5. Verwaiste accessors/bufferViews werden entfernt

Was es NICHT anfasst: Indizes, Bilder, Materialien, Node-Hierarchie,
Namen, Mesh-Zuordnung, Extensions. Struktur bleibt 1:1 erhalten.
Skins/Animationen/Morphs -> Abbruch, falls vorhanden.

Verwendung:
  python3 tools/compress_models.py              # sicher: Normalen + UVs
  python3 tools/compress_models.py --positions  # + Positionen (s. Warnung)
"""
import struct
import json
import sys
import hashlib
from pathlib import Path


def load_glb(path):
    d = Path(path).read_bytes()
    magic, ver, _length = struct.unpack('<III', d[:12])
    assert magic == 0x46546C67, 'kein GLB'
    assert ver == 2, 'nur GLB v2'
    jlen, jtype = struct.unpack('<II', d[12:20])
    assert jtype == 0x4E4F534A
    js = json.loads(d[20:20 + jlen])
    off = 20 + jlen
    blen, btype = struct.unpack('<II', d[off:off + 8])
    assert btype == 0x004E4942
    return js, d[off + 8:off + 8 + blen]


def save_glb(js, bindata, path):
    jraw = json.dumps(js, separators=(',', ':')).encode('utf-8')
    while len(jraw) % 4:
        jraw += b' '
    bindata = bytes(bindata) + b'\x00' * ((-len(bindata)) % 4)
    out = struct.pack('<III', 0x46546C67, 2,
                      12 + 8 + len(jraw) + 8 + len(bindata))
    out += struct.pack('<II', len(jraw), 0x4E4F534A) + jraw
    out += struct.pack('<II', len(bindata), 0x004E4942) + bindata
    Path(path).write_bytes(out)
    return len(out)


def textured_materials(js):
    textured = set()
    for i, m in enumerate(js.get('materials', [])):
        for key in ('pbrMetallicRoughness', 'normalTexture',
                    'occlusionTexture', 'emissiveTexture'):
            v = m.get(key)
            if isinstance(v, dict):
                if 'baseColorTexture' in v or 'metallicRoughnessTexture' in v \
                        or 'index' in v:
                    textured.add(i)
                    break
    return textured


def _mat_mult(a, b):
    """4x4-Multiplikation, Spalten-Major (glTF-Konvention)."""
    return [sum(a[r + 4 * k] * b[k + 4 * c] for k in range(4))
            for c in range(4) for r in range(4)]


def _node_matrix(node):
    """Node-TRS/Matrix -> 4x4 als flache Liste (Spalten-Major, glTF)."""
    if 'matrix' in node:
        return list(node['matrix'])
    t = node.get('translation', [0, 0, 0])
    x, y, z, w = node.get('rotation', [0, 0, 0, 1])
    s = node.get('scale', [1, 1, 1])
    r = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w),
          2 * (x * z + y * w)],
         [2 * (x * y + z * w), 1 - 2 * (x * x + z * z),
          2 * (y * z - x * w)],
         [2 * (x * z - y * w), 2 * (y * z + x * w),
          1 - 2 * (x * x + y * y)]]
    # M = T * R * S, Spalten-Major: Eintrag (Zeile rr, Spalte cc)
    m = [[0.0] * 4 for _ in range(4)]
    for rr in range(3):
        for cc in range(3):
            m[rr][cc] = r[rr][cc] * s[cc]
    m[0][3], m[1][3], m[2][3] = t[0], t[1], t[2]
    m[3][3] = 1.0
    return [m[rr][cc] for cc in range(4) for rr in range(4)]


def _grid_matrix(gmin, step):
    """T(gmin) * S(step): Spalten-Major."""
    return [step, 0, 0, 0,
            0, step, 0, 0,
            0, 0, step, 0,
            gmin[0], gmin[1], gmin[2], 1]


def compress(src, dst, do_positions=False):
    js, bindata = load_glb(src)
    assert not js.get('skins') and not js.get('animations'), \
        'Skins/Animationen werden nicht unterstuetzt'
    for mesh in js.get('meshes', []):
        for prim in mesh.get('primitives', []):
            assert 'targets' not in prim, 'Morphs werden nicht unterstuetzt'

    bvs = js.get('bufferViews', [])
    accs = js.get('accessors', [])
    textured = textured_materials(js)

    def view_bytes(vi):
        bv = bvs[vi]
        s = bv.get('byteOffset', 0)
        return bindata[s:s + bv.get('byteLength', 0)]

    def position_floats(ai):
        a = accs[ai]
        assert a['type'] == 'VEC3' and a['componentType'] == 5126
        start = bvs[a['bufferView']].get('byteOffset', 0) \
            + a.get('byteOffset', 0)
        count = a['count'] * 3
        return list(struct.unpack('<%df' % count,
                                  bindata[start:start + count * 4]))

    # Positions-Grid pro Mesh (nur bei genau einer referenzierenden Node
    # und ohne geteilte Accessoren, sonst bleibt Float).
    meshes = js.get('meshes', [])
    nodes = js.get('nodes', [])
    mesh_nodes = {}  # mesh_idx -> [node_idx]
    for ni, node in enumerate(nodes):
        if 'mesh' in node:
            mesh_nodes.setdefault(node['mesh'], []).append(ni)
    pos_users = {}  # accessor_idx -> {mesh_idx}
    for mi, mesh in enumerate(meshes):
        for prim in mesh.get('primitives', []):
            ai = prim.get('attributes', {}).get('POSITION')
            if ai is not None:
                pos_users.setdefault(ai, set()).add(mi)
    pos_plans = {}  # mesh_idx -> (gmin, step)
    pos_skipped = 0
    max_step = 0.0
    if do_positions:
        for mi, mesh in enumerate(meshes):
            if len(mesh_nodes.get(mi, [])) != 1:
                pos_skipped += 1
                continue
            ais = {prim.get('attributes', {}).get('POSITION')
                   for prim in mesh.get('primitives', [])}
            ais.discard(None)
            if any(len(pos_users.get(ai, ())) != 1 for ai in ais):
                pos_skipped += 1
                continue
            glo = [1e30] * 3
            ghi = [-1e30] * 3
            for ai in ais:
                vals = position_floats(ai)
                for i in range(0, len(vals), 3):
                    for k in range(3):
                        glo[k] = min(glo[k], vals[i + k])
                        ghi[k] = max(ghi[k], vals[i + k])
            extent = max(ghi[k] - glo[k] for k in range(3))
            if extent <= 0:
                continue  # degeneriert: keine Vertices oder Punkt
            pos_plans[mi] = (glo, extent / 65535.0)
        max_step = max((p[1] for p in pos_plans.values()), default=0.0)
        # Kompensation in die einzige referenzierende Node-Matrix einrechnen
        for mi, (gmin, step) in pos_plans.items():
            node = nodes[mesh_nodes[mi][0]]
            node['matrix'] = _mat_mult(_node_matrix(node),
                                       _grid_matrix(gmin, step))
            for key in ('translation', 'rotation', 'scale'):
                node.pop(key, None)

    new_buffer = bytearray()
    new_bvs = []
    bv_cache = {}  # (sha256, target) -> index
    new_accs = []
    acc_map = {}  # alter Index -> neuer Index (fuer 1:1 kopierte)
    stripped_uvs = 0

    def add_view(blob, target, stride=None, cacheable=True):
        # Views duerfen nur geteilt werden, wenn kein zweiter Vertex-Accessor
        # darauf zeigt (Spec: byteStride-Pflicht). Bilder sind ausgenommen.
        if cacheable:
            key = (hashlib.sha256(blob).digest(), target, stride)
            if key in bv_cache:
                return bv_cache[key]
        while len(new_buffer) % 4:
            new_buffer.append(0)
        idx = len(new_bvs)
        entry = {'buffer': 0,
                 'byteOffset': len(new_buffer),
                 'byteLength': len(blob)}
        if target:
            entry['target'] = target
        if stride:
            entry['byteStride'] = stride
        new_bvs.append(entry)
        new_buffer.extend(blob)
        if cacheable:
            bv_cache[key] = idx
        return idx

    def convert_normal(ai):
        """NORMAL float32 VEC3 -> BYTE normalized, 4-Byte-Stride (Alignment).

        Braucht KHR_mesh_quantization (three.js kann das nativ, kein Decoder).
        Max. Winkelfehler ~0.35 Grad.
        """
        a = accs[ai]
        assert a['type'] == 'VEC3' and a['componentType'] == 5126
        bv = bvs[a['bufferView']]
        start = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        count = a['count'] * 3
        vals = struct.unpack('<%df' % count,
                             bindata[start:start + count * 4])
        out = bytearray()
        lo = [127] * 3
        hi = [-127] * 3
        for i in range(0, len(vals), 3):
            for k in range(3):
                v = max(-1.0, min(1.0, vals[i + k]))
                q = max(-127, min(127, int(round(v * 127))))
                out += struct.pack('b', q)
                lo[k] = min(lo[k], q)
                hi[k] = max(hi[k], q)
            out += b'\x00'  # Padding auf 4-Byte-Alignment
        vi = add_view(bytes(out), 34962, 4, cacheable=False)
        new_accs.append({'bufferView': vi, 'byteOffset': 0,
                         'componentType': 5120, 'normalized': True,
                         'count': a['count'], 'type': 'VEC3',
                         'min': lo, 'max': hi})
        return len(new_accs) - 1

    def convert_position(ai, plan):
        """POSITION float32 VEC3 -> USHORT im Mesh-Grid (12 -> 6 Byte/Vertex).

        Dekodierung: Welt = NodeMatrix * (gmin + step * q). Die Node-Matrix
        enthaelt bereits T(gmin)*S(step); three.js + Validator akzeptieren
        das via KHR_mesh_quantization.
        """
        gmin, step = plan
        a = accs[ai]
        assert a['type'] == 'VEC3' and a['componentType'] == 5126
        vals = position_floats(ai)
        out = bytearray()
        lo = [65535] * 3
        hi = [0] * 3
        for i in range(0, len(vals), 3):
            for k in range(3):
                q = int(round((vals[i + k] - gmin[k]) / step))
                q = max(0, min(65535, q))
                out += struct.pack('<H', q)
                lo[k] = min(lo[k], q)
                hi[k] = max(hi[k], q)
            out += b'\x00\x00'  # Padding auf 8-Byte-Stride (Alignment)
        vi = add_view(bytes(out), 34962, stride=8, cacheable=False)
        new_accs.append({'bufferView': vi, 'byteOffset': 0,
                         'componentType': 5123, 'count': a['count'],
                         'type': 'VEC3', 'min': lo, 'max': hi})
        return len(new_accs) - 1

    def copy_accessor(ai):
        if ai in acc_map:
            return acc_map[ai]
        a = accs[ai]
        blob = view_bytes(a['bufferView'])
        start = a.get('byteOffset', 0)
        n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
        size = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}[
            a['componentType']] * n
        assert start + a['count'] * size <= len(blob), \
            'Accessor ragt aus bufferView'
        blob = blob[start:start + a['count'] * size]
        target = bvs[a['bufferView']].get('target')
        vi = add_view(blob, target, cacheable=False)
        na = {'bufferView': vi, 'byteOffset': 0,
              'componentType': a['componentType'],
              'count': a['count'], 'type': a['type']}
        for key in ('normalized', 'min', 'max', 'name'):
            if key in a:
                na[key] = a[key]
        new_accs.append(na)
        acc_map[ai] = len(new_accs) - 1
        return acc_map[ai]

    # Primitives umschreiben
    pos_memo = {}  # (mesh_idx, alter accessor) -> neuer accessor
    for mi, mesh in enumerate(meshes):
        plan = pos_plans.get(mi)
        for prim in mesh.get('primitives', []):
            is_textured = prim.get('material', -1) in textured
            attrs = prim.get('attributes', {})
            new_attrs = {}
            for name, ai in attrs.items():
                if name == 'NORMAL':
                    new_attrs[name] = convert_normal(ai)
                elif name == 'POSITION' and plan is not None:
                    key = (mi, ai)
                    if key not in pos_memo:
                        pos_memo[key] = convert_position(ai, plan)
                    new_attrs[name] = pos_memo[key]
                elif name == 'TEXCOORD_0' and not is_textured:
                    stripped_uvs += accs[ai]['count']
                    continue  # ungenutzte UVs verwerfen
                else:
                    new_attrs[name] = copy_accessor(ai)
            prim['attributes'] = new_attrs
            if 'indices' in prim:
                prim['indices'] = copy_accessor(prim['indices'])

    # Bilder byte-identisch uebernehmen
    for img in js.get('images', []):
        if 'bufferView' in img:
            blob = view_bytes(img['bufferView'])
            img['bufferView'] = add_view(
                blob, bvs[img['bufferView']].get('target'))

    js['bufferViews'] = new_bvs
    js['accessors'] = new_accs
    js['buffers'] = [{'byteLength': len(new_buffer)}]
    # KHR_mesh_quantization ist required (nicht optional)
    for key in ('extensionsUsed', 'extensionsRequired'):
        js[key] = list(dict.fromkeys(js.get(key, []) +
                                     ['KHR_mesh_quantization']))
    size = save_glb(js, new_buffer, dst)
    return {'stripped_uv_verts': stripped_uvs,
            'pos_meshes': len(pos_plans),
            'pos_skipped_meshes': pos_skipped,
            'max_step_mm': round(max_step * 1000, 3),
            'out_bytes': size}


def main():
    args = sys.argv[1:]
    do_positions = '--positions' in args
    args = [a for a in args if a != '--positions']
    if len(args) == 2:
        files = [(Path(args[0]), Path(args[1]))]
    else:
        root = Path(__file__).resolve().parents[1]
        files = [(p, p) for p in
                 sorted((root / 'public/models').glob('*.glb'))]
    for src, dst in files:
        before = src.stat().st_size
        info = compress(src, dst, do_positions=do_positions)
        after = info.pop('out_bytes')
        print(f'{src.name}: {before:,} -> {after:,} Byte '
              f'({100 * (1 - after / before):.1f} % kleiner) | {info}')


if __name__ == '__main__':
    main()
