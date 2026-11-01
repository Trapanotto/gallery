import json
from pathlib import Path
from PIL import Image, ImageOps, ImageDraw

root = Path(__file__).resolve().parents[1]
records = json.loads((root / 'tools/switzerland-unbound-prompts.json').read_text(encoding='utf-8'))
out = root / 'public/art/switzerland-unbound'
out.mkdir(parents=True, exist_ok=True)
manifest_path = root / 'public/art/manifest.json'
manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
sheet = Image.new('RGB', (1500, 640), '#222222')
draw = ImageDraw.Draw(sheet)
for i, record in enumerate(records):
    original = Image.open(record['path']).convert('RGB')
    original.save(out / f'{i}.webp', quality=94, method=6)
    thumb = ImageOps.contain(original, (512, 512))
    thumb.save(out / f'{i}-thumb.webp', quality=82, method=6)
    detail = ImageOps.contain(original, (768, 768))
    detail.save(root / f'public/art/gallery-detail/unbound-{i}.webp', quality=86, method=6)
    art = next(a for a in manifest if a['category'] == 7 and a['id'].split('-')[-1] == str(i))
    art.update(id=f'unbound-{i}', title=record['title'], src=f'/art/switzerland-unbound/{i}.webp', thumb=f'/art/switzerland-unbound/{i}-thumb.webp')
    art.pop('description', None)
    tile = ImageOps.contain(original, (292, 292))
    x, y = (i % 5) * 300, (i // 5) * 320
    sheet.paste(tile, (x, y))
    draw.text((x + 8, y + 298), record['title'], fill='white')
manifest_path.write_text(json.dumps(manifest, ensure_ascii=False), encoding='utf-8')
page = root / 'app/page.tsx'
page.write_text(page.read_text(encoding='utf-8').replace("'Unbezahlbar'", "'Switzerland Unbound'"), encoding='utf-8')
sheet.save(root / 'tools/switzerland-unbound-overview.jpg', quality=90)
print('Installed ten paintings with 512px thumbnails and 768px gallery details.')
