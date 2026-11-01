import json
import hashlib
from pathlib import Path
from PIL import Image, ImageOps

root = Path(__file__).resolve().parents[1]
manifest_path = root / 'public/art/manifest.json'
manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
kept = [dict(a) for a in manifest if a['id'] in ['absurd-0', 'absurd-1', 'absurd-2']]
def hashes():
    return [hashlib.sha256((root / 'public' / a[k].lstrip('/')).read_bytes()).hexdigest() for a in kept for k in ['src', 'thumb']]
before = hashes()
records = json.loads((root / 'tools/swiss-absurd-painted-prompts.json').read_text(encoding='utf-8'))
out = root / 'public/art/swiss-absurd-painted'
out.mkdir(parents=True, exist_ok=True)
for i, record in enumerate(records, 3):
    original = Image.open(record['source']).convert('RGB')
    original.save(out / f'{i}.webp', quality=94, method=6)
    ImageOps.contain(original, (512, 512)).save(out / f'{i}-thumb.webp', quality=82, method=6)
    ImageOps.contain(original, (768, 768)).save(root / f'public/art/gallery-detail/painted-{i}.webp', quality=86, method=6)
    art = next(a for a in manifest if a['category'] == 7 and a['id'].split('-')[-1] == str(i))
    art.update(id=f'painted-{i}', title=record['title'], src=f'/art/swiss-absurd-painted/{i}.webp', thumb=f'/art/swiss-absurd-painted/{i}-thumb.webp')
    art.pop('description', None)
assert before == hashes()
assert all(a in manifest for a in kept)
assert len([a for a in manifest if a['category'] == 7]) == 10
for a in manifest:
    if a['category'] == 7:
        for path in [a['src'], a['thumb'], f"/art/gallery-detail/{a['id']}.webp"]:
            with Image.open(root / 'public' / path.lstrip('/')) as image:
                image.verify()
manifest_path.write_text(json.dumps(manifest, ensure_ascii=False), encoding='utf-8')
print('Verified: seven replacements, ten artworks, three originals unchanged; all image variants valid.')
